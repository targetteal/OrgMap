import { PassThrough } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { id, fail, body } from "../../src/core.js";

// Document content always travels via an authorized read. Ephemeral coordinates never enter a snapshot.
// In multi-process installs the client's conditional pull also covers commits on other instances.
export function registerLive(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read") => TenantOptions,
  checkRoom: (ctx: Ctx, roomId: string) => Promise<{ kind: string }>,
) {
  type Point = { member: string; x: number; y: number };
  type View =
    | (Point & { width: number; height: number })
    | { member: string; stopped: true };
  type Signal = "presence" | "update" | "full";
  type Listener = {
    viewport: (view: View) => void;
    cursor: (point: Point) => void;
    notify: (signal: Signal) => void;
    records: () => void;
    drawing: () => void;
    catalog: (recheckPages?: boolean) => void;
    end: () => void;
    member: string;
  };
  // Subscriptions are separate from page presence. A wake-up never carries payload or identity.
  const previews = new Map<string, Set<() => void>>();
  const channels = new Map<string, Set<Listener>>();
  const departures = new Map<string, ReturnType<typeof setTimeout>>();
  let closing = false;
  const key = (req: FastifyRequest) => {
    const p = req.params as { organizationId: string; roomId: string };
    return (p.organizationId + "/" + p.roomId).toLowerCase();
  };
  function wake(req: FastifyRequest, full = false, destination?: string) {
    const channel = destination
      ? (req.params as { organizationId: string }).organizationId.toLowerCase() +
        "/" +
        destination.toLowerCase()
      : key(req);
    for (const target of channels.get(channel) ?? []) target.notify(full ? "full" : "update");
    for (const check of previews.get(channel.toLowerCase()) ?? []) check();
  }
  app.addHook("preClose", async () => {
    closing = true;
    for (const timer of departures.values()) clearTimeout(timer);
    departures.clear();
    for (const group of channels.values())
      for (const listener of group) listener.end();
  });
  app.post(base + "/rooms/:roomId/cursor", { bodyLimit: 128 }, async (req) => {
    const roomId = id((req.params as { roomId: string }).roomId);
    const { x, y } = body(req, ["x", "y"]);
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      x > 2410 ||
      y < 0 ||
      y > 1800
    )
      return fail(400, "INVALID_REQUEST");
    // No persisted write. The normal tenant guard verifies identity, membership and CSRF.
    const { data } = await core.tenant(req, scope("read"), async (ctx) => {
      const room = await checkRoom(ctx, roomId);
      if (room.kind !== "board") return fail(422, "DOMAIN_INVARIANT");
      return { member: String(ctx.member.id) };
    });
    const peers = channels.get(key(req));
    if (peers && [...peers].some((p) => p.member === data.member)) {
      for (const peer of peers)
        if (peer.member !== data.member)
          peer.cursor({ member: data.member, x, y });
    }
    return { data: { accepted: true } };
  });
  app.post(
    base + "/rooms/:roomId/viewport",
    { bodyLimit: 128 },
    async (req) => {
      const roomId = id((req.params as { roomId: string }).roomId);
      const input = body(req, ["x", "y", "width", "height", "stopped"]);
      const { x, y, width, height, stopped } = input;
      if (
        "stopped" in input
          ? stopped !== true || Object.keys(input).length !== 1
          : ![x, y, width, height].every(Number.isInteger) ||
            x < 0 ||
            x > 2410 ||
            y < 0 ||
            y > 1800 ||
            width < 1 ||
            width > 2410 ||
            height < 1 ||
            height > 1800
      )
        return fail(400, "INVALID_REQUEST");
      const { data } = await core.tenant(req, scope("read"), async (ctx) => {
        const room = await checkRoom(ctx, roomId);
        if (room.kind !== "board") return fail(422, "DOMAIN_INVARIANT");
        return { member: String(ctx.member.id) };
      });
      const peers = channels.get(key(req));
      const member = data.member;
      if (!peers || ![...peers].some((peer) => peer.member === member))
        return { data: { accepted: false } };
      const view: View =
        stopped === true
          ? { member, stopped: true }
          : { member, x, y, width, height };
      for (const peer of peers) if (peer.member !== member) peer.viewport(view);
      return { data: { accepted: true } };
    },
  );
  app.get(base + "/rooms/:roomId/live", async (req, reply) => {
    const roomId = id((req.params as { roomId: string }).roomId);
    const { watch } = req.query as { watch?: unknown };
    if (
      watch !== undefined &&
      (typeof watch !== "string" || watch.length > 96 * 37)
    )
      return fail(400, "INVALID_REQUEST");
    const pages = [
      ...new Set(
        typeof watch === "string"
          ? watch.split(",").map((v) => id(v).toLowerCase())
          : [],
      ),
    ];
    if (pages.length > 96) return fail(400, "INVALID_REQUEST");
    const authorize = async (
      check = false,
    ): Promise<{
      member: string;
      versions: { id: string; version: string }[];
    }> =>
      (
        await core.tenant(req, scope("read"), async (ctx) => {
          const room = await checkRoom(ctx, roomId);
          if (pages.length && room.kind !== "board")
            return fail(400, "INVALID_REQUEST");
          // xmin is only an in-memory invalidation hint. It never crosses the API or authorizes reads.
          const versions =
            check && pages.length
              ? (
                  await ctx.c.query<{ id: string; version: string }>(
                    `SELECT r.id,r.xmin::text AS version FROM collaboration_rooms r
              JOIN collaboration_settings s ON r.organization_id=s.organization_id
              WHERE r.organization_id=$1 AND r.id=ANY($2::uuid[]) AND r.kind='page'
                AND NOT r.archived AND 'pages'=ANY(s.enabled)`,
                    [ctx.org.id, pages],
                  )
                ).rows
              : [];
          return { member: String(ctx.member.id), versions };
        })
      ).data;
    const { member } = await authorize();
    const name = key(req),
      peers = channels.get(name) ?? new Set<Listener>();
    if ([...peers].filter((p) => p.member === member).length >= 8)
      return fail(429, "RATE_LIMITED");
    const stream = new PassThrough();
    let ended = false,
      busy = false,
      dirty = false,
      sendCatalog = false;
    let delivery: Signal | undefined;
    let timer: ReturnType<typeof setInterval>;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    let pendingCheck: ReturnType<typeof setTimeout> | undefined;
    let versions: Map<string, string> | undefined;
    const pageKeys = pages.map(
      (page) => name.slice(0, name.lastIndexOf("/") + 1).toLowerCase() + page,
    );
    function notifyPreview() {
      pendingCheck ??= setTimeout(() => {
        pendingCheck = undefined;
        if (!ended) {
          checkPages = true;
          dirty = true;
          void drain();
        }
      }, 100);
    }
    let sendRecords = false;
    let sendDrawing = false;
    let checkPages = pages.length > 0;
    const points = new Map<string, Point>();
    const views = new Map<string, View>();
    async function flushPoints() {
      try {
        if (ended || (!points.size && !views.size)) return;
        if ((await authorize()).member !== member) {
          end();
          return;
        }
        if (ended) return;
        const connected = new Set([...peers].map((peer) => peer.member));
        for (const [type, queue] of [
          ["cursors", points],
          ["views", views],
        ] as const) {
          const visible = [...queue.values()].filter((item) =>
            connected.has(item.member),
          );
          queue.clear();
          if (
            visible.length &&
            !stream.write(
              "event: " + type + "\ndata: " + JSON.stringify(visible) + "\n\n",
            )
          ) {
            end();
            return;
          }
        }
      } catch {
        end();
      } finally {
        scheduled = undefined;
      }
    }
    function end() {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      clearTimeout(scheduled);
      clearTimeout(pendingCheck);
      for (const key of pageKeys) {
        const group = previews.get(key);
        group?.delete(notifyPreview);
        if (!group?.size) previews.delete(key);
      }
      points.clear();
      views.clear();
      peers.delete(listener);
      if (!peers.size) {
        channels.delete(name);
        clearTimeout(departures.get(name));
        departures.delete(name);
      } else if (
        !closing &&
        !departures.has(name) &&
        ![...peers].some((p) => p.member === member)
      ) {
        // Multiple tabs can close together. Batch the presence update and
        // never call into peers recursively from their disconnect handlers.
        const timer = setTimeout(() => {
          departures.delete(name);
          for (const peer of peers) peer.notify("presence");
        }, 80);
        timer.unref();
        departures.set(name, timer);
      }
      if (!stream.destroyed) stream.end();
    }
    async function drain() {
      if (busy || ended) return;
      busy = true;
      try {
        while (dirty && !ended) {
          dirty = false;
          const drawing = sendDrawing;
          sendDrawing = false;
          const records = sendRecords;
          sendRecords = false;
          const catalog = sendCatalog;
          sendCatalog = false;
          const signal = delivery;
          delivery = undefined;
          const checking = checkPages;
          checkPages = false;
          const authorized = await authorize(checking);
          if (authorized.member !== member) {
            end();
            return;
          }
          if (ended) return;
          if (drawing && !stream.write("event: drawing\ndata: {}\n\n")) {
            end();
            return;
          }
          if (records && !stream.write("event: records\ndata: {}\n\n")) {
            end();
            return;
          }
          if (catalog && !stream.write("event: catalog\ndata: {}\n\n")) {
            end();
            return;
          }
          if (checking) {
            const next = new Map(
              authorized.versions.map((r) => [r.id, r.version]),
            );
            const changed = pages.filter(
              (page) => !versions || versions.get(page) !== next.get(page),
            );
            versions = next;
            if (
              changed.length &&
              !stream.write(
                "event: previews\ndata: " + JSON.stringify(changed) + "\n\n",
              )
            ) {
              end();
              return;
            }
          }
          if (!signal) continue;
          const members = [...new Set([...peers].map((p) => p.member))];
          if (
            !stream.write(
              "data: " +
                JSON.stringify({
                  full: signal === "full", online: members.length, members,
                  ...(signal === "presence" ? { presenceOnly: true } : {}),
                }) +
                "\n\n",
            )
          ) {
            end();
            return;
          }
        }
      } catch {
        end();
      } finally {
        busy = false;
      }
    }
    const listener: Listener = {
      member,
      end,
      viewport(view) {
        if (ended) return;
        views.set(view.member, view);
        scheduled ??= setTimeout(flushPoints, 180);
      },
      cursor(point) {
        if (ended) return;
        points.set(point.member, point);
        scheduled ??= setTimeout(flushPoints, 180);
      },
      drawing() {
        sendDrawing = true;
        dirty = true;
        void drain();
      },
      records() {
        sendRecords = true;
        dirty = true;
        void drain();
      },
      catalog(recheckPages) {
        if (recheckPages && pages.length) checkPages = true;
        sendCatalog = true;
        dirty = true;
        void drain();
      },
      notify(signal) {
        // Keep the strongest pending signal while authorization is in flight.
        if (!delivery || signal === "full" || (signal === "update" && delivery === "presence"))
          delivery = signal;
        dirty = true;
        void drain();
      },
    };
    for (const key of pageKeys) {
      const group = previews.get(key) ?? new Set<() => void>();
      group.add(notifyPreview);
      previews.set(key, group);
    }
    peers.add(listener);
    channels.set(name, peers);
    reply.raw.once("close", end);
    stream.once("close", end);
    timer = setInterval(() => {
      checkPages = pages.length > 0;
      listener.notify("update");
    }, 15000);
    timer.unref();
    stream.write("retry: 3000\n\n");
    for (const peer of peers) peer.notify(peer === listener ? "full" : "presence");
    return reply
      .header("Content-Type", "text/event-stream; charset=utf-8")
      .header("Cache-Control", "no-cache, no-store, no-transform")
      .header("X-Accel-Buffering", "no")
      .send(stream);
  });
  // A title change does not require reloading document snapshots or chat history.
  // A drawing hint carries no version or bytes. It only wakes readers of this room.
  wake.drawing = (req: FastifyRequest) => {
    for (const target of channels.get(key(req)) ?? []) target.drawing();
  };
  wake.records = (req: FastifyRequest) => {
    for (const target of channels.get(key(req)) ?? []) target.records();
  };
  wake.catalog = (req: FastifyRequest) => {
    for (const target of channels.get(key(req)) ?? []) target.catalog();
  };
  // A plugin change affects every room in this organization. Reauthorize
  // each stream before notifying it, including pages previewed on a board.
  wake.plugins = (req: FastifyRequest) => {
    const org = (req.params as { organizationId: string }).organizationId.toLowerCase();
    for (const [room, targets] of channels) {
      if (!room.toLowerCase().startsWith(org + "/")) continue;
      for (const target of targets) target.catalog(true);
    }
  };
  return wake;
}
