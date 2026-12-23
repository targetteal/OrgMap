import {
  validSpec,
  validPropertyCell,
  type PropertySpec,
} from "../contracts/collection-property.js";
import { validLocation } from "../contracts/collection-location.js";
import { validPeriod } from "../contracts/collection-period.js";
import { isStatus, maxStatusOptions, validStatusLabel, type Status, type StatusOption } from "../contracts/collection-status.js";
export { isStatus, statuses, statusChoices, statusValue, type Status, type StatusOption } from "../contracts/collection-status.js";
import * as Y from "yjs";

export const collectionRoot = "collections";
export const collectionNode = "knowledgeCollection";
export const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const collectionLimits = {
  collections: 12,
  fields: 64,
  rows: 1000,
  textBudget: 300_000,
  title: 90,
  label: 48,
  value: 2000,
} as const;
export type Row = {
  pageId?: string;
  protectedRoomId?: string;
  id: string;
  name: string;
  period?: string;
  location?: string;
  status: Status;
  stage?: string;
  rank: number;
  cells: Record<string, string>;
};
export type Presentation = {
  icon?: string; colors?: string[]; order?: number[]; hidden?: number[];
  reciprocal?:string; confirm?: boolean; single?: boolean; format?: string; digits?: number;
};
export function validPresentation(input: unknown): input is Presentation {
  if (!isRecord(input)) return false;
  return Object.entries(input).every(([key,v]) => {
    switch(key) {
      case "reciprocal":return typeof v==="string"&&!!v.trim()&&v.length<=48;
      case "icon": return typeof v === "string" && /^[a-zA-Z]{1,24}$/.test(v);
      case "colors": return Array.isArray(v) && v.length<=100 && v.every(c=>["default","blue","green","red","purple","amber"].includes(c));
      case "hidden": case "order": return Array.isArray(v) && v.length<=100 && new Set(v).size===v.length && v.every(i=>Number.isInteger(i)&&i>=0&&i<100);
      case "confirm": case "single": return typeof v==="boolean";
      case "digits": return typeof v==="number" && Number.isInteger(v) && v>=0 && v<=6;
      case "format": return typeof v==="string" && ["decimal","percent","BRL","USD","EUR","short","long"].includes(v);
      default: return false;
    }
  });
}
export type Field = {
  presentation?: Presentation;
  id: string;
  label: string;
  rank: number;
  spec?: PropertySpec;
};
import { validItemLayout, validFormLayout, type ItemLayout, type FormLayout } from "../contracts/collection-layout.js";
export type CollectionData = { itemLayout?:ItemLayout; formLayout?:FormLayout; title: string; fields: Field[]; rows: Row[]; statusOptions?: StatusOption[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
export function parseStatusOptions(value: unknown): StatusOption[] | undefined {
  if (!isRecord(value) || Object.keys(value).length > maxStatusOptions) return;
  const options: StatusOption[] = [];
  for (const [id, option] of Object.entries(value)) {
    if (!uuid.test(id) || !isRecord(option) || Object.keys(option).some(k=>!["label","phase","rank","color"].includes(k)) ||
        (option.color!==undefined && !validPresentation({colors:[option.color]})) ||
        (option.rank!==undefined && !isRank(option.rank)) ||
        !validStatusLabel(option.label) || !isStatus(option.phase)) return;
    options.push({ id, label: option.label, phase: option.phase,
      ...(typeof option.color==="string"?{color:option.color}:{}),...(typeof option.rank==="number"?{rank:option.rank}:{}) });
  }
  return options.sort((a, b) => (a.rank??1000)-(b.rank??1000) || a.label.localeCompare(b.label, "pt-BR") || a.id.localeCompare(b.id));
}

export function collectionStatusOptions(collection?: Y.Map<unknown>) {
  const options = collection?.get("statusOptions");
  return options instanceof Y.Map ? parseStatusOptions(options.toJSON()) : undefined;
}

export function setRecordStatus(row: Y.Map<unknown>, choice: StatusOption) {
  row.set("status", choice.phase);
  if (choice.id === choice.phase) row.delete("stage");
  else row.set("stage", choice.id);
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
  if(snapshot.itemLayout!==undefined&&!validItemLayout(snapshot.itemLayout)||snapshot.formLayout!==undefined&&!validFormLayout(snapshot.formLayout))return null;
  const fields: Field[] = [];
  if (snapshot.statusOptions !== undefined && !Array.isArray(snapshot.statusOptions)) return null;
  const statusOptions = snapshot.statusOptions === undefined ? [] : parseStatusOptions(
    Object.fromEntries(snapshot.statusOptions.flatMap(option =>
      isRecord(option) && typeof option.id === "string" ? [[option.id, { label: option.label, phase: option.phase,color:option.color,rank:option.rank }]] : [],
    )),
  );
  if (!statusOptions || (Array.isArray(snapshot.statusOptions) && statusOptions.length !== snapshot.statusOptions.length)) return null;
  const fieldIds = new Set<string>();
  for (const field of snapshot.fields) {
    if (
      !isRecord(field) ||
      typeof field.id !== "string" ||
      !uuid.test(field.id) ||
      !isText(field.label, collectionLimits.label) ||
      !isRank(field.rank) ||
      (field.presentation !== undefined && !validPresentation(field.presentation)) ||
      (field.spec !== undefined && !validSpec(field.spec)) ||
      fieldIds.has(field.id)
    )
      return null;
    fieldIds.add(field.id);
    fields.push({
      id: field.id,
      label: field.label,
      rank: field.rank,
      ...(field.presentation ? { presentation: field.presentation } : {}),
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
      (row.stage !== undefined && !statusOptions.some(option => option.id === row.stage && option.phase === row.status)) ||
      (row.location !== undefined && !validLocation(row.location)) ||
      (row.period !== undefined && !validPeriod(row.period)) ||
      !isRank(row.rank) ||
      !isRecord(row.cells) ||
      rowIds.has(row.id)
    )
      return null;
    const cells: Record<string, string> = {};
    for (const [id, value] of Object.entries(row.cells)) {
      const spec = fields.find((f) => f.id === id)?.spec;
      if (
        !fieldIds.has(id) ||
        !validPropertyCell(spec, value) ||
        (spec?.kind === "status" && value !== "" && !isStatus(value) && !statusOptions.some(option => option.id === value))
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
      ...(typeof row.stage === "string" ? { stage: row.stage } : {}),
      rank: row.rank,
      cells,
    });
  }
  return { title: snapshot.title, fields, rows,...(snapshot.itemLayout?{itemLayout:snapshot.itemLayout}:{}),...(snapshot.formLayout?{formLayout:snapshot.formLayout}:{}), ...(statusOptions.length ? { statusOptions } : {}) };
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
      const { name, status, stage, rank, period, location, pageId, ...cells } = item.toJSON();
      return { id, name, status, stage, rank, period, location, pageId, cells };
    });
  const result = parseCollection({
    title: collection.get("title"),itemLayout:collection.get("itemLayout"),formLayout:collection.get("formLayout"),
    fields,
    rows,
    statusOptions: collectionStatusOptions(collection),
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
        ...(field.presentation ? [["presentation", field.presentation] as [string, Presentation]] : []),
        ...(field.spec ? [["spec", field.spec] as [string, PropertySpec]] : []),
      ]),
    );
  for (const row of data.rows) {
    rows.set(
      row.id,
      new Y.Map<unknown>([
        ["name", row.name],
        ["status", row.status],
        ...(row.stage ? [["stage", row.stage] as [string, string]] : []),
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
      ...(data.itemLayout?[["itemLayout",data.itemLayout] as [string,unknown]]:[]),
      ...(data.formLayout?[["formLayout",data.formLayout] as [string,unknown]]:[]),
      ["fields", fields],
      ["rows", rows],
      ...(data.statusOptions?.length ? [[
        "statusOptions", new Y.Map(data.statusOptions.map(({ id, ...option }) => [id, option])),
      ] as [string, unknown]] : []),
    ]),
  );
}

export function newCollection(): CollectionData {
  return { title: "", fields: [], rows: [] };
}

// Count UTF-16 code units exactly as the server does. Status IDs, period, location, pageId,
// ranks and property specs are validated separately from free-form text.
export function collectionTextSize(data: CollectionData) {
  let total = data.title.length;
  for (const option of data.statusOptions ?? []) total += option.label.length;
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
    for (const option of collectionStatusOptions(collection) ?? []) left -= option.label.length;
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
