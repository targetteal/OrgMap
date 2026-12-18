import type { FastifyInstance, FastifyRequest } from "fastify";
import * as Y from "yjs";
import { body, fail, id, text, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import type {
  RoundItem,
  RoundInbox,
} from "../../../packages/contracts/workshop-rounds.js";
import { drawingWorkshop } from "./drawing-workshop.js";
import { voteRows } from "../../../packages/content/board-votes.js";

type Row = {
  id: string;
  started_by: string;
  title: string;
  area_id: string | null;
  quota: number;
  items: RoundItem[];
  totals: Record<string, number>;
  created_at: Date;
  ends_at: Date | null;
  closed_at: Date | null;
};
const controls = (ctx: Ctx, row: Pick<Row, "started_by">) =>
  row.started_by === ctx.member.id || ctx.member.org_role === "OWNER";
function integer(value: unknown, min: number, max: number) {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    return fail(400, "INVALID_REQUEST");
  return value;
}
// Only freeze board content. Page names are resolved with each reader's current permissions.
function candidates(bytes: Buffer | null, drawing: Buffer | null, room: string) {
  const doc = new Y.Doc();
  try {
    if (bytes) Y.applyUpdate(doc, bytes);
    const native = drawingWorkshop(drawing, room);
    const names = new Map(doc.getMap<string>("frames"));
    for (const frame of native.frames) names.set(frame.id, frame.name);
    const notes = new Map(native.notes.map(note => [note.drawingElementId, note]));
    const rows = [...doc.getMap<Y.Map<unknown>>("cards")].map(([id, card]) => {
      const onDrawing = notes.get(id);
      notes.delete(id);
      const pageId = card.get("pageId");
      const legacyArea = card.get("frameId");
      const item: RoundItem = typeof pageId === "string"
        ? { id, body: "", pageId }
        : { id, body: onDrawing?.body ?? String(card.get("body") ?? "").slice(0, 300) };
      return { id, item, x: Number(card.get("x")), y: Number(card.get("y")),
        area: onDrawing?.area || (typeof legacyArea === "string" ? legacyArea : "") };
    });
    for (const note of notes.values()) {
      rows.push({ ...note, item: {
        id: note.id, body: note.body, drawingElementId: note.drawingElementId,
      } });
    }
    const ids = new Set(rows.map(row => row.id.toLowerCase()));
    if (ids.size !== rows.length) return fail(409, "VERSION_CONFLICT");
    const counts = new Map<string, number>();
    for (const row of rows) if (row.area) counts.set(row.area, (counts.get(row.area) ?? 0) + 1);
    return { rows, names, summary: {
      total: rows.length,
      areas: [...counts].flatMap(([id, count]) => {
        const label = names.get(id);
        return label ? [{ id, label, count }] : [];
      }),
    } };
  } finally {
    doc.destroy();
  }
}
async function inbox(ctx: Ctx, roomId: string): Promise<RoundInbox> {
  const { rows } = await ctx.c.query<Row & { mine: string[]; now: Date }>(
    `
 SELECT w.*,statement_timestamp() AS now, ARRAY(
 SELECT card_id FROM collaboration_workshop_choices c WHERE c.organization_id=w.organization_id
 AND c.room_id=w.room_id AND c.round_id=w.id AND c.member_id=$3 ORDER BY card_id) AS mine
 FROM collaboration_workshop_rounds w WHERE w.organization_id=$1 AND w.room_id=$2
 ORDER BY created_at DESC,id DESC LIMIT 20`,
    [ctx.org.id, roomId, ctx.member.id],
  );
  return {
    serverTime: (rows[0]?.now ?? new Date()).toISOString(),
    rounds: rows.map((r) => {
      const closedAt =
        r.closed_at ?? (r.ends_at && r.ends_at <= r.now ? r.ends_at : null);
      const closed = !!closedAt;
      return {
        id: r.id,
        title: r.title,
        area: r.area_id ?? "",
        limit: r.quota,
        createdAt: r.created_at.toISOString(),
        endsAt: r.ends_at?.toISOString() ?? null,
        closedAt: closedAt?.toISOString() ?? null,
        closed,
        canClose: !closed && controls(ctx, r),
        mine: r.items
          .filter((i) => r.mine.includes(i.id.toLowerCase()))
          .map((i) => i.id),
        items: closed
          ? r.items.map((i) => ({ ...i, count: r.totals[i.id] ?? 0 }))
          : r.items,
      };
    }),
  };
}
export function registerWorkshopRounds(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write") => TenantOptions,
  room: (ctx: Ctx, roomId: string) => Promise<{ kind: string }>,
) {
  const path = base + "/rooms/:roomId/rounds";
  async function access(ctx: Ctx, req: FastifyRequest) {
    const board = id((req.params as { roomId: string }).roomId);
    if ((await room(ctx, board)).kind !== "board")
      return fail(422, "DOMAIN_INVARIANT");
    return board;
  }
  const write = (req: FastifyRequest) => ({
    ...scope("write"),
    beforeReplay: async (ctx: Ctx) => {
      await access(ctx, req);
    },
  });
  app.get(path, (req) =>
    core.tenant(req, scope("read"), async (ctx) => {
      const id = await access(ctx, req);
      const result = await inbox(ctx, id);
      const { rows: [row] } = await ctx.c.query<{ snapshot: Buffer | null; drawing: Buffer | null }>(
        "SELECT snapshot,drawing_snapshot AS drawing FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, id],
      );
      return { ...result, ...(row?.drawing ? { candidates: candidates(row.snapshot, row.drawing, id).summary } : {}) };
    }),
  );
  // Poll only the latest round and this viewer's choices. Never transmit the
  // history or other participants' activity on unchanged workshop ticks.
  app.get(path + "/pulse", (req) =>
    core.tenant(req, scope("read"), async (ctx) => {
      const board = await access(ctx, req);
      const {
        rows: [latest],
      } = await ctx.c.query<{
        id: string;
        closed: boolean;
        mine: string[];
        started_by: string;
      }>(
        `
      SELECT w.id,w.started_by,
        (w.closed_at IS NOT NULL OR coalesce(w.ends_at<=statement_timestamp(),false)) AS closed,
        ARRAY(SELECT card_id FROM collaboration_workshop_choices c
          WHERE c.organization_id=w.organization_id AND c.room_id=w.room_id AND c.round_id=w.id
            AND c.member_id=$3 ORDER BY card_id) AS mine
      FROM collaboration_workshop_rounds w WHERE w.organization_id=$1 AND w.room_id=$2
      ORDER BY created_at DESC,id DESC LIMIT 1`,
        [ctx.org.id, board, ctx.member.id],
      );
      return {
        latest: latest
          ? {
              id: latest.id,
              closed: latest.closed,
              mine: latest.mine,
              canClose: !latest.closed && controls(ctx, latest),
            }
          : null,
      };
    }),
  );
  app.post(path, async (req, reply) => {
    const result = await core.tenant(req, write(req), async (ctx) => {
      const board = await access(ctx, req),
        args = [ctx.org.id, board];
      const input = body(req, ["title", "area", "limit", "minutes"]);
      const title = text(input.title, 100),
        area = input.area === "" ? "" : id(input.area),
        limit = integer(input.limit, 1, 12),
        minutes = integer(input.minutes, 0, 120);
      if (title.includes("\0")) return fail(400, "INVALID_REQUEST");
      const { rows } = await ctx.c.query<{ snapshot: Buffer | null; drawing: Buffer | null }>(
        "SELECT snapshot,drawing_snapshot AS drawing FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT archived FOR UPDATE",
        args,
      );
      if (!rows.length) return fail(404, "RESOURCE_NOT_FOUND");
      const eligible = candidates(rows[0].snapshot, rows[0].drawing, board);
      if (area && !eligible.names.has(area)) return fail(409, "VERSION_CONFLICT");
      const items = voteRows(eligible.rows.filter(row => !area || row.area === area), new Map(), false)
        .map(({ card }) => card.item);
      if (items.length < limit) return fail(422, "DOMAIN_INVARIANT");
      await ctx.c.query(
        "UPDATE collaboration_workshop_rounds SET closed_at=ends_at WHERE organization_id=$1 AND room_id=$2 AND closed_at IS NULL AND ends_at<=clock_timestamp()",
        args,
      );
      const round = uuid();
      const inserted = await ctx.c.query(
        `INSERT INTO collaboration_workshop_rounds(organization_id,room_id,id,started_by,title,area_id,quota,items,ends_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $9::int>0 THEN clock_timestamp()+$9::int*interval '1 minute' END)
 ON CONFLICT DO NOTHING`,
        [
          ...args,
          round,
          ctx.member.id,
          title,
          area || null,
          limit,
          JSON.stringify(items),
          minutes,
        ],
      );
      if (!inserted.rowCount) return fail(409, "VERSION_CONFLICT");
      return { id: round };
    });
    return reply.code(201).send(result);
  });
  for (const action of ["vote", "close"])
    app.post(path + "/:roundId/" + action, (req) =>
      core.tenant(req, write(req), async (ctx) => {
        const board = await access(ctx, req),
          round = id((req.params as { roundId: string }).roundId);
        const args = [ctx.org.id, board, round];
        const active =
          "organization_id=$1 AND room_id=$2 AND id=$3 AND closed_at IS NULL AND (ends_at IS NULL OR ends_at>clock_timestamp())";
        const {
          rows: [r],
        } = await ctx.c.query<Row>(
          "SELECT * FROM collaboration_workshop_rounds WHERE " +
            active +
            " FOR UPDATE",
          args,
        );
        if (!r) return fail(409, "VERSION_CONFLICT");
        if (action === "close") {
          body(req, []);
          if (!controls(ctx, r)) return fail(403, "ACTION_DENIED");
          if (
            !(
              await ctx.c.query(
                "UPDATE collaboration_workshop_rounds SET closed_at=clock_timestamp() WHERE " +
                  active,
                args,
              )
            ).rowCount
          )
            return fail(409, "VERSION_CONFLICT");
        } else {
          const input = body(req, ["cardId", "selected"]),
            card = id(input.cardId);
          if (
            typeof input.selected !== "boolean" ||
            !r.items.some((i) => i.id === card)
          )
            return fail(400, "INVALID_REQUEST");
          const mine = [...args, ctx.member.id];
          const where =
            "organization_id=$1 AND room_id=$2 AND round_id=$3 AND member_id=$4";
          const choices = await ctx.c.query<{ card_id: string }>(
            "SELECT card_id FROM collaboration_workshop_choices WHERE " + where,
            mine,
          );
          if (
            choices.rows.some((c) => c.card_id === card.toLowerCase()) ===
            input.selected
          )
            return { id: round };
          if (input.selected) {
            if (choices.rows.length >= r.quota)
              return fail(409, "VERSION_CONFLICT");
            await ctx.c.query(
              "INSERT INTO collaboration_workshop_choices(organization_id,room_id,round_id,member_id,card_id) VALUES ($1,$2,$3,$4,$5)",
              [...mine, card],
            );
          } else
            await ctx.c.query(
              "DELETE FROM collaboration_workshop_choices WHERE " +
                where +
                " AND card_id=$5",
              [...mine, card],
            );
          r.totals[card] = (r.totals[card] ?? 0) + (input.selected ? 1 : -1);
          // Check the deadline again after acquiring the lock. Late writes roll back the ballot as well.
          if (
            !(
              await ctx.c.query(
                "UPDATE collaboration_workshop_rounds SET totals=$4 WHERE " +
                  active,
                [...args, r.totals],
              )
            ).rowCount
          )
            return fail(409, "VERSION_CONFLICT");
        }
        return { id: round };
      }),
    );
}
