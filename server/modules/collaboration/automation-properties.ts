import { isDeepStrictEqual } from "node:util";
import {
  automationPropertyConditionLimit, automationPropertyOperators, isAutomationRuleProperty, supportsAutomationPropertyChangedTo,
  type AutomationPropertyCondition, type AutomationPropertyTrigger,
} from "../../../packages/contracts/base-automation.js";
import type { AutomationProperty, AutomationPropertyKind, AutomationPropertyValue } from "../../../packages/contracts/base-automation-data.js";
import { uuid } from "../../../packages/content/collection-data.js";
import { fail } from "../../src/core.js";

type Projection = { properties: AutomationProperty[]; values: Record<string, AutomationPropertyValue> };
export type AutomationPropertyRules = {
  propertyTrigger: AutomationPropertyTrigger | null;
  propertyConditions: AutomationPropertyCondition[];
};

function readOperand(value: unknown, keys: string[], optional: string[] = []):
  Record<string, unknown> & { propertyId: string; kind: AutomationPropertyKind } {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return fail(400, "INVALID_REQUEST");
  const entry = value as Record<string, unknown>;
  if (keys.some(key => !Object.hasOwn(entry, key)) || Object.keys(entry).some(key => !keys.includes(key) && !optional.includes(key)))
    return fail(400, "INVALID_REQUEST");
  const { propertyId, kind } = entry;
  if (typeof propertyId !== "string" || !propertyId.length || propertyId.length > 80 ||
    typeof kind !== "string" || !Object.hasOwn(automationPropertyOperators, kind))
    return fail(400, "INVALID_REQUEST");
  return { ...entry, propertyId, kind: kind as AutomationPropertyKind };
}

function comparisonValue(kind: AutomationPropertyKind, value: unknown) {
  switch (kind) {
    case "text": if (typeof value === "string" && value.length <= 500 && !value.includes("\0")) return value; break;
    case "number": case "duration": case "formula": case "rollup": if (typeof value === "number" && Number.isFinite(value)) return value; break;
    case "checkbox": if (typeof value === "boolean") return value; break;
    case "status": if (value === "todo" || value === "doing" || value === "done") return value; break;
    case "page": case "member": case "relation":
      if (typeof value === "string" && uuid.test(value)) return value.toLowerCase();
      break;
    case "date":
      if (typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) &&
        Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value) return value;
      break;
  }
  return fail(400, "INVALID_REQUEST");
}

export function parseAutomationPropertyRules(trigger: unknown, conditions: unknown): AutomationPropertyRules {
  let propertyTrigger: AutomationPropertyTrigger | null = null;
  if (trigger != null) {
    const entry = readOperand(trigger, ["propertyId", "kind", "mode"], ["value"]);
    const { propertyId, kind } = entry;
    if (entry.mode === "changed" && !Object.hasOwn(entry, "value")) propertyTrigger = { propertyId, kind, mode: "changed" };
    else if (entry.mode === "changedTo" && supportsAutomationPropertyChangedTo(kind) && Object.hasOwn(entry, "value")) propertyTrigger = {
      propertyId, kind, mode: "changedTo", value: entry.value === null ? null : comparisonValue(kind, entry.value),
    };
    else return fail(400, "INVALID_REQUEST");
  }
  if (conditions === undefined) return { propertyTrigger, propertyConditions: [] };
  if (!Array.isArray(conditions) || conditions.length > automationPropertyConditionLimit)
    return fail(400, "INVALID_REQUEST");
  const propertyConditions = conditions.map((condition): AutomationPropertyCondition => {
    const entry = readOperand(condition, ["propertyId", "kind", "operator"], ["value"]);
    const { propertyId, kind } = entry;
    const operators: readonly string[] = automationPropertyOperators[kind];
    if (typeof entry.operator !== "string" || !operators.includes(entry.operator)) return fail(400, "INVALID_REQUEST");
    const operator = entry.operator as AutomationPropertyCondition["operator"];
    if (operator === "isEmpty" || operator === "isNotEmpty") {
      if (Object.hasOwn(entry, "value")) return fail(400, "INVALID_REQUEST");
      return { propertyId, kind, operator };
    }
    return { propertyId, kind, operator, value: comparisonValue(kind, entry.value) };
  });
  return { propertyTrigger, propertyConditions };
}

export function validateAutomationPropertyTargets(properties: AutomationProperty[], rules: AutomationPropertyRules) {
  const available = new Map(properties.filter(isAutomationRuleProperty).map(property => [property.id, property.kind]));
  const candidates = rules.propertyTrigger ? [rules.propertyTrigger, ...rules.propertyConditions] : rules.propertyConditions;
  if (candidates.some(property => available.get(property.propertyId) !== property.kind)) fail(400, "INVALID_REQUEST");
}

function readValue(projection: Projection, rule: { propertyId: string; kind: AutomationPropertyKind }) {
  if (!projection.properties.some(property =>
    property.id === rule.propertyId && property.kind === rule.kind && isAutomationRuleProperty(property))) return undefined;
  const value = Object.hasOwn(projection.values, rule.propertyId) ? projection.values[rule.propertyId] : undefined;
  if (typeof value === "string" && ["page", "member", "relation"].includes(rule.kind)) return value.toLowerCase();
  // Normalize textual emptiness to the same null used for unset typed values.
  return value === "" ? null : value;
}

export function matchesAutomationPropertyConditions(conditions: AutomationPropertyCondition[], projection: Projection) {
  return conditions.every(condition => {
    const left = readValue(projection, condition);
    if (left === undefined) return false;
    const { operator, value: right } = condition;
    if (operator === "isEmpty") return left === null;
    if (operator === "isNotEmpty") return left !== null;
    if (left === null) return false;
    if (operator === "equals") return left === right;
    if (operator === "notEquals") return left !== right;
    if (typeof left === "string" && typeof right === "string") {
      if (operator === "contains") return left.includes(right);
      if (operator === "notContains") return !left.includes(right);
      if (operator === "before") return left < right;
      if (operator === "after") return left > right;
      if (operator === "onOrBefore") return left <= right;
      if (operator === "onOrAfter") return left >= right;
    }
    if (typeof left === "number" && typeof right === "number") {
      if (operator === "greaterThan") return left > right;
      if (operator === "lessThan") return left < right;
      if (operator === "greaterThanOrEqual") return left >= right;
      if (operator === "lessThanOrEqual") return left <= right;
    }
    return false;
  });
}

export function matchesAutomationPropertyTrigger(trigger: AutomationPropertyTrigger, before: Projection, after: Projection) {
  const previous = readValue(before, trigger);
  const current = readValue(after, trigger);
  return previous !== undefined && current !== undefined && previous !== current && !isDeepStrictEqual(previous, current) &&
    (trigger.mode === "changed" || current === trigger.value);
}
