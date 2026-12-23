import { trackRecordProperties } from "./record-properties.js";
import type { EmitAutomation } from "./automations.js";
import * as Y from "yjs";
import {
  childMap,
  collectionLimits,
  collectionNode,
  collectionStore,
  collectionTextSize,
  fitsCollectionText,
  readCollection,
  writeCollection,
} from "../../../packages/content/collection-data.js";
import {
  collectionViewLimits,
  collectionViewsRoot,
} from "../../../packages/contracts/collection-views.js";
import { maxSnapshotBytes } from "../../../packages/contracts/collaboration.js";
import { fail, uuid } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { mergeSnapshot } from "./documents.js";

const missing = () => fail(404, "RESOURCE_NOT_FOUND");
const tooLarge = () => fail(422, "DOMAIN_INVARIANT");

// Historical documents may contain aliases, including deleted keys.
// Stored paths are lowercase, so never guess which alias owns a body.
function checkKeys<T>(map: Y.Map<T>) {
  const seen = new Set<string>();
  for (const key of map._map.keys()) {
    const canonical = key.toLowerCase();
    if (seen.has(canonical)) return tooLarge();
    seen.add(canonical);
  }
}

function blocks(doc: Y.Doc) {
  const active = new Map<string, Y.XmlElement>();
  for (const node of doc
    .getXmlFragment("default")
    .createTreeWalker(() => true)) {
    if (!(node instanceof Y.XmlElement) || node.nodeName !== collectionNode)
      continue;
    const id = node.getAttribute("id");
    if (typeof id === "string") active.set(id, node);
  }
  return active;
}

export function checkCopyAccess(
  snapshot: Buffer | null,
  source: string,
  destination: string,
) {
  if (!snapshot) return missing();
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const active = blocks(doc);
    if (!active.has(source) || !active.has(destination)) return missing();
  } finally {
    doc.destroy();
  }
}

function prepare(snapshot: Buffer, source: string, member: string) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const original = blocks(doc).get(source);
    const parent = original?.parent;
    if (!original || !(parent instanceof Y.XmlFragment)) return missing();
    const position = parent.toArray().findIndex((node) => node === original);
    if (position < 0) return missing();
    const store = collectionStore(doc);
    checkKeys(store);
    const collection = store.get(source);
    const rows = collection && childMap(collection, "rows");
    if (!rows) return missing();
    checkKeys(rows);
    const data = readCollection(collection);
    if (!data) return missing();
    const views = doc.getMap<Y.Map<string>>(collectionViewsRoot);
    const saved = [...views.values()].filter(
      (view) => view.get("collectionId") === source,
    );
    if (
      store.size >= collectionLimits.collections ||
      views.size + saved.length > collectionViewLimits.document
    )
      return tooLarge();
    const id = uuid();
    // Row and field keys are local to their collection. Keeping them preserves
    // formula operands, covers and self-relation values under the new prefix.
    data.title = ("Cópia de " + (data.title.trim() || "Coleção sem título"))
      .slice(0, collectionLimits.title)
      .replace(/[\uD800-\uDBFF]$/, "");
    for (const field of data.fields) {
      const spec = field.spec;
      if (spec?.kind === "files") {
        for (const row of data.rows) delete row.cells[field.id];
      }
      if (
        (spec?.kind === "relation" || spec?.kind === "rollup") &&
        spec.collectionId === source
      )
        field.spec = { ...spec, collectionId: id };
    }
    if (!fitsCollectionText(doc, collectionTextSize(data))) return tooLarge();
    const before = Y.encodeStateVector(doc);
    doc.transact(() => {
      writeCollection(doc, id, data);
      for (const view of saved) {
        const copy = new Y.Map<string>(view.entries());
        copy.set("collectionId", id);
        views.set(uuid(), copy);
      }
      const node = new Y.XmlElement(collectionNode);
      node.setAttribute("id", id);
      parent.insert(position + 1, [node]);
    });
    const update = Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString(
      "base64",
    );
    return {
      id,
      snapshot: mergeSnapshot("page", snapshot, update, member),
      rows: data.rows.map((r) => r.id.toLowerCase()),
    };
  } finally {
    doc.destroy();
  }
}

