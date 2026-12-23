import { editProperty, type EditProperty } from "../../../packages/content/property-edit.js";
import { summarizePage } from "../../../packages/content/page-preview.js";
import { styleRoot, validStyle } from "../../../packages/contracts/page-studio.js";
import type { EmitAutomation } from "./automations.js";
import { registerLibraryLayout } from "./library-layout.js";
import {
  checkCopyAccess,
  duplicateCollection,
} from "./duplicate-collection.js";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as Y from "yjs";
import {
  collectionNode,
  collectionRoot,
  childMap,
  collectionStatusOptions,
  isStatus,
  readCollection,
  setRecordStatus,
  statusChoices,
  statusValue,
  uuid,
} from "../../../packages/content/collection-data.js";
import { maxSnapshotBytes } from "../../../packages/contracts/collaboration.js";
import { validLocation } from "../../../packages/contracts/collection-location.js";
import { validPeriod } from "../../../packages/contracts/collection-period.js";
import { parseRelationAddress, validPropertyCell, validSpec } from "../../../packages/contracts/collection-property.js";
import { maxStatusOptions, validStatusLabel, type StatusOption } from "../../../packages/contracts/collection-status.js";
import { body, fail, Failure, id, uuid as newId } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { listRecordProperties, touchRecordBody, trackRecordProperties } from "./record-properties.js";
import { maxEncodedUpdateLength, mergeSnapshot } from "./documents.js";

// Wildcard avoids the router's single parameter size limit for nested records.
// Only a bounded sequence of complete collection/row pairs is accepted.
function target(request: FastifyRequest) {
  const params = request.params as { roomId: string; "*": string };
  const raw = params["*"];
  const writing = request.method === "POST";
  if (writing && !raw.endsWith("/updates"))
    return fail(404, "RESOURCE_NOT_FOUND");
  const path = writing ? raw.slice(0, -"/updates".length) : raw;
  return parseTarget(id(params.roomId), path);
}

function parseTarget(roomId: string, path: unknown) {
  if (typeof path !== "string" || path.length > 8 * 2 * (36 + 1) - 1)
    return fail(400, "INVALID_REQUEST");
  const ids = path.split(".");
  if (
    ids.length % 2 ||
    ids.some((key) => key !== key.toLowerCase() || !uuid.test(key))
  )
    return fail(400, "INVALID_REQUEST");
  return { roomId, ids, path: ids.join("/") };
}

