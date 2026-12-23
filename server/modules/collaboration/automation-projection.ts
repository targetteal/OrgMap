import { rowExpression } from "../../../packages/content/row-expression.js";
import {
  type AutomationCatalog,
  type AutomationProperty,
  type AutomationPropertyValue,
  type AutomationReference,
  type AutomationOption,
  type AutomationSource,
} from "../../../packages/contracts/base-automation-data.js";
import { parseRelationAddress, type RollupSpec } from "../../../packages/contracts/collection-property.js";
import { statuses, statusChoices, statusValue, uuid, type CollectionData, type Field, type Row } from "../../../packages/content/collection-data.js";
import type { Ctx } from "../../src/runtime.js";
import { automationContent, automationDocument } from "./automation-document.js";

type Snapshot = {
  title: string;
  snapshot: Buffer | null;
  protectedRows: Record<string, string>;
};
type ProjectOptions = { sampleRecord?: boolean; referenceOptions?: boolean; omitRecordFields?: boolean };
type ProjectSource = Omit<AutomationSource, "pageId"> & ProjectOptions;
type Values = Record<string, AutomationPropertyValue>;
type Projection = AutomationCatalog & {
  values: Values;
  references?: Record<string, AutomationReference>;
  recordId?: string;
};

export function automationPayloadData(projection: Projection | null) {
  if (!projection || !Object.keys(projection.values).length) return undefined;
  return { ...projection.values, ...projection.references };
}

const organizationProperties: AutomationProperty[] = [
  { id: "organizationId", label: "ID da organização", kind: "text", source: "organization" },
  { id: "organizationName", label: "Nome da organização", kind: "text", source: "organization" },
];
const pageProperties: AutomationProperty[] = [
  { id: "pageTitle", label: "Título da página", kind: "text", source: "page" },
  { id: "pageText", label: "Texto da página (legado)", kind: "text", source: "page" },
  { id: "pageContent", label: "Conteúdo da página", kind: "content", source: "page" },
];
const statusOptions = statuses.map(({ id, label }) => ({ value: id, label }));
const recordProperties: AutomationProperty[] = [
  { id: "recordName", label: "Nome do registro", kind: "text", source: "record" },
  { id: "recordStatus", label: "Estado do registro", kind: "status", source: "record", options: statusOptions },
  { id: "recordPeriod", label: "Período", kind: "period", source: "record" },
  { id: "recordLocation", label: "Localização", kind: "location", source: "record" },
  { id: "recordContent", label: "Conteúdo do registro", kind: "content", source: "record" },
];

function canonicalId(value: unknown) {
  return typeof value === "string" && uuid.test(value) ? value.toLowerCase() : undefined;
}

async function readSharedPage(ctx: Ctx, pageId: string) {
  const { rows: [page] } = await ctx.c.query<Snapshot>(
    `SELECT title,snapshot,protected_rows AS "protectedRows"
       FROM collaboration_rooms
      WHERE organization_id=$1 AND id=$2 AND kind='page'
        AND personal_owner_id IS NULL AND NOT archived`,
    [ctx.org.id, pageId],
  );
  return page;
}

async function sharedRecordContent(ctx: Ctx, pageId: string, path: string) {
  const { rows: [page] } = await ctx.c.query<{ snapshot: Buffer | null }>(
    `SELECT p.snapshot FROM collaboration_rooms r
       LEFT JOIN collaboration_record_pages p ON p.organization_id=r.organization_id AND p.room_id=r.id AND p.path=$3
      WHERE r.organization_id=$1 AND r.id=$2
        AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived
        AND NOT (r.protected_rows ? $3)`,
    [ctx.org.id, pageId, path],
  );
  return page && automationContent(page.snapshot);
}

type Collection = { pageId: string; id: string; data: CollectionData };
type Document = ReturnType<typeof automationDocument>;

function builtinRecordValues(row: Row): Values {
  const [start, end = start] = row.period?.split("/") ?? [];
  const [latitude, longitude] = row.location?.split(",").map(Number) ?? [];
  return {
    recordName: row.name,
    recordStatus: row.status,
    recordPeriod: start ? { start, end } : null,
    recordLocation: latitude === undefined ? null : { latitude, longitude },
  };
}

