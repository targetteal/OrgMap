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
export type PropertySpec =
  | { kind: "number" | "checkbox" | "duration" }
  | { kind: "relation"; collectionId?: string }
  | RollupSpec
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
    ["number", "checkbox", "relation", "duration"].includes(kind)
  );
}
export function validPropertyCell(
  spec: PropertySpec | undefined,
  value: unknown,
) {
  if (typeof value !== "string" || value.length > 100) return false;
  if (!spec) return true;
  switch (spec.kind) {
    case "formula":
    case "duration":
    case "rollup":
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
      return value === "" || uuid.test(value);
  }
}
