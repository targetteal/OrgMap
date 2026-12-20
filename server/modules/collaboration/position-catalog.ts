import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as Y from "yjs";
import type { Ctx } from "../../src/runtime.js";
import { fail } from "../../src/core.js";
import {
  collectionLimits,
  collectionNode,
  collectionStore,
  childMap,
  readCollection,
  writeCollection,
  type CollectionData,
  type Field,
} from "../../../packages/content/collection-data.js";
import type { EmitAutomation } from "./automations.js";
import { mergeSnapshot } from "./documents.js";

export type CatalogPosition = {
  id: string;
  title: string;
  family: string;
  grade: string;
  template: string;
  version: number;
  archived: boolean;
  values: Record<string, unknown>;
  description: string;
};
export type CatalogField = { id: string; label: string; type: string };
type CatalogPage = {
  id: string;
  title: string;
  collectionId: string;
  records: number;
};
export type PositionCatalogPort = {
  status(ctx: Ctx): Promise<{ available: boolean; pages: CatalogPage[] }>;
  sync(
    ctx: Ctx,
    positions: CatalogPosition[],
    fields: CatalogField[],
    initialize?: boolean,
  ): Promise<CatalogPage[]>;
};

const PAGE_LIMIT = 25;

function stableId(org: string, key: string) {
  const hex = createHash("sha256")
    .update("orgmap-position-catalog:" + org + ":" + key)
    .digest("hex");
  return (
    hex.slice(0, 8) +
    "-" +
    hex.slice(8, 12) +
    "-8" +
    hex.slice(13, 16) +
    "-a" +
    hex.slice(17, 20) +
    "-" +
    hex.slice(20, 32)
  );
}
function roomIds(org: string) {
  return Array.from({ length: PAGE_LIMIT }, (_, index) =>
    stableId(org, "room:" + index),
  );
}
export function isPositionCatalogPage(org: string, id: string) {
  return roomIds(org).includes(id);
}

function clip(value: string, max: number) {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, "");
}
function collection(
  org: string,
  title: string,
  positions: CatalogPosition[],
  fields: CatalogField[],
): CollectionData {
  const builtins = [
    { key: "family", label: "Família" },
    { key: "grade", label: "Grade" },
    { key: "template", label: "Modelo" },
    { key: "state", label: "Situação" },
    { key: "version", label: "Versão" },
  ];
  const fixed: Field[] = builtins.map((field, rank) => ({
    id: stableId(org, field.key),
    label: field.label,
    rank,
    ...(field.key === "version" ? { spec: { kind: "number" as const } } : {}),
  }));
  const extras: Field[] = fields
    .slice(0, collectionLimits.fields - fixed.length)
    .map((field, index) => ({
      id: field.id,
      label: clip(field.label, collectionLimits.label),
      rank: fixed.length + index,
      ...(field.type === "NUMBER"
        ? { spec: { kind: "number" as const } }
        : field.type === "BOOLEAN"
          ? { spec: { kind: "checkbox" as const } }
          : {}),
    }));
  function cell(value: unknown) {
    return typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
      ? clip(String(value), collectionLimits.value)
      : "";
  }
  return {
    title,
    fields: [...fixed, ...extras],
    rows: positions.map((position, rank) => {
      const model =
        position.template === "COMPETENCIES"
          ? "Competências"
          : position.template === "PUBLIC"
            ? "Setor público"
            : "Clássico";
      const values = [
        position.family,
        position.grade,
        model,
        position.archived ? "Arquivado" : "Ativo",
        position.version,
      ];
      return {
        id: position.id,
        name: clip(position.title, collectionLimits.value),
        status: position.archived ? "todo" : "done",
        rank,
        cells: Object.fromEntries(
          [
            ...fixed.map((field, i) => [field.id, cell(values[i])]),
            ...extras.map((field) => [
              field.id,
              cell(position.values[field.id]),
            ]),
          ].filter(([, value]) => value !== ""),
        ),
      };
    }),
  };
}