function numberValue(raw: string | undefined) {
  if (raw?.trim() && Number.isFinite(+raw)) return +raw;
  return null;
}

function organizationValues(ctx: Ctx): Values {
  return { organizationId: ctx.org.id, organizationName: ctx.org.name };
}

export async function createAutomationReader(
  ctx: Ctx,
  pageId: string,
  override?: { snapshot?: Buffer | null; title?: string; protectedRows?: Record<string, string> },
  external?: { pageId: string; snapshot: Buffer | null; protectedRows?: Record<string, string> },
) {
  const page = await readSharedPage(ctx, pageId);
  if (!page) return null;
  const snapshot = override?.snapshot === undefined ? page.snapshot : override.snapshot;
  const own = automationDocument(snapshot, override?.protectedRows ?? page.protectedRows);
  const pages = new Map<string, Promise<Document | undefined>>([[pageId, Promise.resolve(own)]]);
  const safePages = new Map<string, Promise<boolean>>([[pageId, Promise.resolve(true)]]);
  const members = new Map<string, Promise<boolean>>();
  let remainingReferenceBytes = 8_000_000;

  function canSeePage(id: string) {
    let access = safePages.get(id);
    if (!access) {
      access = ctx.c.query(
        `SELECT 1 FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='page'
           AND personal_owner_id IS NULL AND NOT archived`, [ctx.org.id, id],
      ).then(result => !!result.rowCount);
      safePages.set(id, access);
    }
    return access;
  }

  function canSeeMember(id: string) {
    let access = members.get(id);
    if (!access) {
      access = ctx.c.query(
        "SELECT 1 FROM members WHERE organization_id=$1 AND id=$2 AND status='ACTIVE'",
        [ctx.org.id, id],
      ).then(result => !!result.rowCount);
      members.set(id, access);
    }
    return access;
  }

  async function collection(raw: string, relativeTo: string, exact = true): Promise<Collection | undefined> {
    const address = parseRelationAddress(raw);
    const id = canonicalId(address?.collectionId ?? raw);
    if (!id) return;
    const targetPageId = address?.roomId ?? relativeTo;
    let document = pages.get(targetPageId);
    if (!document) {
      if (pages.size >= 48 || remainingReferenceBytes <= 0) return;
      document = readSharedPage(ctx, targetPageId).then(page => {
        if (!page) return;
        const useOverride = external?.pageId === targetPageId;
        const snapshot = useOverride ? external.snapshot : page.snapshot;
        const size = snapshot?.byteLength ?? 0;
        if (size > remainingReferenceBytes) return;
        remainingReferenceBytes -= size;
        return automationDocument(snapshot, (useOverride ? external.protectedRows : undefined) ?? page.protectedRows);
      });
      pages.set(targetPageId, document);
    }
    const decoded = await document;
    if (exact && decoded?.keys.get(id) !== (address?.collectionId ?? raw)) return;
    const data = decoded?.collections.get(id);
    if (data) return { pageId: targetPageId, id, data };
  }

  async function rollup(spec: RollupSpec, target: Collection, row: Row) {
    const linked: Row[] = [];
    const numbers: number[] = [];
    for (const link of [spec, ...(spec.additional ?? [])]) {
      const origin = await collection(link.collectionId, target.pageId);
      const reference = origin?.data.fields.find(({ id }) => id === link.relationId)?.spec;
      if (!origin || reference?.kind !== "relation") return;
      const dest = reference.collectionId ? await collection(reference.collectionId, origin.pageId) : origin;
      if (dest?.pageId !== target.pageId || dest.id !== target.id) return;
      const fieldId = "fieldId" in link ? link.fieldId : undefined;
      if (fieldId && origin.data.fields.find(({ id }) => id === fieldId)?.spec?.kind !== "number") return;
      for (const item of origin.data.rows) {
        if (!item.cells[link.relationId]?.split(",").includes(row.id)) continue;
        linked.push(item);
        const number = fieldId ? numberValue(item.cells[fieldId]) : null;
        if (number !== null) numbers.push(number);
      }
    }
    const done = linked.filter(item => item.status === "done").length;
    switch (spec.operation) {
      case "count": return linked.length;
      case "done": return done;
      case "percent": return linked.length ? 100 * done / linked.length : null;
      case "min": return numbers.length ? Math.min(...numbers) : null;
      case "max": return numbers.length ? Math.max(...numbers) : null;
      case "sum":
      case "average": {
        if (!numbers.length) return null;
        const sum = numbers.reduce((total, item) => total + item, 0);
        if (spec.operation === "sum") return Number.isFinite(sum) ? sum : null;
        return Number.isFinite(sum)
          ? sum / numbers.length
          : numbers.reduce((total, item) => total + item / numbers.length, 0);
      }
    }
  }

  async function fieldValue(field: Field, target: Collection, row: Row): Promise<AutomationPropertyValue | undefined> {
    const value = row.cells[field.id];
    const spec = field.spec;
    switch (spec?.kind) {
      case "number": return numberValue(value);
      case "checkbox": return value === "true";
      case "duration": {
        if (!row.period) return null;
        const [from, to = from] = row.period.split("/");
        return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      }
      case "relation": {
        const id = canonicalId(value);
        if (!id) return null;
        const dest = spec.collectionId ? await collection(spec.collectionId, target.pageId) : target;
        return dest?.data.rows.some(row => row.id === value) ? id : undefined;
      }
      case "rollup": return rollup(spec, target, row);
      case "formula": {
        if("expression" in spec){
          // Keep the existing numeric automation contract. Never traverse an
          // unavailable linked page to evaluate a newly authored expression.
          try {
            const value=rowExpression(spec.expression,row,target.data);
            return typeof value==="number"?value:null;
          }catch{return;}
        }
        async function operand(id: string) {
          const field = target.data.fields.find(field => field.id === id);
          if (field?.spec?.kind === "number") return numberValue(row.cells[id]);
          if (field?.spec?.kind === "rollup" && field.spec.operation !== "percent")
            return rollup(field.spec, target, row);
        }
        const left = await operand(spec.left);
        const right = await operand(spec.right);
        if (left === undefined || right === undefined) return;
        if (left === null || right === null) return null;
        const result = { "+": () => left + right, "-": () => left - right,
          "*": () => left * right, "/": () => left / right }[spec.operator]();
        return Number.isFinite(result) ? result : null;
      }
      default: return value || null;
    }
  }

  async function optionsFor(kind: "page" | "member") {
    const { rows } = await ctx.c.query<AutomationOption>(kind === "page"
      ? `SELECT id AS value,title AS label FROM collaboration_rooms WHERE organization_id=$1
         AND kind='page' AND personal_owner_id IS NULL AND NOT archived
         ORDER BY title,id LIMIT 200`
      : `SELECT m.id AS value,a.display_name AS label FROM members m JOIN accounts a ON a.id=m.account_id
         WHERE m.organization_id=$1 AND m.status='ACTIVE'
         ORDER BY a.display_name,m.id LIMIT 200`, [ctx.org.id]);
    return rows;
  }

  async function project(source: ProjectSource, fields?: string[]): Promise<Projection | null> {
    const selected = (id: string) => !fields || fields.includes(id);
    const properties = [...organizationProperties];
    const values = organizationValues(ctx);
    const references: Record<string, AutomationReference> = {};
    const options = new Map<string, AutomationOption[]>();
    const records: Projection["records"] = [];
    let recordId: string | undefined;
    if (source.scope === "page") {
      properties.push(...pageProperties);
      values.pageTitle = override?.title ?? page.title;
      if (own.text && fields?.includes("pageText")) values.pageText = own.text;
      if (fields?.includes("pageContent")) {
        const content = automationContent(snapshot);
        if (content) values.pageContent = content;
      }
      for (const [id, { kind, label, value }] of own.properties) {
        if (source.referenceOptions && (kind === "page" || kind === "member") && !options.has(kind))
          options.set(kind, await optionsFor(kind));
        const choices = kind === "status" ? statusOptions : options.get(kind);
        properties.push({ id, label, kind, source: "page", ...(choices ? { options: choices } : {}) });
        if (!selected(id)) continue;
        if (kind === "checkbox") values[id] = value === "true";
        else if (kind === "number") values[id] = numberValue(value);
        else if (value && (kind === "page" || kind === "member")) {
          const ref = canonicalId(value);
          if (ref && (kind === "page" ? await canSeePage(ref) : await canSeeMember(ref))) values[id] = ref;
        } else values[id] = value || null;
      }
    } else if (source.scope === "database") {
      const target = await collection(source.databaseId ?? "", pageId, false);
      if (!target) return null;
      properties.push({ id: "databaseTitle", label: "Título da base", kind: "text", source: "database" }, ...recordProperties);
      const choices = statusChoices(target.data.statusOptions).map(({ id, label }) => ({ value: id, label }));
      properties.push({ id: "recordStage", label: "Status do registro", kind: "status", source: "record", options: choices });
      values.databaseTitle = target.data.title;
      records.push(...target.data.rows.map(row => ({ id: row.id.toLowerCase(), label: row.name })));
      const row = source.recordId
        ? target.data.rows.find(row => row.id.toLowerCase() === source.recordId)
        : source.sampleRecord ? target.data.rows[0] : undefined;
      for (const field of target.data.fields) {
        const spec = field.spec;
        if (spec?.kind === "lookup" || spec?.kind === "date" || spec?.kind === "url" ||
            spec?.kind === "email" || spec?.kind === "phone" || spec?.kind === "select" ||
            spec?.kind === "multiSelect" || spec?.kind === "person" ||
            spec?.kind === "place" || spec?.kind === "files" || spec?.kind === "sequence" ||
            spec?.kind === "button" || spec?.kind === "createdAt" || spec?.kind === "createdBy" ||
            spec?.kind === "editedAt" || spec?.kind === "editedBy") continue;
        const dest = spec?.kind === "relation" &&
          (source.referenceOptions || (row && selected(field.id) && !source.omitRecordFields))
          ? spec.collectionId ? await collection(spec.collectionId, target.pageId) : target
          : undefined;
        properties.push({ id: field.id, label: field.label, kind: spec?.kind ?? "text", source: "record",
          ...(spec?.kind === "status" ? { options: choices } : {}),
          ...(source.referenceOptions && spec?.kind === "relation" ? {
            options: dest?.data.rows.map(item => ({ value: item.id.toLowerCase(), label: item.name })) ?? [],
          } : {}),
        });
        if (!row || !selected(field.id) || source.omitRecordFields) continue;
        const value = await fieldValue(field, target, row);
        if (value !== undefined) values[field.id] = value;
        if (typeof value === "string" && dest) {
          const item = dest.data.rows.find(item => item.id.toLowerCase() === value);
          if (item) references[field.id] = { id: value, pageId: dest.pageId, databaseId: dest.id, label: item.name };
        }
      }
      if (row) {
        recordId = row.id.toLowerCase();
        if (!source.omitRecordFields) {
          Object.assign(values, builtinRecordValues(row));
          values.recordStage = statusValue(row, target.data.statusOptions);
          if (fields?.includes("recordContent")) {
            const content = await sharedRecordContent(ctx, pageId, target.id + "/" + recordId);
            if (content) values.recordContent = content;
          }
        }
      }
    }
    return { properties, records, recordId, references, values: Object.fromEntries(Object.entries(values).filter(([id]) => selected(id))) };
  }

  return { project };
}

export async function createAutomationProjection(
  ctx: Ctx,
  source: AutomationSource & ProjectOptions,
  override?: Parameters<typeof createAutomationReader>[2],
  fields?: string[],
): Promise<Projection | null> {
  if (source.scope === "organization") {
    const values = organizationValues(ctx);
    return {
      properties: organizationProperties,
      records: [],
      values: Object.fromEntries(Object.entries(values).filter(([id]) => !fields || fields.includes(id))),
    };
  }
  if (!source.pageId) return null;
  const reader = await createAutomationReader(ctx, source.pageId, override);
  return reader ? reader.project(source, fields) : null;
}
