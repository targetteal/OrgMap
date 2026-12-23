import type { AutomationProperty, AutomationPropertyKind } from "./base-automation-data.js";

export const automationRuleEvents = [
  "page.updated", "record.created", "record.updated", "record.deleted", "property.changed", "button.clicked",
] as const;
export type AutomationRuleEvent = typeof automationRuleEvents[number];
export type AutomationPropertyComparisonValue = string | number | boolean | null;
export const automationPropertyConditionLimit = 12;
const empty = ["isEmpty", "isNotEmpty"] as const;
const equal = ["equals", "notEquals", ...empty] as const;
const numeric = [...equal, "greaterThan", "lessThan", "greaterThanOrEqual", "lessThanOrEqual"] as const;
export const automationPropertyOperators = {
  text: [...equal, "contains", "notContains"],
  number: numeric,
  date: [...equal, "before", "after", "onOrBefore", "onOrAfter"],
  page: equal,
  member: equal,
  status: equal,
  checkbox: equal,
  relation: equal,
  duration: numeric,
  formula: numeric,
  rollup: numeric,
  period: empty,
  location: empty,
  content: [],
} as const satisfies Record<AutomationPropertyKind, readonly string[]>;

export type AutomationPropertyOperator =
  (typeof automationPropertyOperators)[AutomationPropertyKind][number];
export type AutomationPropertyTrigger = { propertyId: string; kind: AutomationPropertyKind } & (
  | { mode: "changed" }
  | { mode: "changedTo"; value: AutomationPropertyComparisonValue }
);
export type AutomationPropertyCondition = {
  propertyId: string;
  kind: AutomationPropertyKind;
  operator: AutomationPropertyOperator;
  value?: AutomationPropertyComparisonValue;
};

export function supportsAutomationPropertyChangedTo(kind: AutomationPropertyKind): boolean {
  return kind !== "period" && kind !== "location" && kind !== "content";
}

export type AutomationRuleProperty = AutomationProperty & {
  kind: Exclude<AutomationPropertyKind, "content">;
};

export function isAutomationRuleProperty(property: AutomationProperty): property is AutomationRuleProperty {
  return (property.source === "page" || property.source === "record") &&
    property.id !== "pageText" && property.kind !== "content";
}