function snapshot(
  current: Buffer | null,
  catalog: CollectionData,
  collectionId: string,
  member: string,
) {
  const doc = new Y.Doc();
  try {
    if (current) Y.applyUpdate(doc, current);
    const entry = collectionStore(doc).get(collectionId);
    const existing = readCollection(entry);
    const before = Y.encodeStateVector(doc);
    if (!existing) {
      const block = new Y.XmlElement(collectionNode);
      block.setAttribute("id", collectionId);
      doc.getXmlFragment("default").push([block]);
      writeCollection(doc, collectionId, catalog);
    } else {
      if (isDeepStrictEqual(existing, catalog)) return current;
      const fields = childMap(entry, "fields")!;
      const rows = childMap(entry, "rows")!;
      const oldFields = new Map(
        existing.fields.map((field) => [field.id, field]),
      );
      const oldRows = new Map(existing.rows.map((row) => [row.id, row]));
      // Native records keep their original Y.Map identity and record body.
      doc.transact(() => {
        for (const field of catalog.fields) {
          if (isDeepStrictEqual(oldFields.get(field.id), field)) continue;
          const { id, ...properties } = field;
          fields.set(id, new Y.Map<unknown>(Object.entries(properties)));
        }
        const nextFields = new Set(catalog.fields.map((field) => field.id));
        for (const id of fields.keys())
          if (!nextFields.has(id)) fields.delete(id);
        for (const row of catalog.rows) {
          if (isDeepStrictEqual(oldRows.get(row.id), row)) continue;
          const values = {
            name: row.name,
            status: row.status,
            rank: row.rank,
            ...row.cells,
          };
          const record = rows.get(row.id);
          if (!record)
            rows.set(row.id, new Y.Map<unknown>(Object.entries(values)));
          else {
            for (const key of record.keys())
              if (!Object.hasOwn(values, key)) record.delete(key);
            for (const [key, value] of Object.entries(values)) {
              if (record.get(key) !== value) record.set(key, value);
            }
          }
        }
      });
    }
    return mergeSnapshot(
      "page",
      current,
      Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString("base64"),
      member,
    );
  } finally {
    doc.destroy();
  }
}

function bodySnapshot(current: Buffer | null, text: string, member: string) {
  const doc = new Y.Doc();
  try {
    if (current) Y.applyUpdate(doc, current);
    const before = Y.encodeStateVector(doc);
    const fragment = doc.getXmlFragment("default");
    if (fragment.length) fragment.delete(0, fragment.length);
    for (const line of text
      .split("\n")
      .map((line) => clip(line, 1500))
      .filter(Boolean)) {
      const node = new Y.XmlElement("paragraph");
      fragment.push([node]);
      node.push([new Y.XmlText(line)]);
    }
    return mergeSnapshot(
      "page",
      current,
      Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString("base64"),
      member,
    );
  } finally {
    doc.destroy();
  }
}

function readCatalog(current: Buffer | null, id: string) {
  if (!current) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, current);
    return readCollection(collectionStore(doc).get(id));
  } finally {
    doc.destroy();
  }
}

