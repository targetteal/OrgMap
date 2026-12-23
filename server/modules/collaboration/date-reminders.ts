import * as Y from "yjs";
import type { FastifyInstance } from "fastify";
import {
  collectionNode,
  collectionStore,
  readCollection,
  uuid,
} from "../../../packages/content/collection-data.js";
import {
  reminderTime,
  type ReminderState,
} from "../../../packages/contracts/date-reminder.js";
import type { NotificationContext } from "../../../packages/contracts/notifications.js";
import { validDateProperty } from "../../../packages/contracts/collection-period.js";
import { body, fail, id } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { visibleRoomAudience } from "./room-search.js";

type Source = { collectionId: string; rowId: string; fieldId: string };
type Target = { roomId: string; key: string };
export type DateReminderPort = {
  read(ctx: Ctx, target: Target): Promise<ReminderState>;
  replace(
    ctx: Ctx,
    target: Target,
    next: {
      minutes: number;
      availableAt: Date;
      source: Source & { value: string };
      context: NotificationContext;
    } | null,
  ): Promise<boolean>;
};

export function dateSource(snapshot: Buffer | null, source: Source) {
  if (!snapshot) return;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const nodes = Array.from(
      doc
        .getXmlFragment("default")
        .createTreeWalker(
          (node) =>
            node instanceof Y.XmlElement &&
            node.nodeName === collectionNode &&
            node.getAttribute("id") === source.collectionId,
        ),
    );
    if (nodes.length !== 1) return;
    const data = readCollection(collectionStore(doc).get(source.collectionId));
    const row = data?.rows.find((r) => r.id === source.rowId);
    if (!row || !data) return;
    const field = data.fields.find((f) => f.id === source.fieldId);
    if (source.fieldId !== "period" && field?.spec?.kind !== "date") return;
    return {
      value:
        source.fieldId === "period" ? row.period : row.cells[source.fieldId],
      label: field?.label || "Período",
      name: row.name || "Item sem nome",
    };
  } finally {
    doc.destroy();
  }
}
async function load(ctx: Ctx, roomId: string, source: Source) {
  if (ctx.member.member_type !== "MEMBER") return;
  await ctx.c.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
    [ctx.member.id],
  );
  const result = await ctx.c.query<{ snapshot: Buffer | null }>(
    `SELECT r.snapshot FROM collaboration_rooms r
    JOIN collaboration_settings s ON s.organization_id=r.organization_id
    WHERE r.organization_id=$1 AND r.id=$2 AND r.kind='page' AND r.personal_owner_id IS NULL
    AND NOT r.archived AND 'pages'=ANY(s.enabled) AND ${visibleRoomAudience}`,
    [ctx.org.id, roomId],
  );
  return dateSource(result.rows[0]?.snapshot ?? null, source);
}
export async function reminderCurrent(ctx: Ctx, roomId: string, raw: unknown) {
  if (!raw || typeof raw !== "object") return false;
  const source = raw as Source & { value: string };
  if (
    !uuid.test(source.collectionId) ||
    !uuid.test(source.rowId) ||
    (source.fieldId !== "period" && !uuid.test(source.fieldId)) ||
    !validDateProperty(source.value)
  )
    return false;
  return (await load(ctx, roomId, source))?.value === source.value;
}

export function registerDateReminders(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: TenantOptions["mode"]) => TenantOptions,
  port: DateReminderPort,
) {
  const path =
    base +
    "/rooms/:roomId/collections/:collectionId/rows/:rowId/date-reminders/:fieldId";
  function target(raw: unknown) {
    const p = raw as Record<string, string>;
    const source = {
      collectionId: id(p.collectionId),
      rowId: id(p.rowId),
      fieldId: p.fieldId === "period" ? "period" : id(p.fieldId),
    };
    const target = {
      roomId: id(p.roomId),
      key: [source.collectionId, source.rowId, source.fieldId].join("/"),
    };
    return { target, source };
  }
  app.get(path, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async (ctx) => {
      const { target: t, source } = target(request.params);
      const current = await load(ctx, t.roomId, source);
      if (!current) return fail(404, "RESOURCE_NOT_FOUND");
      const scheduled = await port.read(ctx, t);
      return {
        reminder: scheduled?.value === current.value ? scheduled : null,
      };
    });
  });
  app.post(path, { bodyLimit: 1024 }, async (request) => {
    const { target: t, source } = target(request.params);
    const guard = scope("write");
    async function check(ctx: Ctx) {
      const current = await load(ctx, t.roomId, source);
      if (!current) return fail(404, "RESOURCE_NOT_FOUND");
      return current;
    }
    guard.beforeReplay = async (ctx) => {
      await check(ctx);
    };
    return core.tenant(request, guard, async (ctx) => {
      const current = await check(ctx);
      const input = body(request, ["value", "minutes", "timeZone", "startsAt"]);
      if (!validDateProperty(input.value) || input.value !== current.value)
        return fail(409, "VERSION_CONFLICT");
      if (input.minutes === null) {
        await port.replace(ctx, t, null);
        return { reminder: null };
      }
      const { minutes, timeZone, startsAt } = input;
      const availableAt = reminderTime(input.value, {
        minutes,
        timeZone,
        startsAt,
      });
      if (!availableAt) return fail(400, "INVALID_REQUEST");
      const saved = await port.replace(ctx, t, {
        availableAt,
        minutes,
        source: { ...source, value: input.value },
        context: {
          excerpt: current.name + " · " + current.label,
          details: [{ key: "dueAt", value: startsAt }],
        },
      });
      if (!saved) return { disabled: true, reminder: null };
      return {
        reminder: {
          availableAt: availableAt.toISOString(),
          minutes,
          value: input.value,
        },
      };
    });
  });
}