// The original page format accepts uppercase UUIDs. Never guess between
// multiple legacy keys that would share a canonical record address.
function uniqueKey<T>(map: Y.Map<T>, id: string) {
  const matches = [...map._map.keys()].filter(
    (key) => key.toLowerCase() === id,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

// Removing a block can leave its map alive for undo. A surviving map alone
// must not make a detached record readable.
export function activeRecord(
  snapshot: Buffer | Y.Doc | null,
  collection: string,
  row: string,
  includeFiles = false,
  includePage = false,
) {
  if (
    !snapshot ||
    (!(snapshot instanceof Y.Doc) && snapshot.byteLength > maxSnapshotBytes)
  )
    return false;
  const doc = snapshot instanceof Y.Doc ? snapshot : new Y.Doc();
  try {
    if (!(snapshot instanceof Y.Doc)) Y.applyUpdate(doc, snapshot);
    if (
      doc.store.pendingStructs ||
      doc.store.pendingDs ||
      doc.getSubdocs().size
    )
      return false;
    const collections = doc.getMap(collectionRoot);
    const key = uniqueKey(collections, collection);
    if (!key) return false;
    const data = collections.get(key);
    if (!(data instanceof Y.Map)) return false;
    const rows = data.get("rows");
    if (!(rows instanceof Y.Map)) return false;
    const rowKey = uniqueKey(rows, row);
    const record = rowKey && rows.get(rowKey);
    if (!(record instanceof Y.Map) || record.has("trashed")) return false;
    for (const node of doc
      .getXmlFragment("default")
      .createTreeWalker(() => true)) {
      if (
        node instanceof Y.XmlElement &&
        node.nodeName === collectionNode &&
        node.getAttribute("id") === key
      ) {
        const files: string[] = [];
        const fields = data.get("fields");
        if (includeFiles && fields instanceof Y.Map) {
          for (const [fieldId, field] of fields) {
            if (!(field instanceof Y.Map) || field.get("spec")?.kind !== "files") continue;
            const value = record.get(fieldId);
            if (typeof value === "string") files.push(...value.split(",").filter(id => uuid.test(id)));
          }
        }
        return {
          ...(includeFiles ? { files } : {}),
          ...(includePage && typeof record.get("pageId") === "string"
            ? { pageId: record.get("pageId") as string }
            : {}),
          name:
            typeof record.get("name") === "string"
              ? (record.get("name") as string)
              : "",
          collection:
            typeof data.get("title") === "string"
              ? (data.get("title") as string)
              : "",
        };
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    if (!(snapshot instanceof Y.Doc)) doc.destroy();
  }
}

export async function resolveRecordDocument(
  ctx: Ctx,
  ref: ReturnType<typeof target>,
  room: (ctx: Ctx, roomId: string) => Promise<{ kind: string }>,
  lock = false,
  allowLockedLeaf = false,
) {
  const { roomId, ids, path } = ref;
  if ((await room(ctx, roomId)).kind !== "page")
    return fail(422, "DOMAIN_INVARIANT");
  // Serialize first writers even before there is a record row to lock.
  // All body writes lock the root first, as do edits to the root collection.
  const root = await ctx.c.query<{ snapshot: Buffer | null; page_locked: boolean }>(
    "SELECT snapshot,page_locked FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT archived" +
      (lock ? " FOR UPDATE" : ""),
    [ctx.org.id, roomId],
  );
  if (lock && root.rows[0]?.page_locked) return fail(403, "ACTION_DENIED");
  let parent = root.rows[0]?.snapshot ?? null;
  if (!path) return parent;
  const ancestors = [];
  for (let i = 2; i <= ids.length; i += 2)
    ancestors.push(ids.slice(0, i).join("/"));
  const result = await ctx.c.query<{ path: string; snapshot: Buffer; page_locked: boolean }>(
    "SELECT path,snapshot,page_locked FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=ANY($3::text[])",
    [ctx.org.id, roomId, ancestors],
  );
  const documents = new Map(result.rows.map(row => [row.path, row]));
  for (const [index, key] of ancestors.entries()) {
    const entry = activeRecord(parent, ids[2 * index], ids[2 * index + 1], false, true);
    if (!entry || entry.pageId)
      return fail(404, "RESOURCE_NOT_FOUND");
    const document = documents.get(key);
    if (lock && document?.page_locked && !(allowLockedLeaf && key === path))
      return fail(403, "ACTION_DENIED");
    parent = document?.snapshot ?? null;
  }
  return parent;
}

function pageCover(snapshot: Buffer | null) {
  if (!snapshot) return {};
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const style = doc.getMap<string>(styleRoot);
    const { cover, position, icon } = style.toJSON();
    return {
      ...(validStyle("cover", cover) ? { cover } : {}),
      ...(validStyle("position", position) ? { position } : {}),
      ...(validStyle("icon", icon) ? { icon } : {}),
    };
  } finally {
    doc.destroy();
  }
}

export function registerRecordPages(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write") => TenantOptions,
  room: (ctx: Ctx, roomId: string) => Promise<{ kind: string }>,
  notify: (request: FastifyRequest) => void,
  notifyRoot: (request: FastifyRequest, full?:boolean, destination?:string) => void,
  notifyCatalog: (request: FastifyRequest) => void,
  emitAutomation: EmitAutomation,
) {
  const route = base + "/rooms/:roomId/records/*";
  registerLibraryLayout(app, core, base, scope);
  const resolve = (ctx: Ctx, ref: ReturnType<typeof target>, lock = false) =>
    resolveRecordDocument(ctx, ref, room, lock);

  app.get(base + "/rooms/:roomId/base-item-origin", (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const pageId = id((request.params as { roomId: string }).roomId).toLowerCase();
    return core.tenant(request, scope("read"), async ctx => {
      if ((await room(ctx, pageId)).kind !== "page") return {};
      const { rows: [item] } = await ctx.c.query<{ parent_id: string | null }>(
        "SELECT parent_id FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, pageId],
      );
      if (!item?.parent_id) return {};
      const roomId = item.parent_id;
      let snapshot: Buffer | null;
      try {
        snapshot = await resolve(ctx, { roomId, ids: [], path: "" });
      } catch (error) {
        if (error instanceof Failure && [403, 404, 422].includes(error.status)) return {};
        throw error;
      }
      if (!snapshot) return {};
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, snapshot);
        const collections = doc.getMap<Y.Map<unknown>>(collectionRoot);
        const matches = new Set<string>();
        for (const node of doc.getXmlFragment("default").createTreeWalker(() => true)) {
          if (!(node instanceof Y.XmlElement) || node.nodeName !== collectionNode) continue;
          const collectionId = node.getAttribute("id");
          if (!collectionId || !uuid.test(collectionId) ||
              uniqueKey(collections, collectionId.toLowerCase()) !== collectionId) continue;
          const rows = childMap(collections.get(collectionId), "rows");
          for (const [rowId, row] of rows ?? []) {
            if (row.has("trashed") || String(row.get("pageId")).toLowerCase() !== pageId ||
                !uuid.test(rowId) || uniqueKey(rows!, rowId.toLowerCase()) !== rowId) continue;
            matches.add(collectionId.toLowerCase() + "." + rowId.toLowerCase());
          }
          if (matches.size > 1) return {};
        }
        const [path] = matches;
        return path ? { roomId, path, collectionId: path.split(".")[0] } : {};
      } finally {
        doc.destroy();
      }
    });
  });

  app.get(base + "/rooms/:roomId/record-properties/:collectionId", (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return core.tenant(request, scope("read"), async (ctx) => {
      const params = request.params as { roomId: string; collectionId: string };
      const roomId = id(params.roomId);
      const value = (request.query as { parent?: string }).parent;
      const ref = value === undefined ? { roomId, ids: [], path: "" } : parseTarget(roomId, value);
      return listRecordProperties(ctx, ref, id(params.collectionId).toLowerCase(), await resolve(ctx, ref));
    });
  });

  app.post(
    base + "/rooms/:roomId/duplicate-collection",
    { bodyLimit: 1024 },
    async (request) => {
      const roomId = id((request.params as { roomId: string }).roomId);
      const input = body(request, ["collectionId", "parentPath"]);
      const source = id(input.collectionId);
      const ref =
        input.parentPath === undefined
          ? { roomId, ids: [], path: "" }
          : parseTarget(roomId, input.parentPath);
      const guard = scope("write");
      guard.beforeReplay = async (ctx, result) => {
        checkCopyAccess(await resolve(ctx, ref), source, result.id);
      };
      const response = await core.tenant(request, guard, async (ctx) =>
        duplicateCollection(
          ctx,
          roomId,
          ref.path,
          source,
          await resolve(ctx, ref, true),
          emitAutomation,
        ),
      );
      if (ref.path) notify(request);
      else notifyRoot(request);
      return response;
    },
  );

  app.get(base + "/rooms/:roomId/page-cover", (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const roomId = id((request.params as { roomId: string }).roomId);
    const iconOnly = (request.query as { part?: string }).part === "icon";
    return core.tenant(request, scope("read"), async ctx => {
      const snapshot=await resolve(ctx,{roomId,ids:[],path:""});
      if((request.query as {part?:string}).part==="content")return {excerpt:summarizePage(snapshot).text?.slice(0,280)};
      const appearance = pageCover(snapshot);
      return iconOnly ? { icon: appearance.icon } : appearance;
    });
  });

  function studio(request: FastifyRequest) {
    const params = request.params as { roomId: string; "*": string };
    const [address, action, version, extra] = params["*"].split("/");
    if (!action || action === "updates") return;
    if (extra !== undefined || (version !== undefined && !/^[0-9]{1,19}$/.test(version)))
      return fail(400, "INVALID_REQUEST");
    return { ref: parseTarget(id(params.roomId), address), action, version };
  }

  async function state(ctx: Ctx, ref: ReturnType<typeof target>) {
    return (await ctx.c.query<{ page_locked: boolean }>(
      "SELECT page_locked FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=$3",
      [ctx.org.id, ref.roomId, ref.path],
    )).rows[0];
  }

  async function boundRecord(ctx: Ctx, ref: ReturnType<typeof target>, destination: string | undefined, write = false) {
    const { roomId, ids } = ref;
    const [collectionId, rowId] = ids.slice(-2);
    const ancestors = ids.slice(0, -2);
    const parent = { roomId, ids: ancestors, path: ancestors.join("/") };
    const snapshot = await resolve(ctx, parent, write);
    const entry = activeRecord(snapshot, collectionId, rowId, false, true);
    if (!snapshot || !entry || (destination && entry.pageId?.toLowerCase() !== destination))
      return fail(404, "RESOURCE_NOT_FOUND");
    if (destination && (await room(ctx, destination)).kind !== "page") return fail(404, "RESOURCE_NOT_FOUND");
    const { rows: [flags] } = await ctx.c.query<{ locked: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM collaboration_rooms
         WHERE organization_id=$1 AND id IN ($2,$3) AND page_locked
       ) OR EXISTS (
         SELECT 1 FROM collaboration_record_pages
         WHERE organization_id=$1 AND room_id=$2 AND page_locked
           AND (path=$4 OR starts_with($4,path || '/'))
       ) AS locked`, [ctx.org.id, roomId, destination ?? null, parent.path],
    );
    if (write && flags.locked) return fail(403, "ACTION_DENIED");
    return { snapshot, parent, collectionId, rowId, locked: flags.locked };
  }

  async function saveRecordParent(ctx: Ctx, parent: ReturnType<typeof target>, snapshot: Buffer, doc: Y.Doc, vector: Uint8Array) {
    const update = Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64");
    const next = mergeSnapshot("page", snapshot, update, ctx.member.id);
    if (parent.path) {
      await ctx.c.query(
        "UPDATE collaboration_record_pages SET snapshot=$4 WHERE organization_id=$1 AND room_id=$2 AND path=$3",
        [ctx.org.id, parent.roomId, parent.path, next],
      );
    } else {
      await ctx.c.query(
        "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, parent.roomId, next],
      );
    }
    await trackRecordProperties(ctx, parent, snapshot, next);
    if (!parent.path) await emitAutomation(ctx, parent.roomId, { before: snapshot, after: next });
  }

  async function writeReverse(request: FastifyRequest, ref: ReturnType<typeof target>) {
    const input=body(request,["field","roomId","path","expected","add"]);
    const targetRef=parseTarget(id(input.roomId).toLowerCase(),input.path);
    const field=id(input.field),{expected,add}=input;
    if(typeof expected!=="string"||expected.length>500||typeof add!=="boolean"||
       ref.ids.length!==2||targetRef.ids.length!==2||
       (targetRef.roomId===ref.roomId&&targetRef.path===ref.path))return fail(400,"INVALID_REQUEST");
    const guard=scope("write");
    async function pair(ctx:Ctx,write=false){
      // Lock both roots in stable order, including empty and newly materialized items.
      if(targetRef.roomId<ref.roomId)await boundRecord(ctx,targetRef,undefined,write);
      const src=await boundRecord(ctx,ref,undefined,write);
      if(targetRef.roomId>=ref.roomId)await boundRecord(ctx,targetRef,undefined,write);
      return src;
    }
    guard.beforeReplay=async ctx=>{await pair(ctx)};
    const result=await core.tenant(request,guard,async ctx=>{
      const {snapshot,parent,collectionId,rowId}=await pair(ctx,true);
      const doc=new Y.Doc();
      try{
        Y.applyUpdate(doc,snapshot);
        const collections=doc.getMap<Y.Map<unknown>>(collectionRoot);
        const collection=collections.get(uniqueKey(collections,collectionId)!)!;
        const property=readCollection(collection)?.fields.find(f=>f.id===field);
        const spec=property?.spec;
        if(spec?.kind!=="relation"||!property?.presentation?.reciprocal)return fail(409,"VERSION_CONFLICT");
        const address=spec.collectionId??collectionId;
        const remote=parseRelationAddress(address);
        if((remote?.roomId??ref.roomId)!==targetRef.roomId||(remote?.collectionId??address)!==targetRef.ids[0])
          return fail(409,"VERSION_CONFLICT");
        const rows=childMap(collection,"rows")!;
        const row=rows.get(uniqueKey(rows,rowId)!)!;
        if((row.get(field)??"")!==expected)return fail(409,"VERSION_CONFLICT");
        const links=new Set(expected.split(",").filter(Boolean));
        const key=targetRef.ids[1];
        if(add)links.add(key);else links.delete(key);
        const value=[...links].join(",");
        if(!validPropertyCell(spec,value))return fail(409,"VERSION_CONFLICT");
        if(value!==expected){
          const vector=Y.encodeStateVector(doc);
          if(value)row.set(field,value);else row.delete(field);
          await saveRecordParent(ctx,parent,snapshot,doc,vector);
        }
        return {value};
      }finally{doc.destroy()}
    });
    notifyRoot(request);
    return result;
  }

  async function writeProperty(request: FastifyRequest, ref: ReturnType<typeof target>) {
    const input = body(request, ["pageId", "edit"]);
    const edit=input.edit as EditProperty;
    const spec=edit?.before?.spec;
    const remote=edit?.link && spec?.kind==="relation" && typeof spec.collectionId==="string"
      ? parseRelationAddress(spec.collectionId) : undefined;
    const destination = input.pageId===undefined ? undefined : id(input.pageId).toLowerCase();
    if(!destination && !remote)return fail(400,"INVALID_REQUEST");
    const other=remote && remote.roomId!==ref.roomId ? {roomId:remote.roomId,ids:[],path:""} : undefined;
    const guard = scope("write");
    guard.beforeReplay = async ctx => {
      await boundRecord(ctx, ref, destination);
      if(other)await resolve(ctx,other);
    };
    const result = await core.tenant(request, guard, async ctx => {
      // Lock both room roots in a consistent order for opposite-direction links.
      const first=other && other.roomId<ref.roomId ? await resolve(ctx,other,true) : undefined;
      const { snapshot, parent, collectionId, rowId } = await boundRecord(ctx, ref, destination, true);
      const doc = new Y.Doc();
      const linked = other ? new Y.Doc() : doc;
      try {
        Y.applyUpdate(doc, snapshot);
        const collections = doc.getMap<Y.Map<unknown>>(collectionRoot);
        const collection = collections.get(uniqueKey(collections, collectionId)!)!;
        const vector = Y.encodeStateVector(doc);
        const otherSnapshot=other ? first??await resolve(ctx,other,true):undefined;
        if(other){
          if(!otherSnapshot)return fail(404,"RESOURCE_NOT_FOUND");
          Y.applyUpdate(linked,otherSnapshot);
        }
        const linkVector=Y.encodeStateVector(linked);
        let targetCollection:Y.Map<unknown>|undefined;
        if(remote){
          if(!edit.link || "status" in edit || "create" in edit || parent.path)return fail(400,"INVALID_REQUEST");
          targetCollection=linked.getMap<Y.Map<unknown>>(collectionRoot).get(remote.collectionId);
          const live=Array.from(linked.getXmlFragment("default").createTreeWalker(()=>true)).some(node=>
            node instanceof Y.XmlElement && node.nodeName===collectionNode && node.getAttribute("id")===remote.collectionId);
          if(!targetCollection||!live)return fail(404,"RESOURCE_NOT_FOUND");
        }
        const error = editProperty(collection, edit, uniqueKey(childMap(collection,"rows")!,rowId),targetCollection);
        if (error) return { error };
        if(other && otherSnapshot)await saveRecordParent(ctx,other,otherSnapshot,linked,linkVector);
        await saveRecordParent(ctx, parent, snapshot, doc, vector);
        return { source: readCollection(collection) };
      } finally { if(other)linked.destroy();doc.destroy(); }
    });
    if (ref.ids.length > 2) notify(request);
    else notifyRoot(request);
    if(other)notifyRoot(request,false,other.roomId);
    return result;
  }

  async function writeStatusChoice(request: FastifyRequest, ref: ReturnType<typeof target>) {
    const input = body(request, ["pageId", "field", "choice", "label", "phase", "expected"]);
    const destination = input.pageId === undefined ? undefined : id(input.pageId).toLowerCase();
    const { choice, label, phase, expected } = input;
    const field = input.field === undefined ? undefined : id(input.field);
    if (typeof expected !== "string" || expected.length > 36 ||
        (choice === undefined ? !validStatusLabel(label) || !isStatus(phase)
          : typeof choice !== "string" || choice.length > 36 || label !== undefined || phase !== undefined))
      return fail(400, "INVALID_REQUEST");
    const guard = scope("write");
    guard.beforeReplay = async ctx => { await boundRecord(ctx, ref, destination); };
    const result = await core.tenant(request, guard, async ctx => {
      const { snapshot, parent, collectionId, rowId } = await boundRecord(ctx, ref, destination, true);
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, snapshot);
        const collections = doc.getMap<Y.Map<unknown>>(collectionRoot);
        const collection = collections.get(uniqueKey(collections, collectionId)!)!;
        const rows = childMap(collection, "rows")!;
        const row = rows.get(uniqueKey(rows, rowId)!)!;
        const spec = field ? childMap(collection, "fields")?.get(field)?.get("spec") : undefined;
        if (field && (!validSpec(spec) || spec.kind !== "status"))
          return fail(404, "RESOURCE_NOT_FOUND");
        const custom = collectionStatusOptions(collection) ?? [];
        const choices = statusChoices(custom);
        const old = field ? row.get(field) ?? "" : statusValue({
          status: row.get("status") as "todo" | "doing" | "done",
          stage: row.get("stage") as string | undefined,
        }, custom);
        const selected: StatusOption | undefined = choice === undefined
          ? choices.find(item => item.label.toLocaleLowerCase("pt-BR") === label.toLocaleLowerCase("pt-BR"))
          : field && choice === "" ? { id: "", phase: "todo", label: "" } : choices.find(item => item.id === choice);
        if (selected && selected.id === old) return selected;
        if (old !== expected) return fail(409, "VERSION_CONFLICT");
        const vector = Y.encodeStateVector(doc);
        const next: StatusOption = selected ?? { id: newId(), label, phase };
        if (!selected) {
          if (choice !== undefined || custom.length >= maxStatusOptions) return fail(422, "DOMAIN_INVARIANT");
          const existing = collection.get("statusOptions");
          const options: Y.Map<unknown> = existing instanceof Y.Map ? existing : new Y.Map<unknown>();
          if (!existing) collection.set("statusOptions", options);
          options.set(next.id, { label, phase });
        }
        if (field) row.set(field, next.id);
        else setRecordStatus(row, next);
        await saveRecordParent(ctx, parent, snapshot, doc, vector);
        return next;
      } finally {
        doc.destroy();
      }
    });
    if (ref.ids.length > 2) notify(request);
    else notifyRoot(request);
    return result;
  }

  async function recordFields(ctx: Ctx, ref: ReturnType<typeof target>, destination: string) {
    const { snapshot, parent, collectionId, rowId, locked } = await boundRecord(ctx, ref, destination);
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, snapshot);
      const collections = doc.getMap<Y.Map<unknown>>(collectionRoot);
      const source = readCollection(collections.get(uniqueKey(collections, collectionId)!));
      const row = source?.rows.find(row => row.id.toLowerCase() === rowId);
      if (!source || !row) return fail(404, "RESOURCE_NOT_FOUND");
      const { records } = await listRecordProperties(ctx, parent, collectionId, snapshot);
      return { source, rowId: row.id, locked, metadata: records.find(record => record.recordId === rowId) };
    } finally {
      doc.destroy();
    }
  }

  async function writeRecordField(request: FastifyRequest, ref: ReturnType<typeof target>) {
    const input = body(request, ["pageId", "field", "value", "expected"]);
    const destination = id(input.pageId).toLowerCase();
    const { field, value, expected } = input;
    if (typeof field !== "string" || typeof value !== "string" || typeof expected !== "string" ||
        field.length > 36 || value.length > 2000 || expected.length > 2000)
      return fail(400, "INVALID_REQUEST");
    const guard = scope("write");
    guard.beforeReplay = async ctx => { await boundRecord(ctx, ref, destination); };
    const response = await core.tenant(request, guard, async ctx => {
      const { snapshot, parent, collectionId, rowId } = await boundRecord(ctx, ref, destination, true);
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, snapshot);
        const collections = doc.getMap<Y.Map<unknown>>(collectionRoot);
        const collection = collections.get(uniqueKey(collections, collectionId)!);
        const rows = childMap(collection, "rows")!;
        const row = rows.get(uniqueKey(rows, rowId)!)!;
        const fields = childMap(collection, "fields");
        const property = fields?.get(field);
        const spec = property?.get("spec");
        if (spec !== undefined && !validSpec(spec)) return fail(400, "INVALID_REQUEST");
        const valid = field === "status" ? isStatus(value)
          : field === "period" ? value === "" || validPeriod(value)
          : field === "location" ? value === "" || validLocation(value)
          : property && validPropertyCell(spec, value);
        if (!valid) return fail(400, "INVALID_REQUEST");
        const old = row.get(field) ?? "";
        if (old === value && (field !== "status" || !row.has("stage"))) return { ok: true };
        if (old !== expected) return fail(409, "VERSION_CONFLICT");
        const vector = Y.encodeStateVector(doc);
        if (!value && (field === "period" || field === "location" || spec?.kind === "files"))
          row.delete(field);
        else row.set(field, value);
        if (field === "status") row.delete("stage");
        await saveRecordParent(ctx, parent, snapshot, doc, vector);
        return { ok: true };
      } finally {
        doc.destroy();
      }
    });
    if (ref.ids.length > 2) notify(request);
    else notifyRoot(request);
    return response;
  }

  async function readStudio(ctx: Ctx, command: NonNullable<ReturnType<typeof studio>>) {
    const { ref, action, version } = command;
    if (action !== "versions") return fail(404, "RESOURCE_NOT_FOUND");
    await resolve(ctx, ref);
    const params = [ctx.org.id, ref.roomId, ref.path];
    if (version) {
      const { rows: [match] } = await ctx.c.query<{ source: Buffer }>(
        `SELECT decode(entry->>'source','base64') AS source
         FROM collaboration_record_pages CROSS JOIN LATERAL jsonb_array_elements(page_history) entry
         WHERE organization_id=$1 AND room_id=$2 AND path=$3 AND entry->>'version'=$4`,
        [...params, version],
      );
      if (!match) return fail(404, "RESOURCE_NOT_FOUND");
      return { version, text: summarizePage(match.source).text ?? "" };
    }
    const { rows: [activity] } = await ctx.c.query(
      `SELECT page_edits AS edits,page_edited_at AS at,page_editor AS author,
        ARRAY(SELECT entry - 'source' FROM jsonb_array_elements(page_history) entry) AS versions
       FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=$3`, params,
    );
    return activity ?? { edits: "0", at: null, author: null, versions: [] };
  }

  async function materialize(request: FastifyRequest, ref: ReturnType<typeof target>) {
    body(request, []);
    const { roomId, ids, path } = ref;
    const parentIds = ids.slice(0, -2);
    const parent = { roomId, ids: parentIds, path: parentIds.join("/") };
    const [collectionId, rowId] = ids.slice(-2);
    const guard = scope("write");
    async function authorize(ctx: Ctx, lock = false) {
      const snapshot = await resolve(ctx, parent, lock);
      const entry = activeRecord(snapshot, collectionId, rowId, false, true);
      if (!entry || !snapshot) return fail(404, "RESOURCE_NOT_FOUND");
      return { snapshot, entry };
    }
    async function linkedPage(ctx: Ctx, pageId: string) {
      if ((await room(ctx, pageId)).kind !== "page") return fail(404, "RESOURCE_NOT_FOUND");
      return { id: pageId };
    }
    guard.beforeReplay = async (ctx, prior) => {
      const { entry } = await authorize(ctx);
      if (entry.pageId !== prior.id) return fail(404, "RESOURCE_NOT_FOUND");
      await linkedPage(ctx, prior.id);
    };
    const response = await core.tenant(request, guard, async ctx => {
      const observed = await authorize(ctx);
      if (observed.entry.pageId) return linkedPage(ctx, observed.entry.pageId);
      const { snapshot, entry } = await authorize(ctx, true);
      if (entry.pageId) return linkedPage(ctx, entry.pageId);
      const pageId = newId();
      const args = [ctx.org.id, roomId, path, pageId];
      const title = Array.from(entry.name.trim() || "Item sem nome").slice(0, 200).join("");
      await ctx.c.query(
        `INSERT INTO collaboration_rooms(
           organization_id,id,kind,title,personal_owner_id,parent_id,circle_id,
           snapshot,page_locked,page_edits,page_edited_at,page_editor,page_history
         )
         SELECT r.organization_id,$4,'page',$5,r.personal_owner_id,r.id,r.circle_id,
           p.snapshot,coalesce(p.page_locked,false),coalesce(p.page_edits,0),
           p.page_edited_at,p.page_editor,coalesce(p.page_history,'[]'::jsonb)
         FROM collaboration_rooms r LEFT JOIN collaboration_record_pages p
           ON p.organization_id=r.organization_id AND p.room_id=r.id AND p.path=$3
         WHERE r.organization_id=$1 AND r.id=$2`, [...args, title],
      );
      await ctx.c.query(
        `INSERT INTO collaboration_record_pages(
           organization_id,room_id,path,snapshot,page_locked,page_edits,page_history
         )
         SELECT organization_id,$4,substring(path from length($3)+2),
           snapshot,page_locked,page_edits,page_history
         FROM collaboration_record_pages
         WHERE organization_id=$1 AND room_id=$2 AND starts_with(path,$3 || '/')`, args,
      );
      await ctx.c.query(
        `WITH original AS MATERIALIZED (
           SELECT * FROM collaboration_record_properties
           WHERE organization_id=$1 AND room_id=$2
             AND (parent_path=$3 OR starts_with(parent_path,$3 || '/'))
         ), moved AS (
           UPDATE collaboration_record_properties p SET asset_id=gen_random_uuid()
           FROM original o
           WHERE (p.organization_id,p.room_id,p.parent_path,p.collection_id,p.record_id)
             = (o.organization_id,o.room_id,o.parent_path,o.collection_id,o.record_id)
           RETURNING o.*
         )
         INSERT INTO collaboration_record_properties(
           organization_id,room_id,parent_path,collection_id,record_id,
           sequence,asset_id,created_at,created_by,edited_at,edited_by
         )
         SELECT organization_id,$4,substring(parent_path from length($3)+2),collection_id,record_id,
           sequence,asset_id,created_at,created_by,edited_at,edited_by FROM moved`, args,
      );
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, snapshot);
        const vector = Y.encodeStateVector(doc);
        const collections = doc.getMap(collectionRoot);
        const collection = collections.get(uniqueKey(collections, collectionId)!) as Y.Map<unknown>;
        const rows = collection.get("rows") as Y.Map<Y.Map<unknown>>;
        rows.get(uniqueKey(rows, rowId)!)!.set("pageId", pageId);
        const update = Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64");
        const linked = mergeSnapshot("page", snapshot, update, ctx.member.id);
        if (parent.path) {
          await ctx.c.query(
            "UPDATE collaboration_record_pages SET snapshot=$4 WHERE organization_id=$1 AND room_id=$2 AND path=$3",
            [ctx.org.id, roomId, parent.path, linked],
          );
        } else {
          await ctx.c.query(
            "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
            [ctx.org.id, roomId, linked],
          );
        }
      } finally {
        doc.destroy();
      }
      return { id: pageId };
    });
    if (parent.path) notify(request);
    else notifyRoot(request);
    notifyCatalog(request);
    return response;
  }

  async function writeStudio(request: FastifyRequest, command: NonNullable<ReturnType<typeof studio>>) {
    const { ref, action } = command;
    if (command.version || !["lock", "copy"].includes(action)) return fail(404, "RESOURCE_NOT_FOUND");
    const guard = scope("write");
    const authorize = async (ctx: Ctx) => {
      const source = await resolveRecordDocument(ctx, ref, room, true, true);
      const { rows: [origin] } = await ctx.c.query<{ personal_owner_id: string | null; circle_id: string | null }>(
        "SELECT personal_owner_id,circle_id FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, ref.roomId],
      );
      if (!origin || (action === "lock" && !origin.personal_owner_id && ctx.member.org_role !== "OWNER"))
        return fail(403, "ACTION_DENIED");
      return { origin, source };
    };
    guard.beforeReplay = async (ctx, prior) => {
      await authorize(ctx);
      if (action === "copy") await room(ctx, prior.id);
    };
    const result = await core.tenant(request, guard, async ctx => {
      const { origin, source } = await authorize(ctx);
      const args = [ctx.org.id, ref.roomId, ref.path];
      if (action === "lock") {
        const { locked } = body(request, ["locked"]);
        if (typeof locked !== "boolean") return fail(400, "INVALID_REQUEST");
        await ctx.c.query(
          `INSERT INTO collaboration_record_pages(organization_id,room_id,path,snapshot,page_locked)
           VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,room_id,path) DO UPDATE SET page_locked=EXCLUDED.page_locked`,
          [...args, source ?? Buffer.from([0, 0]), locked],
        );
        return { locked };
      }
      const { version } = body(request, ["version"]);
      if (version !== undefined && (typeof version !== "string" || !/^[0-9]{1,19}$/.test(version)))
        return fail(400, "INVALID_REQUEST");
      let copy = source;
      if (version !== undefined) {
        if ((await state(ctx, ref))?.page_locked) return fail(403, "ACTION_DENIED");
        const { rows: [match] } = await ctx.c.query<{ source: Buffer }>(
          `SELECT decode(entry->>'source','base64') AS source FROM collaboration_record_pages
           CROSS JOIN LATERAL jsonb_array_elements(page_history) entry
           WHERE organization_id=$1 AND room_id=$2 AND path=$3 AND entry->>'version'=$4`,
          [...args, version],
        );
        if (!match) return fail(404, "RESOURCE_NOT_FOUND");
        copy = match.source;
      }
      const parentIds = ref.ids.slice(0, -2);
      const parent = await resolve(ctx, { roomId: ref.roomId, ids: parentIds, path: parentIds.join("/") });
      const entry = activeRecord(parent, ref.ids.at(-2)!, ref.ids.at(-1)!);
      if (!entry) return fail(404, "RESOURCE_NOT_FOUND");
      const title = Array.from((version ? "Versão " + version + " · " : "Cópia de ") + (entry.name.trim() || "Item sem nome")).slice(0,200).join("");
      const id = newId();
      await ctx.c.query(
        `INSERT INTO collaboration_rooms(organization_id,id,kind,title,personal_owner_id,parent_id,circle_id,snapshot)
         VALUES($1,$2,'page',$3,$4,$5,$6,$7)`,
        [ctx.org.id,id,title,origin.personal_owner_id,ref.roomId,origin.circle_id,copy],
      );
      await ctx.c.query(
        `INSERT INTO collaboration_record_pages(organization_id,room_id,path,snapshot)
         SELECT organization_id,$4,substring(path from length($3)+2),snapshot
           FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND starts_with(path,$3 || '/')`,
        [...args, id],
      );
      return { id };
    });
    if (action === "copy") notifyRoot(request);
    else notify(request);
    return result;
  }

  app.get(route, (request, reply) => {
    const { revision: known, preview } = request.query as { revision?: unknown; preview?: unknown };
    if (preview === "cover"||preview==="content") reply.header("Cache-Control", "private, no-store");
    return core.tenant(request, scope("read"), async (ctx) => {
      const command = studio(request);
      if (command?.action === "fields" && !command.version) {
        reply.header("Cache-Control", "private, no-store");
        const { pageId } = request.query as { pageId?: unknown };
        return recordFields(ctx, command.ref, id(pageId).toLowerCase());
      }
      if (command) return readStudio(ctx, command);
      if (preview !== undefined && ((preview !== "cover"&&preview!=="content") || known !== undefined)) return fail(400, "INVALID_REQUEST");
      if (
        known !== undefined &&
        (typeof known !== "string" || !/^[a-f0-9]{64}$/.test(known))
      )
        return fail(400, "INVALID_REQUEST");
      const ref = target(request);
      const snapshot = await resolve(ctx, ref);
      if (preview === "cover") return pageCover(snapshot);
      if(preview==="content")return {excerpt:summarizePage(snapshot).text?.slice(0,280)};
      const revision = createHash("sha256")
        .update(snapshot ?? "")
        .digest("hex");
      return {
        revision,
        updates:
          snapshot && known !== revision ? [snapshot.toString("base64")] : [],
        ...((await state(ctx, ref))?.page_locked ? { locked: true } : {}),
      };
    });
  });
  app.post(
    route,
    { bodyLimit: maxEncodedUpdateLength + 160 },
    async (request) => {
      const command = studio(request);
      if (command?.action === "fields" && !command.version)
        return writeRecordField(request, command.ref);
      if(command?.action==="reverse-link"&&!command.version)return writeReverse(request,command.ref);
      if (command?.action === "property" && !command.version) return writeProperty(request, command.ref);
      if (command?.action === "status-choice" && !command.version)
        return writeStatusChoice(request, command.ref);
      if (command?.action === "materialize" && !command.version)
        return materialize(request, command.ref);
      if (command) return writeStudio(request, command);
      const ref = target(request);
      const guard = scope("write");
      guard.beforeReplay = async (ctx) => {
        await resolve(ctx, ref);
      };
      const response = await core.tenant(request, guard, async (ctx) => {
        const { update } = body(request, ["update"]);
        const current = await resolve(ctx, ref, true);
        const snapshot = mergeSnapshot("page", current, update, ctx.member.id);
        await ctx.c.query(
          `INSERT INTO collaboration_record_pages (organization_id,room_id,path,snapshot)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (organization_id,room_id,path) DO UPDATE SET snapshot=EXCLUDED.snapshot`,
          [ctx.org.id, ref.roomId, ref.path, snapshot],
        );
        await trackRecordProperties(ctx, ref, current, snapshot);
        if (!snapshot.equals(current ?? Buffer.from([0, 0]))) {
          await touchRecordBody(ctx, ref.roomId, ref.ids);
        }
        const [databaseId, recordId] = ref.ids.slice(-2);
        await emitAutomation(ctx, ref.roomId, {
          before: current, after: snapshot, record: { databaseId, recordId, nested: ref.ids.length > 2 },
        });
        return { ok: true };
      });
      notify(request);
      return response;
    },
  );
}