export function createPositionCatalogPort(
  emit: EmitAutomation,
): PositionCatalogPort {
  async function scope(ctx: Ctx) {
    if (ctx.member.member_type !== "MEMBER") return false;
    const settings = await ctx.c.query<{ enabled: string[] }>(
      "SELECT enabled FROM collaboration_settings WHERE organization_id=$1",
      [ctx.org.id],
    );
    if (!settings.rows[0]?.enabled.includes("pages")) return false;
    await ctx.c.query(
      "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
      [ctx.member.id],
    );
    return true;
  }
  async function pages(ctx: Ctx, lock = false) {
    const reserved = roomIds(ctx.org.id);
    return (
      await ctx.c.query<{
        id: string;
        title: string;
        snapshot: Buffer | null;
        archived: boolean;
      }>(
        `SELECT id,title,snapshot,archived FROM collaboration_rooms
      WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND kind='page' AND personal_owner_id IS NULL
      ORDER BY array_position($2::uuid[],id)${lock ? " FOR UPDATE" : ""}`,
        [ctx.org.id, reserved],
      )
    ).rows;
  }
  async function status(ctx: Ctx) {
    if (!(await scope(ctx))) return { available: false, pages: [] };
    return {
      available: true,
      pages: (await pages(ctx))
        .filter((row) => !row.archived)
        .map((row) => {
          const collectionId = stableId(ctx.org.id, row.id);
          return {
            id: row.id,
            title: row.title,
            collectionId,
            records: readCatalog(row.snapshot, collectionId)?.rows.length ?? 0,
          };
        }),
    };
  }
  return {
    status,
    async sync(ctx, positions, fields, initialize = false) {
      if (!(await scope(ctx))) {
        if (initialize) fail(403, "MODULE_DISABLED");
        return [];
      }
      const existing = await pages(ctx, true);
      if (!initialize && !existing.length) return [];
      const ids = roomIds(ctx.org.id),
        size = collectionLimits.rows;
      if (positions.length > ids.length * size)
        fail(422, "POSITION_CATALOG_CAPACITY");
      const versionField = stableId(ctx.org.id, "version");
      const unplaced = new Map(
        positions.map((position) => [position.id, position]),
      );
      const slots = ids.map((roomId) => {
        const previous = existing.find((row) => row.id === roomId);
        const collectionId = stableId(ctx.org.id, roomId);
        const old = readCatalog(previous?.snapshot ?? null, collectionId);
        const band = (old?.rows ?? []).flatMap(({ id }) => {
          const position = unplaced.get(id);
          unplaced.delete(id);
          return position ? [position] : [];
        });
        return { roomId, collectionId, previous, old, band };
      });
      // Keep a record at its original page address even if another writer's
      // new profile has an earlier timestamp than the currently visible rows.
      const additions = [...unplaced.values()];
      let cursor = 0;
      for (const { previous, band } of slots) {
        if (previous?.archived && !initialize) continue;
        const next = additions.slice(cursor, cursor + size - band.length);
        band.push(...next);
        cursor += next.length;
      }
      if (cursor < additions.length) fail(422, "POSITION_CATALOG_CAPACITY");
      for (const [index, slot] of slots.entries()) {
        const { roomId, collectionId, previous, old, band } = slot;
        if (previous?.archived && !initialize) continue;
        if (!previous && !band.length && index !== 0) continue;
        const title =
          index === 0
            ? "Catálogo de cargos"
            : "Catálogo de cargos " + (index + 1);
        const data = collection(ctx.org.id, title, band, fields);
        const update = snapshot(
          previous?.snapshot ?? null,
          data,
          collectionId,
          ctx.member.id,
        );
        if (!update) continue;
        if (!previous)
          await ctx.c.query(
            `INSERT INTO collaboration_rooms(organization_id,id,kind,title,page_locked,snapshot)
        VALUES($1,$2,'page',$3,true,$4)`,
            [ctx.org.id, roomId, title, update],
          );
        else if (update !== previous.snapshot || previous.archived) {
          // Keep the native revision trigger and its lock check. The generated
          // page is locked to other transactions until all writes are committed.
          await ctx.c.query(
            "UPDATE collaboration_rooms SET page_locked=false WHERE organization_id=$1 AND id=$2",
            [ctx.org.id, roomId],
          );
          await ctx.c.query(
            "UPDATE collaboration_rooms SET snapshot=$3,page_locked=true,archived=false WHERE organization_id=$1 AND id=$2",
            [ctx.org.id, roomId, update],
          );
        }
        if (previous && update === previous.snapshot && !previous.archived)
          continue;
        const versions = new Map(
          old?.rows.map((row) => [row.id, row.cells[versionField]]),
        );
        for (const position of band) {
          if (versions.get(position.id) === String(position.version)) continue;
          const path = collectionId + "/" + position.id;
          const { rows } = await ctx.c.query<{ snapshot: Buffer }>(
            `SELECT snapshot FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=$3`,
            [ctx.org.id, roomId, path],
          );
          const record = bodySnapshot(
            rows[0]?.snapshot ?? null,
            position.description,
            ctx.member.id,
          );
          await ctx.c.query(
            `INSERT INTO collaboration_record_pages(organization_id,room_id,path,snapshot)
            VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,room_id,path) DO UPDATE SET snapshot=excluded.snapshot`,
            [ctx.org.id, roomId, path, record],
          );
        }
        await emit(ctx, roomId, {
          before: previous?.snapshot ?? null,
          after: update,
        });
      }
      return (await status(ctx)).pages;
    },
  };
}
