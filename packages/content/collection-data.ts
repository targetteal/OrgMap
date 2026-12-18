import {
  validSpec,
  validPropertyCell,
  type PropertySpec,
} from "../contracts/collection-property.js";
import { validLocation } from "../contracts/collection-location.js";
import { validPeriod } from "../contracts/collection-period.js";
import * as Y from "yjs";

export const collectionRoot = "collections";
export const collectionNode = "knowledgeCollection";
export const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const collectionLimits = {
  collections: 12,
  fields: 12,
  rows: 200,
  textBudget: 300_000,
  title: 90,
  label: 48,
  value: 100,
} as const;
export const statuses = [
  { id: "todo", label: "A fazer" },
  { id: "doing", label: "Em andamento" },
  { id: "done", label: "Concluído" },
] as const;
export type Status = (typeof statuses)[number]["id"];
export type Row = {
  pageId?: string;
  protectedRoomId?: string;
  id: string;
  name: string;
  period?: string;
  location?: string;
  status: Status;
  rank: number;
  cells: Record<string, string>;
};
export type Field = {
  id: string;
  label: string;
  rank: number;
  spec?: PropertySpec;
};
export type CollectionData = { title: string; fields: Field[]; rows: Row[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
export function isStatus(value: unknown): value is Status {
  return statuses.some((status) => status.id === value);
}
function isRank(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

export function parseCollection(snapshot: unknown): CollectionData | null {
  if (
    !isRecord(snapshot) ||
    !isText(snapshot.title, collectionLimits.title) ||
    !Array.isArray(snapshot.fields) ||
    snapshot.fields.length > collectionLimits.fields ||
    !Array.isArray(snapshot.rows) ||
    snapshot.rows.length > collectionLimits.rows
  )
    return null;
  const fields: Field[] = [];
  const fieldIds = new Set<string>();
  for (const field of snapshot.fields) {
    if (
      !isRecord(field) ||
      typeof field.id !== "string" ||
      !uuid.test(field.id) ||
      !isText(field.label, collectionLimits.label) ||
      !isRank(field.rank) ||
      (field.spec !== undefined && !validSpec(field.spec)) ||
      fieldIds.has(field.id)
    )
      return null;
    fieldIds.add(field.id);
    fields.push({
      id: field.id,
      label: field.label,
      rank: field.rank,
      ...(field.spec ? { spec: field.spec } : {}),
    });
  }
  const rows: Row[] = [];
  const rowIds = new Set<string>();
  for (const row of snapshot.rows) {
    if (
      !isRecord(row) ||
      typeof row.id !== "string" ||
      !uuid.test(row.id) ||
      !isText(row.name, collectionLimits.value) ||
      (row.pageId !== undefined && (typeof row.pageId !== "string" || !uuid.test(row.pageId))) ||
      !isStatus(row.status) ||
      (row.location !== undefined && !validLocation(row.location)) ||
      (row.period !== undefined && !validPeriod(row.period)) ||
      !isRank(row.rank) ||
      !isRecord(row.cells) ||
      rowIds.has(row.id)
    )
      return null;
    const cells: Record<string, string> = {};
    for (const [id, value] of Object.entries(row.cells)) {
      if (
        !fieldIds.has(id) ||
        !isText(value, collectionLimits.value) ||
        !validPropertyCell(fields.find((f) => f.id === id)?.spec, value)
      )
        return null;
      cells[id] = value;
    }
    rowIds.add(row.id);
    rows.push({
      id: row.id,
      ...(row.pageId ? { pageId: row.pageId as string } : {}),
      name: row.name,
      ...(row.location ? { location: row.location } : {}),
      ...(row.period ? { period: row.period } : {}),
      status: row.status,
      rank: row.rank,
      cells,
    });
  }
  return { title: snapshot.title, fields, rows };
}

type Entry = Y.Map<unknown>;
export function collectionStore(doc: Y.Doc) {
  return doc.getMap<Entry>(collectionRoot);
}
export function childMap(parent: Entry | undefined, key: string) {
  const value = parent?.get(key);
  return value instanceof Y.Map ? (value as Y.Map<Entry>) : undefined;
}
export function rankOrder<T extends { id: string; rank: number }>(a: T, b: T) {
  return a.rank - b.rank || a.id.localeCompare(b.id);
}

export function readCollection(collection?: Entry): CollectionData | null {
  if (!collection) return null;
  const fields = [...(childMap(collection, "fields") ?? [])].map(
    ([id, field]) => ({ id, ...field.toJSON() }),
  );
  const records = childMap(collection, "rows");
  if (records && records.size > collectionLimits.rows) return null;
  const rows = [...(records ?? [])]
    .filter(([, item]) => item.get("trashed") !== true)
    .map(([id, item]) => {
      const { name, status, rank, period, location, pageId, ...cells } = item.toJSON();
      return { id, name, status, rank, period, location, pageId, cells };
    });
  const result = parseCollection({
    title: collection.get("title"),
    fields,
    rows,
  });
  if (result) {
    result.fields.sort(rankOrder);
    result.rows.sort(rankOrder);
  }
  return result;
}

export function writeCollection(doc: Y.Doc, id: string, data: CollectionData) {
  const store = collectionStore(doc);
  const fields = new Y.Map<Entry>();
  const rows = new Y.Map<Entry>();
  for (const field of data.fields)
    fields.set(
      field.id,
      new Y.Map<unknown>([
        ["label", field.label],
        ["rank", field.rank],
        ...(field.spec ? [["spec", field.spec] as [string, PropertySpec]] : []),
      ]),
    );
  for (const row of data.rows) {
    rows.set(
      row.id,
      new Y.Map<unknown>([
        ["name", row.name],
        ["status", row.status],
        ["rank", row.rank],
        ...(row.pageId ? [["pageId", row.pageId] as [string, string]] : []),
        ...(row.period ? [["period", row.period] as [string, string]] : []),
        ...(row.location
          ? [["location", row.location] as [string, string]]
          : []),
        ...Object.entries(row.cells),
      ]),
    );
  }
  store.set(
    id,
    new Y.Map<unknown>([
      ["title", data.title],
      ["fields", fields],
      ["rows", rows],
    ]),
  );
}

export function newCollection(): CollectionData {
  return { title: "", fields: [], rows: [] };
}

// Count UTF-16 code units exactly as the server does. Status, period, location, pageId,
// ranks and property specs are validated separately from free-form text.
export function collectionTextSize(data: CollectionData) {
  let total = data.title.length;
  for (const field of data.fields) total += field.label.length;
  for (const row of data.rows) {
    total += row.name.length;
    for (const value of Object.values(row.cells)) total += value.length;
  }
  return total;
}

export function fitsCollectionText(doc: Y.Doc, delta: number) {
  if (!Number.isSafeInteger(delta)) return false;
  if (delta < 0) return true;
  let left = collectionLimits.textBudget - delta;
  if (left < 0) return false;
  for (const collection of collectionStore(doc).values()) {
    const fields = childMap(collection, "fields");
    const rows = childMap(collection, "rows");
    const title = collection.get("title");
    if (!fields || !rows || typeof title !== "string") return false;
    left -= title.length;
    for (const field of fields.values()) {
      const label = field.get("label");
      if (typeof label !== "string") return false;
      left -= label.length;
    }
    for (const row of rows.values()) {
      for (const [key, value] of row) {
        if (key === "name" || fields.has(key)) {
          if (typeof value !== "string") return false;
          left -= value.length;
        }
      }
      if (left < 0) return false;
    }
    if (left < 0) return false;
  }
  return true;
}