// Nested IDs are already namespaced by their new parent. Prune hidden
// collections and trash so restoring a source row can never expose its copy.
function copyBody(
  snapshot: Buffer,
  path: string,
  enqueue: (path: string) => void,
) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const active = blocks(doc);
    const store = collectionStore(doc);
    checkKeys(store);
    for (const [id, collection] of store) {
      if (!active.has(id)) {
        store.delete(id);
        continue;
      }
      const rows = childMap(collection, "rows");
      if (!rows) return missing();
      checkKeys(rows);
      const attachments = readCollection(collection)?.fields.filter(field => field.spec?.kind === "files") ?? [];
      for (const [row, entry] of rows) {
        if (entry.has("trashed")) rows.delete(row);
        else {
          for (const field of attachments) entry.delete(field.id);
          enqueue(path + "/" + id.toLowerCase() + "/" + row.toLowerCase());
        }
      }
    }
    const views = doc.getMap<Y.Map<string>>(collectionViewsRoot);
    for (const [key, view] of views)
      if (!active.has(view.get("collectionId") ?? "")) views.delete(key);
    const result = Buffer.from(Y.encodeStateAsUpdate(doc));
    if (result.length > maxSnapshotBytes) return tooLarge();
    return result;
  } finally {
    doc.destroy();
  }
}

// The caller holds the root room lock for the whole transaction. Follow
// only live edges, with a bounded amount of work even for largely empty trees.
export async function duplicateCollection(
  ctx: Ctx,
  room: string,
  path: string,
  source: string,
  current: Buffer | null,
  emitAutomation?: EmitAutomation,
) {
  if (!current) return missing();
  const copy = prepare(current, source, ctx.member.id);
  const prefix = path ? path + "/" : "";
  const oldPrefix = prefix + source.toLowerCase() + "/";
  const newPrefix = prefix + copy.id + "/";
  let pending = copy.rows.map((row) => oldPrefix + row);
  let checked = pending.length,
    records = 0,
    bytes = 0;
  const args = [ctx.org.id, room];
  for (
    let level = path ? path.split("/").length / 2 + 1 : 1;
    pending.length && level <= 8;
    level++
  ) {
    const paths = pending;
    pending = [];
    const sizes = await ctx.c.query<{ count: number; total: number }>(
      `SELECT count(*)::int AS count, COALESCE(sum(octet_length(snapshot)),0)::float8 AS total
       FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=ANY($3::text[])`,
      [...args, paths],
    );
    records += sizes.rows[0].count;
    bytes += sizes.rows[0].total;
    if (records > 1000 || bytes > 16_000_000) return tooLarge();
    if (!sizes.rows[0].count) break;
    const result = await ctx.c.query<{ path: string; snapshot: Buffer }>(
      "SELECT path,snapshot FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=ANY($3::text[])",
      [...args, paths],
    );
    const targets: string[] = [],
      snapshots: Buffer[] = [];
    for (const row of result.rows) {
      targets.push(newPrefix + row.path.slice(oldPrefix.length));
      snapshots.push(
        copyBody(row.snapshot, row.path, (child) => {
          if (level === 8) return;
          if (++checked > 16000) return tooLarge();
          pending.push(child);
        }),
      );
    }
    await ctx.c.query(
      `INSERT INTO collaboration_record_pages (organization_id,room_id,path,snapshot)
       SELECT $1,$2,t.path,t.snapshot FROM unnest($3::text[],$4::bytea[]) AS t(path,snapshot)`,
      [...args, targets, snapshots],
    );
    for (const [index, snapshot] of snapshots.entries()) {
      await trackRecordProperties(ctx, { roomId: room, path: targets[index] }, null, snapshot);
    }
  }
  if (path) {
    await ctx.c.query(
      "UPDATE collaboration_record_pages SET snapshot=$4 WHERE organization_id=$1 AND room_id=$2 AND path=$3",
      [...args, path, copy.snapshot],
    );
  } else {
    await ctx.c.query(
      "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
      [...args, copy.snapshot],
    );
  }
  const [databaseId, recordId] = path.split("/").slice(-2);
  await trackRecordProperties(ctx, { roomId: room, path }, current, copy.snapshot);
  await emitAutomation?.(ctx, room, {
    before: current, after: copy.snapshot,
    record: path ? { databaseId, recordId, nested: path.split("/").length > 2 } : undefined,
  });
  return { id: copy.id, records };
}
