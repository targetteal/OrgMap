import { validExpression, parseExpression } from "./property-expression.js";
import { validDateProperty } from "./collection-period.js";
import { validLocation } from "./collection-location.js";

export type RollupSource = { collectionId: string; relationId: string; fieldId?: string };

export type RollupSpec = {
  kind: "rollup";
  collectionId: string;
  relationId: string;
  additional?: RollupSource[];
} & (
  | { operation: "count" | "done" | "percent" }
  | { operation: "sum" | "average" | "min" | "max"; fieldId: string }
);

// A single atomic config prevents mixed operands during concurrent edits.
export const automaticProperties = ["createdAt", "createdBy", "editedAt", "editedBy"] as const;
export const filesPerCell = 8;
export type ButtonStep =
  | { action: "open" }
  | { action: "set"; fieldId: string; expression: string }
  | { action: "variable"; name: string; expression: string }
  | { action: "create"; collectionId: string; expression: string }
  | { action: "notify"; memberId: string }
  | { action: "automation"; automationId: string };
export type ButtonSpec = (
  | { kind: "button"; action: "open" | "todo" | "doing" | "done" }
  | { kind: "button"; action: "automation"; automationId: string }
  | { kind: "button"; action: "sequence"; steps: ButtonStep[] }
) & {
  caption?: string;
  icon?:
    | "pointer"
    | "check"
    | "send"
    | "play"
    | "plus"
    | "star"
    | "calendar"
    | "bolt";
};
export type SequentialSpec = { kind: "sequence"; prefix?: string };
export type PropertySpec =
  | { kind: "number" | "checkbox" | "duration" | "date" | "url" | "email" | "phone" | "status" | "place" | "person" }
  | { kind: "files" | (typeof automaticProperties)[number] }
  | ButtonSpec
  | SequentialSpec
  | { kind: "relation"; collectionId?: string; multiple?: true }
  | { kind: "select" | "multiSelect"; options: string[] }
  | { kind: "lookup"; relationId: string; fieldId: string }
  | RollupSpec
  | {kind:"formula";expression:string}
  | {
      kind: "formula";
      left: string;
      right: string;
      operator: "+" | "-" | "*" | "/";
    };
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}(?![\s\S])/i;
const address =
  /^v1:([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}):([a-fA-F\d]{8}-(?:[a-fA-F\d]{4}-){3}[a-fA-F\d]{12})(?![\s\S])/;

// Room IDs are canonical; collection keys remain case-sensitive document keys.
export function relationAddress(roomId: string, collectionId: string): string {
  if (!uuid.test(roomId) || !uuid.test(collectionId))
    throw new RangeError("Invalid relation address UUID");
  return `v1:${roomId.toLowerCase()}:${collectionId}`;
}

export function parseRelationAddress(
  value: string,
): { roomId: string; collectionId: string } | undefined {
  const match = address.exec(value);
  return match ? { roomId: match[1], collectionId: match[2] } : undefined;
}

function validTarget(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (uuid.test(value) || parseRelationAddress(value) !== undefined)
  );
}

