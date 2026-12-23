import type { RollupSpec, RollupSource } from "../../../../packages/contracts/collection-property";
import type { CollectionData, Row } from "./CollectionData";

export type CollectionIndex = ReadonlyMap<string, CollectionData>;
export const calculations = {
  count: "Contar itens",
  done: "Contar concluídos",
  percent: "Percentual concluído",
  sum: "Soma",
  average: "Média",
  min: "Mínimo",
  max: "Máximo",
} as const;
export type Calculation = keyof typeof calculations;
export function needsField(
  op: Calculation,
): op is "sum" | "average" | "min" | "max" {
  return op === "sum" || op === "average" || op === "min" || op === "max";
}
export function sources(index: CollectionIndex, target: string) {
  const result = [];
  for (const [collectionId, data] of index) {
    for (const field of data.fields) {
      if (
        field.spec?.kind === "relation" &&
        (field.spec.collectionId ?? collectionId) === target
      )
        result.push({
          collectionId,
          relationId: field.id,
          data,
          label:
            (data.title || "Base de dados sem título") +
            " → " +
            (field.label || "Sem nome"),
        });
    }
  }
  const seen = new Map<string, number>();
  for (const { label } of result) seen.set(label, (seen.get(label) ?? 0) + 1);
  return result.map((item, i) =>
    (seen.get(item.label) ?? 0) > 1
      ? { ...item, label: item.label + " · vínculo " + (i + 1) }
      : item,
  );
}
// The page creates a fresh data snapshot on each Yjs change. Index the incoming
// edges once per relation and snapshot, independent of the current view filters.
const grouped = new WeakMap<CollectionData, Map<string, Map<string, Row[]>>>();
function group(data: CollectionData, relationId: string) {
  let byField = grouped.get(data);
  if (!byField) {
    byField = new Map();
    grouped.set(data, byField);
  }
  let rows = byField.get(relationId);
  if (!rows) {
    rows = new Map();
    for (const row of data.rows) {
      for(const id of row.cells[relationId]?.split(",")??[]){
        if (!id) continue;
        const list = rows.get(id) ?? [];
        list.push(row);
        rows.set(id, list);
      }
    }
    byField.set(relationId, rows);
  }
  return rows;
}
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 6 });
function progressText(done: number, total: number) {
  const ratio = (100 * done) / total;
  return (
    ((ratio > 99 && done < total) || (ratio < 1 && done > 0)
      ? number.format(Math.round(ratio * 10) / 10)
      : Math.round(ratio)) + "%"
  );
}
const tiny = new Intl.NumberFormat("pt-BR", {
  notation: "scientific",
  maximumSignificantDigits: 6,
});
export function displayNumber(value: number) {
  return Number.isFinite(value)
    ? (value !== 0 && Math.abs(value) < 1e-6 ? tiny : number).format(value)
    : "Indefinido";
}
export function resolveSource(
  spec: RollupSource,
  index: CollectionIndex,
  target: string,
) {
  const data = index.get(spec.collectionId);
  const ref = data?.fields.find((f) => f.id === spec.relationId);
  if (
    !data ||
    ref?.spec?.kind !== "relation" ||
    (ref.spec.collectionId ?? spec.collectionId) !== target
  )
    return;
  const field =
    spec.fieldId !== undefined
      ? data.fields.find((f) => f.id === spec.fieldId)
      : undefined;
  if (spec.fieldId !== undefined && field?.spec?.kind !== "number") return;
  return { data, ref, field };
}
export function calculateRollup(
  spec: RollupSpec,
  index: CollectionIndex,
  target: string,
  rowId: string,
) {
  const source = resolveSource(spec, index, target);
  if (!source) return;
  const { field } = source;
  const contributions: { row: Row; collectionId: string; fieldId?: string }[] = [];
  for (const link of [spec, ...(spec.additional ?? [])]) {
    const origin = resolveSource(link, index, target);
    if (!origin) continue;
    for (const row of group(origin.data, link.relationId).get(rowId) ?? []) {
      contributions.push({ row, collectionId: link.collectionId, fieldId: origin.field?.id });
    }
  }
  const rows = contributions.map(item => item.row);
  const values = contributions.flatMap(({ row, fieldId }) => {
    const raw = fieldId && row.cells[fieldId];
    return raw?.trim() && Number.isFinite(+raw) ? [+raw] : [];
  });
  const done = rows.filter((row) => row.status === "done").length;
  const op = spec.operation;
  let text: string;
  let numeric = op === "count" ? rows.length : op === "done" ? done : undefined;
  if (op === "count") text = String(rows.length);
  else if (op === "done") text = String(done);
  else if (op === "percent")
    text = rows.length ? progressText(done, rows.length) : "—";
  else if (!values.length) text = "—";
  else {
    const sum = values.reduce((n, v) => n + v, 0);
    numeric =
      op === "average"
        ? Number.isFinite(sum)
          ? sum / values.length
          : values.reduce((n, v) => n + v / values.length, 0)
        : op === "sum"
          ? sum
          : op === "min"
            ? Math.min(...values)
            : Math.max(...values);
    text = displayNumber(numeric);
  }
  return {
    ...source,
    rows,
    contributions,
    text,
    numeric,
    done,
    used: field ? values.length : rows.length,
  };
}
export function rollupLabel(spec: RollupSpec, data: CollectionData) {
  const title = data.title || "Itens";
  if ("fieldId" in spec) {
    const name =
      data.fields.find((f) => f.id === spec.fieldId)?.label || "Valor";
    return name + " · " + calculations[spec.operation];
  }
  return spec.operation === "count"
    ? title
    : spec.operation === "done"
      ? "Concluídos · " + title
      : "Progresso · " + title;
}

// Never parse localized display text or use an unavailable rollup as zero.
export function formulaOperand(index: CollectionIndex, id: string, row: Row, key: string) {
  const spec = index.get(id)?.fields.find(field => field.id === key)?.spec;
  if (spec?.kind === "number") {
    const value = row.cells[key];
    return value?.trim() ? Number(value) : undefined;
  }
  if (spec?.kind === "rollup" && spec.operation !== "percent") {
    const result = calculateRollup(spec, index, id, row.id);
    return result ? result.numeric : "Origem indisponível";
  }
  return spec?.kind === "formula" ? "Fórmula dependente ou circular" : "Campo incompatível";
}
