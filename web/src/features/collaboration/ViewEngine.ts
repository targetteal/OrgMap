import {
  statusChoices,
  statusValue,
  type CollectionData,
  type Row,
  type Field,
} from "./CollectionData";
import type {
  Query,
  Group,
  Condition,
} from "../../../../packages/contracts/collection-query";
export type Column = {
  id: string;
  label: string;
  kind: string;
  options?: { id: string; label: string }[];
  raw: (r: Row) => string;
  text: (r: Row) => string;
};
export type Dimension = { id: string; label: string; rows: Row[] };
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLocaleLowerCase("pt-BR");
export function columns(
  data: CollectionData,
  display: (row: Row, f: Field) => string,
  people: Map<string, string>,
) {
  const statuses = statusChoices(data.statusOptions);
  const cols: Column[] = [
    {
      id: "name",
      label: "Nome",
      kind: "text",
      raw: (r) => r.name,
      text: (r) => r.name,
    },
    {
      id: "status",
      label: "Status",
      kind: "status",
      options: statuses,
      raw: (r) => statusValue(r, data.statusOptions),
      text: (r) =>
        statuses.find((o) => o.id === statusValue(r, data.statusOptions))!
          .label,
    },
    {
      id: "period",
      label: "Período",
      kind: "date",
      raw: (r) => r.period ?? "",
      text: (r) => r.period ?? "",
    },
    {
      id: "location",
      label: "Localização",
      kind: "place",
      raw: (r) => r.location ?? "",
      text: (r) => r.location ?? "",
    },
  ];
  for (const f of data.fields) {
    const s = f.spec,
      kind = s?.kind ?? "text";
    if (kind === "button") continue;
    const opts =
      s?.kind === "select" || s?.kind === "multiSelect"
        ? s.options.flatMap((label, i) =>
            f.presentation?.hidden?.includes(i)
              ? []
              : [{ id: String(i), label }],
          )
        : kind === "status"
          ? statuses
          : kind === "person"
            ? [...people].map(([id, label]) => ({ id, label }))
            : kind === "checkbox"
              ? [
                  { id: "true", label: "Sim" },
                  { id: "false", label: "Não" },
                ]
              : undefined;
    const text = (r: Row) => display(r, f);
    cols.push({
      id: f.id,
      label: f.label || "Sem nome",
      kind,
      options: opts,
      text,
      raw: (r) =>
        kind === "checkbox"
          ? r.cells[f.id] || "false"
          : (r.cells[f.id] ?? (kind === "files" ? "" : text(r))),
    });
  }
  return new Map(cols.map((c) => [c.id, c]));
}
export const numeric = (c: Column) =>
  ["number", "formula", "duration", "rollup"].includes(c.kind);
