import * as Y from "yjs";
import {
  childMap,
  collectionStore,
  collectionLimits,
  fitsCollectionText,
  readCollection,
  statusChoices,
  statusValue,
  type CollectionData,
  type Field,
  type Row,
  type Status,
} from "./CollectionData";
import {
  validSpec,
  type PropertySpec,
} from "../../../../packages/contracts/collection-property";
import { parseDelimited } from "./TablePaste";

export type TablePoint = { row: string; column: string };
export type TableSelection = {
  from: TablePoint;
  to: TablePoint;
  scope: string;
};
export type Bounds = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};
export function bounds(
  selection: TableSelection | undefined,
  rows: Row[],
  columns: string[],
  scope: string,
): Bounds | undefined {
  if (!selection || selection.scope !== scope) return;
  const x = columns.indexOf(selection.from.column),
    y = columns.indexOf(selection.to.column);
  const a = rows.findIndex((r) => r.id === selection.from.row),
    b = rows.findIndex((r) => r.id === selection.to.row);
  if (Math.min(x, y, a, b) < 0) return;
  return {
    top: Math.min(a, b),
    bottom: Math.max(a, b),
    left: Math.min(x, y),
    right: Math.max(x, y),
  };
}

export function inRange(range: Bounds | undefined, i: number, j: number) {
  return (
    !!range &&
    i >= range.top &&
    i <= range.bottom &&
    j >= range.left &&
    j <= range.right
  );
}
export function tableText(matrix: string[][]) {
  return matrix
    .map((line) =>
      line
        .map((value) =>
          /[\r\n\t"]/.test(value) || !value
            ? '"' + value.replaceAll('"', '""') + '"'
            : value,
        )
        .join("\t"),
    )
    .join("\n");
}
export function tileText(text: string, range: Bounds) {
  const matrix = parseDelimited(text);
  const h = range.bottom - range.top + 1,
    w = range.right - range.left + 1;
  if (h % matrix.length || w % matrix[0].length) return text;
  return tableText(
    Array.from({ length: h }, (_, i) =>
      Array.from(
        { length: w },
        (_, j) => matrix[i % matrix.length][j % matrix[0].length],
      ),
    ),
  );
}

export function cellText(
  row: Row,
  key: string,
  data: CollectionData,
  collections: ReadonlyMap<string, CollectionData>,
  preview: (field: Field, row: Row) => string,
) {
  if (key === "name") return row.name;
  if (key === "period") return row.period ?? "";
  if (key === "status")
    return (
      statusChoices(data.statusOptions).find(
        (o) => o.id === statusValue(row, data.statusOptions),
      )?.label ?? ""
    );
  const f = data.fields.find((f) => f.id === key);
  if (!f) return "";
  const spec = f.spec,
    raw = row.cells[key] ?? "";
  if (spec?.kind === "select" || spec?.kind === "multiSelect")
    return raw
      ? raw
          .split(",")
          .map((i) => spec.options[+i])
          .join("; ")
      : "";
  if (spec?.kind === "relation") {
    const rows = spec.collectionId
      ? collections.get(spec.collectionId)?.rows
      : data.rows;
    return raw
      ? raw
          .split(",")
          .map(
            (id) => rows?.find((r) => r.id === id)?.name ?? "Item indisponível",
          )
          .join("; ")
      : "";
  }
  if (
    !spec ||
    ["number", "date", "checkbox", "phone", "url", "email", "place"].includes(
      spec.kind,
    )
  )
    return raw;
  return preview(f, row);
}

// The only reversible structural command here creates a fresh, empty slot.
// Once someone uses or moves it, undo must not delete their work.
export type TableHistory = {
  label: string;
  undo: () => boolean;
  redo: () => boolean;
  dispose: () => void;
};
export function insertSlot(
  collection: Y.Map<unknown>,
  snapshot: CollectionData,
  anchor: string,
  after: boolean,
  item:
    | { kind: "rows"; status: Status }
    | { kind: "fields"; label: string; spec?: PropertySpec },
) {
  const doc = collection.doc,
    key = item.kind,
    entries = childMap(collection, key),
    live = readCollection(collection);
  if (!doc || !entries || !live || entries.size >= collectionLimits[key])
    throw Error("A base atingiu o limite. Confira os itens na lixeira.");
  const list = live[key];
  if (
    snapshot[key].length !== list.length ||
    list.some(
      (v, i) =>
        v.id !== snapshot[key][i].id || v.rank !== snapshot[key][i].rank,
    )
  )
    throw Error("A ordem mudou. Abra o menu novamente.");
  const index = list.findIndex((r) => r.id === anchor);
  if (index < 0 && !(anchor === "period" && key === "fields" && after))
    throw Error("A posição não está mais disponível.");
  if (
    item.kind === "fields" &&
    (!item.label.trim() ||
      item.label.length > collectionLimits.label ||
      (item.spec && !validSpec(item.spec)) ||
      !fitsCollectionText(doc, item.label.length))
  )
    throw Error("Confira o nome e o tipo da coluna.");
  const id = crypto.randomUUID(),
    at = index + (after ? 1 : 0);
  const prior = list[at - 1]?.rank ?? -1,
    next = list[at]?.rank ?? prior + 2048;
  const sparse = next - prior > 1 && Number.isSafeInteger(next);
  const rank = sparse
    ? prior + Math.floor((next - prior) / 2)
    : (at + 1) * 1024;
  const values =
    item.kind === "rows"
      ? { name: "", status: item.status, rank }
      : { label: item.label, ...(item.spec ? { spec: item.spec } : {}), rank };
  let active = false,
    invalid = false,
    own = false;
  const watch = () => {
    if (!own) invalid = true;
  };
  function apply(add: boolean) {
    if (
      !entries ||
      !doc ||
      invalid ||
      active === add ||
      childMap(collection, key) !== entries ||
      entries.has(id) === add
    )
      return false;
    if (
      add &&
      item.kind === "fields" &&
      !fitsCollectionText(doc, item.label.length)
    )
      return false;
    if (!add) {
      for (const other of collectionStore(doc).values()) {
        for (const field of childMap(other, "fields")?.values() ?? [])
          if (JSON.stringify(field.get("spec") ?? {}).includes(id))
            return false;
        for (const row of childMap(other, "rows")?.values() ?? [])
          if (
            row.has(id) ||
            [...row.values()].some(
              (v) => typeof v === "string" && v.split(",").includes(id),
            )
          )
            return false;
      }
    }
    own = true;
    try {
      doc.transact(() => {
        if (!sparse)
          list.forEach((r, i) =>
            entries
              .get(r.id)!
              .set("rank", add ? (i + (i >= at ? 2 : 1)) * 1024 : r.rank),
          );
        if (add) entries.set(id, new Y.Map<unknown>(Object.entries(values)));
        else entries.delete(id);
      }, "collection-insert");
      active = add;
      return true;
    } finally {
      own = false;
    }
  }
  if (!apply(true)) throw Error("A base mudou. Tente inserir novamente.");
  collection.observeDeep(watch);
  return {
    id,
    label: key === "rows" ? "inserção de linha" : "inserção de coluna",
    undo: () => apply(false),
    redo: () => apply(true),
    dispose: () => collection.unobserveDeep(watch),
  };
}
