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
  uuid,
} from "../../../packages/content/collection-data.js";
import { maxSnapshotBytes } from "../../../packages/contracts/collaboration.js";
import { body, fail, id } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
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
function uniqueKey(map: Y.Map<unknown>, id: string) {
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
      )
        return {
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
    return false;
  } catch {
    return false;
  } finally {
    if (!(snapshot instanceof Y.Doc)) doc.destroy();
  }
}

export function registerRecordPages(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write") => TenantOptions,
  room: (ctx: Ctx, roomId: string) => Promise<{ kind: string }>,
  notify: (request: FastifyRequest) => void,
  notifyRoot: (request: FastifyRequest) => void,
  emitAutomation: EmitAutomation,
) {
  const route = base + "/rooms/:roomId/records/*";
  registerLibraryLayout(app, core, base, scope);
  async function resolve(
    ctx: Ctx,
    ref: ReturnType<typeof target>,
    lock = false,
  ) {
    const { roomId, ids, path } = ref;
    if ((await room(ctx, roomId)).kind !== "page")
      return fail(422, "DOMAIN_INVARIANT");
    // Serialize first writers even before there is a record row to lock.
    // All body writes lock the root first, as do edits to the root collection.
    const root = await ctx.c.query<{ snapshot: Buffer | null; page_locked:boolean }>(
      "SELECT snapshot,page_locked FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT archived" +
        (lock ? " FOR UPDATE" : ""),
      [ctx.org.id, roomId],
    );
    if(lock && root.rows[0]?.page_locked) return fail(403,"ACTION_DENIED");
    let parent = root.rows[0]?.snapshot ?? null;
    if (!path) return parent;
    const ancestors = [];
    for (let i = 2; i <= ids.length; i += 2)
      ancestors.push(ids.slice(0, i).join("/"));
    const result = await ctx.c.query<{ path: string; snapshot: Buffer }>(
      "SELECT path,snapshot FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 AND path=ANY($3::text[])",
      [ctx.org.id, roomId, ancestors],
    );
    const documents = new Map(
      result.rows.map((row) => [row.path, row.snapshot]),
    );
    for (const [i, key] of ancestors.entries()) {
      if (!activeRecord(parent, ids[2 * i], ids[2 * i + 1]))
        return fail(404, "RESOURCE_NOT_FOUND");
      parent = documents.get(key) ?? null;
    }
    return documents.get(path) ?? null;
  }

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

  app.get(route, (request) =>
    core.tenant(request, scope("read"), async (ctx) => {
      const { revision: known } = request.query as { revision?: unknown };
      if (
        known !== undefined &&
        (typeof known !== "string" || !/^[a-f0-9]{64}$/.test(known))
      )
        return fail(400, "INVALID_REQUEST");
      const snapshot = await resolve(ctx, target(request));
      const revision = createHash("sha256")
        .update(snapshot ?? "")
        .digest("hex");
      return {
        revision,
        updates:
          snapshot && known !== revision ? [snapshot.toString("base64")] : [],
      };
    }),
  );
  app.post(
    route,
    { bodyLimit: maxEncodedUpdateLength + 160 },
    async (request) => {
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
