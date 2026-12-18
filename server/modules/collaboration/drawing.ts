import * as Y from "yjs";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { body, fail, id, Failure } from "../../src/core.js";
import { drawingWorkshop } from "./drawing-workshop.js";
import { roomNotice } from "./room-notifications.js";

const limit = 16 * 1024 * 1024;
const encoded = 4 * Math.ceil(limit / 3);
const revision = (value: unknown) => {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,18})$/.test(value))
    return fail(400, "INVALID_REQUEST");
  return value;
};
// Only shared drawing content. Permissions, sessions, ballots, private layers,
// server integrations and presentation state cannot be set by drawing updates.
const collections = new Set([
  "elements",
  "settings",
  "tags",
  "tableCells",
  "chartCells",
  "diagramSources",
  "shapeLibraries",
  "stickyLabels",
  "walkthroughs",
]);
function invalid(): never {
  return fail(422, "DOMAIN_INVARIANT");
}
function validate(doc: Y.Doc) {
  if (doc.store.pendingStructs || doc.store.pendingDs || doc.getSubdocs().size)
    invalid();
  let budget = 500000;
  function plain(v: unknown, depth = 0) {
    if (--budget < 0 || depth > 40) invalid();
    if (
      v === null ||
      v === undefined ||
      typeof v === "boolean" ||
      typeof v === "string"
    )
      return;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) invalid();
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) plain(x, depth + 1);
      return;
    }
    if (typeof v !== "object" || Object.getPrototypeOf(v) !== Object.prototype)
      invalid();
    for (const [k, x] of Object.entries(v)) {
      if (k === "__proto__" || k === "prototype" || k === "constructor")
        invalid();
      plain(x, depth + 1);
    }
  }
  for (const name of doc.share.keys()) {
    if (!collections.has(name)) invalid();
    const map = doc.getMap<Record<string, unknown>>(name);
    if (map._start || map.size > (name === "elements" ? 10000 : 50000))
      invalid();
    for (const [key, v] of map) {
      if (!key || key.length > 512) invalid();
      plain(v);
      if (name === "elements") {
        if (
          !v ||
          v.id !== key ||
          typeof v.type !== "string" ||
          !v.type ||
          v.type.length > 128 ||
          ![v.x, v.y, v.w, v.h].every(Number.isFinite)
        )
          invalid();
        if (v.type === "frame" && v.hidden) invalid();
      }
    }
  }
}
export function mergeDrawing(current: Buffer | null, raw: unknown) {
  if (typeof raw !== "string" || raw.length > encoded) invalid();
  const bytes = Buffer.from(raw, "base64");
  if (
    bytes.length < 2 ||
    bytes.length > limit ||
    bytes.toString("base64") !== raw
  )
    invalid();
  const doc = new Y.Doc({ gc: true });
  try {
    if (current) Y.applyUpdate(doc, current);
    Y.applyUpdate(doc, bytes);
    validate(doc);
    const result = Y.encodeStateAsUpdate(doc);
    if (result.length > limit) invalid();
    return Buffer.from(result);
  } catch (e) {
    if (e instanceof Failure) throw e;
    return invalid();
  } finally {
    doc.destroy();
  }
}
// Replacing the snapshot would let connected peers resurrect deleted objects.
// Write the historical values as a new transaction atop the latest Yjs clocks.
function restoreDrawing(current: Buffer, previous: Buffer) {
  const live = new Y.Doc();
  const source = new Y.Doc();
  try {
    Y.applyUpdate(live, current);
    Y.applyUpdate(source, previous);
    validate(source);
    live.transact(() => {
      for (const name of collections) {
        const map = live.getMap(name);
        map.clear();
        for (const [key, value] of source.getMap(name)) map.set(key, value);
      }
    });
    validate(live);
    const bytes = Y.encodeStateAsUpdate(live);
    if (bytes.length > limit) invalid();
    return Buffer.from(bytes);
  } finally {
    live.destroy();
    source.destroy();
  }
}