export function numericValue(c: Column, r: Row) {
  const v = c.raw(r);
  if (!v.trim()) return NaN;
  return Number(
    c.kind === "number"
      ? v
      : v.replace(/\./g, "").replace(",", ".").replace(/\s*%$/, ""),
  );
}
function compare(
  rule: Condition,
  r: Row,
  col: Column,
  today: string,
  me: string,
) {
  const raw = col.raw(r),
    v = rule.value,
    op = rule.op;
  if (op === "empty" || op === "filled") return op === "empty" ? !raw : !!raw;
  if (op === "me") return raw.split(",").includes(me);
  if (col.options && ["is", "not"].includes(op))
    return raw.split(",").includes(v) === (op === "is");
  if (col.kind === "date") {
    const day = raw.slice(0, 10);
    if (!day) return op === "not";
    const delta = (Date.parse(day) - Date.parse(today)) / 86400000;
    if (op === "today") return delta === 0;
    if (op === "next" || op === "last")
      return (
        (op === "next" ? delta : -delta) >= 0 &&
        Math.abs(delta) < Math.max(1, Number(v))
      );
    if (op === "before" || op === "after")
      return op === "before" ? day < v : day > v;
    return (day === v) === (op === "is");
  }
  if (numeric(col) && ["is", "not", "gt", "lt", "gte", "lte"].includes(op)) {
    const n = numericValue(col, r),
      target = Number(v.replace(",", "."));
    if (!Number.isFinite(n) || !Number.isFinite(target)) return false;
    return op === "is"
      ? n === target
      : op === "not"
        ? n !== target
        : op === "gt"
          ? n > target
          : op === "gte"
            ? n >= target
            : op === "lte"
              ? n <= target
              : n < target;
  }
  const a = normalize(col.kind === "files" ? raw : col.text(r)),
    b = normalize(v);
  return op === "is"
    ? a === b
    : op === "not"
      ? a !== b
      : op === "contains"
        ? a.includes(b)
        : op === "excludes"
          ? !a.includes(b)
          : op === "starts"
            ? a.startsWith(b)
            : a.endsWith(b);
}
export function queryRows(
  rows: Row[],
  q: Query,
  cols: Map<string, Column>,
  today: string,
  me: string,
) {
  function matches(g: Group, r: Row): boolean {
    const check = (c: Condition | Group): boolean => {
      if ("join" in c) return matches(c, r);
      const col = cols.get(c.field);
      return !!col && compare(c, r, col, today, me);
    };
    return (
      !g.rules.length ||
      (g.join === "all" ? g.rules.every(check) : g.rules.some(check))
    );
  }
  const result = q.filter
    ? rows.filter((r) => matches(q.filter!, r))
    : [...rows];
  if (q.order?.length)
    result.sort((a, b) => {
      for (const o of q.order!) {
        const c = cols.get(o.field);
        if (!c) continue;
        const av = c.raw(a),
          bv = c.raw(b);
        if (!av !== !bv) return !av ? 1 : -1;
        const d = numeric(c)
          ? numericValue(c, a) - numericValue(c, b)
          : c.kind === "date"
            ? av.localeCompare(bv)
            : c.text(a).localeCompare(c.text(b), "pt-BR", { numeric: true });
        if (d) return o.desc ? -d : d;
      }
      return 0;
    });
  return result;
}
export function partition(
  rows: Row[],
  col: Column,
  hide = false,
  order: string[] = [],
  month = false,
): Dimension[] {
  const buckets = new Map<string, Dimension>();
  for (const opt of col.options ?? [])
    buckets.set(opt.id, { id: opt.id, label: opt.label, rows: [] });
  for (const row of rows) {
    const v = col.raw(row);
    const ids = col.options
      ? v.split(",")
      : [col.kind === "date" ? v.slice(0, month ? 7 : 10) : col.text(row)];
    for (const id of ids) {
      if (!buckets.has(id))
        buckets.set(id, {
          id,
          label: id
            ? col.options
              ? "Indisponível"
              : id
            : "Sem " + col.label.toLowerCase(),
          rows: [],
        });
      buckets.get(id)!.rows.push(row);
    }
  }
  const rank = (id: string) =>
    order.includes(id) ? order.indexOf(id) : Infinity;
  return [...buckets.values()]
    .filter((g) => !hide || g.rows.length)
    .sort(
      (a, b) =>
        rank(a.id) - rank(b.id) ||
        (col.kind === "date" ? a.id.localeCompare(b.id) : 0),
    );
}
export function dateProjection(row: Row, key: string): Row {
  const v = row.cells[key];
  return {
    ...row,
    period: v
      ? v
          .split("/")
          .map((d) => d.slice(0, 10))
          .join("/")
      : undefined,
  };
}
export function restoreHours(
  previous: string | undefined,
  next: string | undefined,
) {
  if (!next || !previous?.includes("T")) return next;
  const times = previous.split("/").map((d) => d.slice(10));
  return next
    .split("/")
    .map((d, i) => d + (times[i] ?? times[0]))
    .join("/");
}
export function aggregate(rows: Row[], q: Query, col?: Column) {
  if (!col || !q.measure || q.measure === "count") return rows.length;
  const values = rows.map((r) => numericValue(col, r)).filter(Number.isFinite);
  if (!values.length) return 0;
  if (q.measure === "max") return Math.max(...values);
  if (q.measure === "min") return Math.min(...values);
  return (
    values.reduce((a, b) => a + b, 0) /
    (q.measure === "avg" ? values.length : 1)
  );
}