export function validSpec(value: unknown): value is PropertySpec {
  if (
    !value ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return false;
  const { kind, left, right, operator } = value as Record<string, unknown>;
  const keys = Reflect.ownKeys(value);
  if (kind === "button") {
    const { action, automationId, steps, caption, icon } = value as Record<
      string,
      unknown
    >;
    if (
      Object.hasOwn(value, "caption") &&
      (typeof caption !== "string" ||
        !caption.trim() ||
        caption.length > 48 ||
        /[\u0000-\u001f]/.test(caption))
    )
      return false;
    if (
      Object.hasOwn(value, "icon") &&
      (typeof icon !== "string" ||
        ![
          "pointer",
          "check",
          "send",
          "play",
          "plus",
          "star",
          "calendar",
          "bolt",
        ].includes(icon))
    )
      return false;
    const size =
      keys.length - Number(caption !== undefined) - Number(icon !== undefined);
    if (action === "automation")
      return (
        size === 3 &&
        typeof automationId === "string" &&
        uuid.test(automationId)
      );
    if (action === "sequence") {
      if (
        size !== 3 ||
        !Array.isArray(steps) ||
        !steps.length ||
        steps.length > 12
      )
        return false;
      const variables = new Set<string>();
      for (const [index, step] of steps.entries()) {
        if (
          !step ||
          typeof step !== "object" ||
          Object.getPrototypeOf(step) !== Object.prototype
        )
          return false;
        const count = Reflect.ownKeys(step).length;
        if (step.action === "open") {
          if (count !== 1 || index !== steps.length - 1) return false;
          continue;
        }
        if (step.action === "notify") {
          if (
            count !== 2 ||
            typeof step.memberId !== "string" ||
            !uuid.test(step.memberId)
          )
            return false;
          continue;
        }
        if (step.action === "automation") {
          if (
            count !== 2 ||
            typeof step.automationId !== "string" ||
            !uuid.test(step.automationId)
          )
            return false;
          continue;
        }
        if (
          count !== 3 ||
          !validExpression(step.expression, true) ||
          parseExpression(step.expression).refs.some(
            (id) => id.startsWith("$") && !variables.has(id),
          )
        )
          return false;
        if (step.action === "set") {
          if (
            typeof step.fieldId !== "string" ||
            (!["status", "period", "name"].includes(step.fieldId) &&
              !uuid.test(step.fieldId))
          )
            return false;
        } else if (step.action === "variable") {
          if (
            typeof step.name !== "string" ||
            !/^[$][\p{L}_][\p{L}\d_]{0,31}$/u.test(step.name) ||
            variables.has(step.name)
          )
            return false;
          variables.add(step.name);
        } else if (step.action === "create") {
          if (!validTarget(step.collectionId)) return false;
        } else return false;
      }
      return true;
    }
    return (
      size === 2 &&
      typeof action === "string" &&
      ["open", "todo", "doing", "done"].includes(action)
    );
  }
  if (kind === "sequence") {
    const { prefix } = value as Record<string, unknown>;
    return keys.length === 1 || (keys.length === 2 && typeof prefix === "string" &&
      /^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(prefix));
  }
  if (kind === "select" || kind === "multiSelect") {
    const { options } = value as Record<string, unknown>;
    return keys.length === 2 && Array.isArray(options) &&
      options.length > 0 && options.length <= 100 &&
      options.every(option => typeof option === "string" && option.length > 0 &&
        option.length <= 48 && option === option.trim() && !/[\u0000-\u001f\u007f]/.test(option)) &&
      new Set(options).size === options.length;
  }
  if (kind === "lookup") {
    const { relationId, fieldId } = value as Record<string, unknown>;
    return keys.length === 3 &&
      typeof relationId === "string" && uuid.test(relationId) &&
      typeof fieldId === "string" &&
      (["name", "status", "period"].includes(fieldId) || uuid.test(fieldId));
  }
  if (kind==="relation" && Object.hasOwn(value,"multiple")) {
    const link=value as Record<string,unknown>;
    return link.multiple===true && (keys.length===2 || (keys.length===3 && validTarget(link.collectionId)));
  }
  if (kind === "relation" && keys.length === 2) {
    const target = (value as Record<string, unknown>).collectionId;
    return validTarget(target);
  }
  if (kind === "rollup") {
    const spec = value as Record<string, unknown>;
    const hasId = (key: string) => {
      const id = spec[key];
      return (
        Object.hasOwn(spec, key) && typeof id === "string" && uuid.test(id)
      );
    };
    if (
      !Object.hasOwn(spec, "kind") ||
      !Object.hasOwn(spec, "operation") ||
      !Object.hasOwn(spec, "collectionId") ||
      !validTarget(spec.collectionId) ||
      !hasId("relationId")
    )
      return false;
    const numeric = ["sum", "average", "min", "max"].includes(String(spec.operation));
    if (!numeric && !["count", "done", "percent"].includes(String(spec.operation))) return false;
    if (keys.length !== (numeric ? 5 : 4) + Number(Object.hasOwn(spec, "additional")) ||
        (numeric && !hasId("fieldId"))) return false;
    if (!Object.hasOwn(spec, "additional")) return true;
    if (!Array.isArray(spec.additional) || !spec.additional.length || spec.additional.length > 8)
      return false;
    const seen = new Set([String(spec.collectionId)]);
    for (const extra of spec.additional) {
      if (!extra || typeof extra !== "object" || Object.getPrototypeOf(extra) !== Object.prototype ||
          Object.keys(extra).length !== (numeric ? 3 : 2) ||
          !validTarget(extra.collectionId) || typeof extra.relationId !== "string" ||
          !uuid.test(extra.relationId) ||
          (numeric && (typeof extra.fieldId !== "string" || !uuid.test(extra.fieldId)))) return false;
      if (seen.has(extra.collectionId)) return false;
      seen.add(extra.collectionId);
    }
    return true;
  }
  if (kind==="formula" && keys.length===2) return validExpression((value as Record<string,unknown>).expression);
  if (kind === "formula")
    return (
      keys.length === 4 &&
      typeof left === "string" &&
      uuid.test(left) &&
      typeof right === "string" &&
      uuid.test(right) &&
      typeof operator === "string" &&
      ["+", "-", "*", "/"].includes(operator)
    );
  return (
    keys.length === 1 &&
    typeof kind === "string" &&
    ["number", "checkbox", "relation", "duration", "date", "url", "email", "phone", "status", "place", "person", "files", ...automaticProperties].includes(kind)
  );
}
export const peoplePerCell = 12;
export function validPropertyCell(
  spec: PropertySpec | undefined,
  value: unknown,
): value is string {
  const limit = spec?.kind === "person" ? peoplePerCell : spec?.kind === "files" ? filesPerCell : spec?.kind==="relation" && spec.multiple ? 12 : 0;
  if (typeof value !== "string" || value.length > (limit ? 37 * limit - 1 : !spec || ["url","phone","email"].includes(spec.kind) ? 2000 : spec.kind==="multiSelect"?289:100))
    return false;
  if (!spec) return true;
  switch (spec.kind) {
    case "person":
    case "files": {
      if (!value) return true;
      const ids = value.split(",");
      return ids.length <= limit && new Set(ids).size === ids.length && ids.every(id => uuid.test(id));
    }
    case "status":
      return value === "" || ["todo", "doing", "done"].includes(value) || uuid.test(value);
    case "place":
      return value === "" || validLocation(value);
    case "select":
    case "multiSelect": {
      if (value === "") return true;
      const values = value.split(",");
      return (spec.kind === "multiSelect" || values.length === 1) &&
        new Set(values).size === values.length &&
        values.every(index => /^(0|[1-9]\d?)$/.test(index) && Number(index) < spec.options.length);
    }
    case "date":
      return value === "" || validDateProperty(value);
    case "url":
    case "email":
    case "phone":
      return !/[\u0000-\u001f\u007f]/.test(value);
    case "button":
    case "sequence":
    case "createdAt":
    case "createdBy":
    case "editedAt":
    case "editedBy":
    case "formula":
    case "duration":
    case "rollup":
    case "lookup":
      return false;
    case "number":
      return (
        value === "" ||
        (/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) &&
          Number.isFinite(Number(value)))
      );
    case "checkbox":
      return ["", "true", "false"].includes(value);
    case "relation":
      return value === "" || uuid.test(value) || (!!spec.multiple && value.split(",").length<=12 && value.split(",").every(id=>uuid.test(id)) && new Set(value.split(",")).size===value.split(",").length);
  }
}