export function registerDrawing(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write") => TenantOptions,
  room: (ctx: Ctx, id: string) => Promise<{ kind: string; personal: boolean }>,
  wakeDrawing: (request: FastifyRequest) => void,
) {
  const path = base + "/rooms/:roomId/drawing";
  const key = (req: FastifyRequest) =>
    id((req.params as { roomId: string }).roomId).toLowerCase();
  async function check(ctx: Ctx, roomId: string) {
    const target = await room(ctx, roomId);
    if (target.kind !== "board") return invalid();
    return target;
  }
  async function persist(
    ctx: Ctx,
    roomId: string,
    personal: boolean,
    snapshot: Buffer,
  ) {
    const updated = await ctx.c.query<{ revision: string }>(
      "UPDATE collaboration_rooms SET drawing_snapshot=$3,drawing_revision=drawing_revision+1 WHERE organization_id=$1 AND id=$2 RETURNING drawing_revision::text AS revision",
      [ctx.org.id, roomId, snapshot],
    );
    if (!personal)
      await core.publishNotification(
        ctx,
        roomNotice(roomId, "board", ctx.member.id),
      );
    return { revision: updated.rows[0].revision };
  }
  const history = path + "/history";
  const historicalVersion = (req: FastifyRequest) =>
    revision((req.params as { version: string }).version);
  const canRestore = (ctx: Ctx, personal: boolean) =>
    personal || ctx.member.org_role === "OWNER";

  async function readVersion(
    ctx: Ctx,
    roomId: string,
    version: string,
    lock: boolean,
  ) {
    const { rows } = await ctx.c.query<{
      revision: string;
      previous: Buffer;
      current: Buffer | null;
    }>(
      `SELECT r.drawing_revision::text AS revision,
              r.drawing_versions[v.idx::integer] AS previous,
              ${lock ? "r.drawing_snapshot" : "NULL"} AS current
         FROM collaboration_rooms r
         CROSS JOIN LATERAL jsonb_array_elements(r.drawing_history)
           WITH ORDINALITY v(item,idx)
        WHERE r.organization_id=$1 AND r.id=$2 AND r.kind='board' AND NOT r.archived
          AND v.item->>'revision'=$3 ${lock ? "FOR UPDATE OF r" : ""}`,
      [ctx.org.id, roomId, version],
    );
    if (!rows[0]?.previous) return fail(404, "RESOURCE_NOT_FOUND");
    return rows[0];
  }

  app.get(history, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const roomId = key(req);
    return core.tenant(req, scope("read"), async (ctx) => {
      const target = await check(ctx, roomId);
      const { rows } = await ctx.c.query(
        "SELECT drawing_revision::text AS revision, drawing_history AS items FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='board' AND NOT archived",
        [ctx.org.id, roomId],
      );
      if (!rows[0]) return fail(404, "RESOURCE_NOT_FOUND");
      return { ...rows[0], canRestore: canRestore(ctx, target.personal) };
    });
  });
  app.get(history + "/:version", async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const roomId = key(req),
      version = historicalVersion(req);
    return core.tenant(req, scope("read"), async (ctx) => {
      await check(ctx, roomId);
      const row = await readVersion(ctx, roomId, version, false);
      return { revision: version, snapshot: row.previous.toString("base64") };
    });
  });
  app.post(history + "/:version/restore", async (req, reply) => {
    const roomId = key(req),
      version = historicalVersion(req),
      guard = scope("write");
    const authorize = async (ctx: Ctx) => {
      const target = await check(ctx, roomId);
      if (!canRestore(ctx, target.personal)) return fail(403, "ACTION_DENIED");
      return target;
    };
    guard.beforeReplay = async (ctx) => {
      await authorize(ctx);
    };
    let changed = false;
    const result = await core.tenant(req, guard, async (ctx) => {
      const target = await authorize(ctx);
      const expected = revision(body(req, ["revision"]).revision);
      const row = await readVersion(ctx, roomId, version, true);
      if (row.revision !== expected) return fail(409, "VERSION_CONFLICT");
      if (!row.current) return fail(404, "RESOURCE_NOT_FOUND");
      const snapshot = restoreDrawing(row.current, row.previous);
      if (snapshot.equals(row.current)) return { revision: expected };
      changed = true;
      return persist(ctx, roomId, target.personal, snapshot);
    });
    if (changed) wakeDrawing(req);
    return reply.code(201).send(result);
  });
  app.get(path, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const roomId = key(req),
      { since } = req.query as { since?: string };
    if (since !== undefined) revision(since);
    return core.tenant(req, scope("read"), async (ctx) => {
      await check(ctx, roomId);
      const { rows } = await ctx.c.query<{
        revision: string;
        snapshot: Buffer | null;
      }>(
        `SELECT drawing_revision::text AS revision, CASE WHEN drawing_revision::text IS DISTINCT FROM $3 THEN drawing_snapshot END AS snapshot
 FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='board' AND NOT archived`,
        [ctx.org.id, roomId, since ?? null],
      );
      const row = rows[0];
      if (!row) return fail(404, "RESOURCE_NOT_FOUND");
      return row.revision === since
        ? { revision: row.revision, unchanged: true }
        : {
            revision: row.revision,
            snapshot: row.snapshot?.toString("base64") ?? null,
          };
    });
  });
  app.get(path + "/frames", async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const roomId = key(req);
    return core.tenant(req, scope("read"), async (ctx) => {
      await check(ctx, roomId);
      const { rows: [row] } = await ctx.c.query<{ drawing: Buffer | null }>(
        "SELECT drawing_snapshot AS drawing FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, roomId],
      );
      return { frames: drawingWorkshop(row?.drawing ?? null, roomId).frames };
    });
  });
  app.post(path, { bodyLimit: encoded + 256 }, async (req, reply) => {
    const roomId = key(req),
      guard = scope("write");
    guard.beforeReplay = async (ctx) => {
      await check(ctx, roomId);
    };
    let changed = false;
    const response = await core.tenant(req, guard, async (ctx) => {
      const target = await check(ctx, roomId);
      const input = body(req, ["revision", "update", "sourceRevision"]);
      const expected = revision(input.revision);
      const source = input.sourceRevision;
      if (source !== undefined &&
          (expected !== "0" || typeof source !== "string" || !/^[a-f0-9]{64}$/.test(source)))
        return fail(400, "INVALID_REQUEST");
      const { rows } = await ctx.c.query<{
        revision: string;
        snapshot: Buffer | null;
        source: Buffer | null;
      }>(
        "SELECT drawing_revision::text AS revision,drawing_snapshot AS snapshot,snapshot AS source FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='board' AND NOT archived FOR UPDATE",
        [ctx.org.id, roomId],
      );
      const row = rows[0];
      if (!row) return fail(404, "RESOURCE_NOT_FOUND");
      if (row.revision !== expected) return fail(409, "VERSION_CONFLICT");
      // Legacy room updates lock this same row. A client cannot create the
      // first drawing from a snapshot that changed after its last read.
      if (expected === "0" && row.source && source === undefined)
        return fail(428, "PRECONDITION_REQUIRED");
      if (source !== undefined && createHash("sha256").update(row.source ?? "").digest("hex") !== source)
        return fail(409, "VERSION_CONFLICT");
      const snapshot = mergeDrawing(row.snapshot, input.update);
      if (row.snapshot?.equals(snapshot)) return { revision: expected };
      changed = true;
      return persist(ctx, roomId, target.personal, snapshot);
    });
    if (changed) wakeDrawing(req);
    return reply.code(201).send(response);
  });
}
