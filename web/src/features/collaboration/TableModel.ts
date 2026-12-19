import {
  childMap,
  readCollection,
  type Field,
  type Row,
  type CollectionData,
} from "./CollectionData";
import type * as Y from "yjs";

type Ranked = { id: string; rank: number };
export function reordered<T extends Ranked>(
  all: T[],
  visible: string[],
  source: string,
  target: string,
) {
  const from = visible.indexOf(source),
    to = visible.indexOf(target);
  if (from < 0 || to < 0 || from === to) return;
  const selected = new Set(visible);
  const order = all.filter((item) => selected.has(item.id));
  if (
    order.length !== visible.length ||
    order.some((item, i) => item.id !== visible[i])
  )
    return;
  order.splice(to, 0, ...order.splice(from, 1));
  let i = 0;
  return all.map((item) => (selected.has(item.id) ? order[i++] : item));
}
export function ambiguousOrder(list: Ranked[]) {
  return new Set(list.map((item) => item.rank)).size !== list.length;
}

function sameOrder(before: Ranked[], live: Ranked[]) {
  return (
    before.length === live.length &&
    before.every(
      (item, i) => item.id === live[i].id && item.rank === live[i].rank,
    )
  );
}
export function confirmOrder(
  collection: Y.Map<unknown>,
  snapshot: CollectionData,
) {
  const live = readCollection(collection),
    doc = collection.doc;
  if (
    !live ||
    !doc ||
    !sameOrder(snapshot.rows, live.rows) ||
    !sameOrder(snapshot.fields, live.fields)
  )
    return false;
  doc.transact(() => {
    for (const key of ["rows", "fields"] as const) {
      const entries = childMap(collection, key)!;
      if (ambiguousOrder(live[key]))
        live[key].forEach((item, i) =>
          entries.get(item.id)!.set("rank", (i + 1) * 1024),
        );
    }
  });
  return true;
}

// Prefer a single rank update. Filtered rows keep their original slots.
// Concurrent inserts, removals and moves invalidate the gesture.
// Edits to names, dates and properties in the meantime stay intact.
export function moveRank(
  collection: Y.Map<unknown>,
  key: "rows" | "fields",
  snapshot: CollectionData,
  visible: string[],
  source: string,
  target: string,
) {
  const live = readCollection(collection)?.[key],
    entries = childMap(collection, key),
    before: Ranked[] = snapshot[key];
  if (!live || !entries || !collection.doc || !sameOrder(before, live))
    return false;
  const next = reordered(before, visible, source, target);
  if (!next) return false;
  const collisions = ambiguousOrder(before);
  if (!collisions && visible.length === before.length) {
    const index = next.findIndex((item) => item.id === source);
    const prior = next[index - 1]?.rank ?? -1,
      following = next[index + 1]?.rank ?? prior + 2048;
    const rank = prior + Math.floor((following - prior) / 2);
    if (rank > prior && rank < following && Number.isSafeInteger(rank)) {
      entries.get(source)!.set("rank", rank);
      return true;
    }
  }
  collection.doc.transact(() => {
    next.forEach((item, i) => {
      const rank =
        collisions || visible.length === before.length
          ? (i + 1) * 1024
          : before[i].rank;
      if (item.rank !== rank) entries.get(item.id)!.set("rank", rank);
    });
  });
  return true;
}

import type { Calculation } from "../../../../packages/contracts/table-preferences";
export {
  calculations,
  type Calculation,
} from "../../../../packages/contracts/table-preferences";
export function summarize(rows: Row[], field: Field, operation: Calculation) {
  const values = rows
    .map((r) => r.cells[field.id]?.trim())
    .filter((v): v is string => !!v);
  if (operation === "count") return String(values.length);
  if (operation === "empty") return String(rows.length - values.length);
  if (operation === "unique") return String(new Set(values).size);
  if (field.spec?.kind !== "number" || !values.length) return "—";
  const numbers = values.map(Number);
  const total = numbers.reduce((a, b) => a + b, 0);
  const value =
    operation === "min"
      ? Math.min(...numbers)
      : operation === "max"
        ? Math.max(...numbers)
        : operation === "mean"
          ? total / numbers.length
          : total;
  return Number.isFinite(value)
    ? value.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
    : "—";
}
