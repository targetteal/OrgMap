import * as Y from "yjs";
import {
  validPropertyCell,
  type ButtonStep,
} from "../../../packages/contracts/collection-property.js";
import { validPeriod } from "../../../packages/contracts/collection-period.js";
import {
  displayComputed,
  type Computed,
} from "../../../packages/contracts/property-expression.js";
import {
  childMap,
  collectionLimits,
  readCollection,
  setRecordStatus,
  statusChoices,
} from "../../../packages/content/collection-data.js";
import { rowExpression } from "../../../packages/content/row-expression.js";
import { fail, uuid } from "../../src/core.js";

function invalid(): never {
  return fail(422, "DOMAIN_INVARIANT");
}

// Work on a private snapshot. No page is published until all steps succeed.
export function applyButtonStep(
  source: Y.Map<unknown>,
  rowId: string,
  step: Extract<ButtonStep, { expression: string }>,
  variables: Map<string, Computed>,
  now: Date,
  target?: Y.Map<unknown>,
) {
  const data = readCollection(source);
  const row = data?.rows.find((r) => r.id.toLowerCase() === rowId);
  if (!data || !row) return invalid();
  const record = childMap(source, "rows")?.get(row.id);
  if (!record) return invalid();
  let value: Computed;
  try {
    value = rowExpression(step.expression, row, data, { now, variables });
  } catch {
    return invalid();
  }
  if (step.action === "variable") {
    variables.set(step.name, value);
    return;
  }
  const text =
    typeof value === "boolean" ? String(value) : displayComputed(value);
  if (step.action === "create") {
    const rows = childMap(target, "rows");
    if (
      !rows ||
      rows.size >= collectionLimits.rows ||
      !text.trim() ||
      text.length > collectionLimits.value
    )
      return invalid();
    rows.set(
      uuid(),
      new Y.Map<unknown>(
        Object.entries({ name: text.trim(), status: "todo", rank: Date.now() }),
      ),
    );
    return;
  }
  const key = step.fieldId;
  if (key === "period") {
    if (text && !validPeriod(text)) return invalid();
    return text ? record.set("period", text) : record.delete("period");
  }
  if (key === "name") {
    if (!text.trim() || text.length > collectionLimits.value) return invalid();
    return record.set("name", text);
  }
  const field = data.fields.find((f) => f.id === key);
  const spec = field?.spec;
  const choice = statusChoices(data.statusOptions).find(
    (s) => s.id === text || s.label === text,
  );
  if (key === "status")
    return choice ? setRecordStatus(record, choice) : invalid();
  if (
    !field ||
    (spec &&
      ![
        "number",
        "url",
        "email",
        "phone",
        "date",
        "checkbox",
        "status",
        "select",
        "multiSelect",
      ].includes(spec.kind))
  )
    return invalid();
  let next = text;
  if (spec?.kind === "status" && text) next = choice?.id ?? invalid();
  if ((spec?.kind === "select" || spec?.kind === "multiSelect") && text) {
    next = (Array.isArray(value) ? value : [text])
      .map((item) => {
        const index = spec.options.indexOf(String(item));
        if (index < 0 || field.presentation?.hidden?.includes(index))
          return invalid();
        return index;
      })
      .join(",");
  }
  if (!validPropertyCell(spec, next)) return invalid();
  return next ? record.set(key, next) : record.delete(key);
}
