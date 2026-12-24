import { z } from "zod";
import type { FastifyRequest } from "fastify";
import type { Ctx, ModuleRuntime } from "../../src/runtime.js";
import { fail, uuid } from "../../src/core.js";
import { structuralRefs } from "./ports.js";

const target = z.strictObject({
  memberId: z.uuid(),
  week: z.iso
    .date()
    .refine((date) => new Date(date + "T00:00:00Z").getUTCDay() === 1),
});
const update = target.extend({
  version: z.number().int().nonnegative(),
  action: z.enum(["ASSIGN", "SUGGEST", "CONTEST", "CHECK"]),
  groupId: z.uuid().optional(),
  percent: z.number().int().min(0).max(100).optional(),
  note: z.string().trim().max(600).default(""),
  resolved: z.boolean().optional(),
});
type Event = {
  action: string;
  by: string;
  at: string;
  note: string;
  total: number;
  group?: string;
  percent?: number;
};
type Week = {
  entries: { groupId: string; name: string; percent: number }[];
  history: Event[];
  review?: "CONTESTED" | "RECHECK" | "CONFIRMED";
  owner?: string;
};

export async function weeklyPlan(
  ctx: Ctx,
  core: ModuleRuntime,
  r: FastifyRequest,
  manage: boolean,
  write = false,
) {
  const command = write ? update.safeParse(r.body) : undefined;
  if (command && !command.success) return fail(400, "INVALID_REQUEST");
  const input = command?.data;
  const query = target.safeParse(
    input ? { memberId: input.memberId, week: input.week } : r.query,
  );
  if (!query.success) return fail(400, "INVALID_REQUEST");
  const { memberId, week } = query.data;
  const self = ctx.member.id === memberId;
  if (!write && !manage && !self) return fail(403, "ACTION_DENIED");
  if (
    input &&
    ((input.action === "ASSIGN" && !manage) ||
      (["CONTEST", "CHECK"].includes(input.action) && !self))
  )
    return fail(403, "ACTION_DENIED");
  const refs = write ? await structuralRefs(ctx, core) : [];
  if (write && !refs.some((ref) => ref.people.some((m) => m.id === memberId)))
    return fail(404, "RESOURCE_NOT_FOUND");
  const result = await ctx.c.query<{
    id: string;
    version: number;
    document: Week;
  }>(
    "SELECT id,version,document FROM structure_capacity WHERE organization_id=$1 AND member_id=$2 AND week_start=$3" +
      (write ? " FOR UPDATE" : ""),
    [ctx.org.id, memberId, week],
  );
  const prior = result.rows[0];
  const doc: Week = prior?.document ?? { entries: [], history: [] };
  const total = () => doc.entries.reduce((sum, x) => sum + x.percent, 0);
  const version = prior?.version ?? 0;
  if (!input) return { ...doc, version, total: total(), memberId, week };
  const { action, percent, note } = input;
  if (action !== "SUGGEST" && input.version !== version)
    return fail(409, "VERSION_CONFLICT");
  const event: Event = {
    action,
    by: ctx.account.display_name,
    note,
    at: new Date().toISOString(),
    total: total(),
  };
  if (action === "ASSIGN" || action === "SUGGEST") {
    const group = refs.find(
      (x) =>
        x.id === input.groupId && (x.kind === "CIRCLE" || x.kind === "UNIT"),
    );
    if (!group || percent === undefined) return fail(422, "INVALID_REQUEST");
    event.group = group.name;
    event.percent = percent;
    if (action === "ASSIGN") {
      const previous =
        doc.entries.find((x) => x.groupId === group.id)?.percent ?? 0;
      if (previous === percent) return fail(422, "INVALID_REQUEST");
      doc.entries = doc.entries.filter((x) => x.groupId !== group.id);
      if (percent)
        doc.entries.push({ groupId: group.id, name: group.name, percent });
      if (doc.review) {
        doc.review = "RECHECK";
        doc.owner = event.by;
      }
    }
  } else {
    if (!note) return fail(422, "INVALID_REQUEST");
    if (action === "CONTEST") {
      if (total() <= 100 || doc.review === "CONTESTED")
        return fail(409, "VERSION_CONFLICT");
      doc.review = "CONTESTED";
      delete doc.owner;
    } else {
      if (doc.review !== "RECHECK" || input.resolved === undefined)
        return fail(409, "VERSION_CONFLICT");
      doc.review = input.resolved ? "CONFIRMED" : "CONTESTED";
      event.action = input.resolved ? "CONFIRMED" : "REOPEN";
    }
  }
  event.total = total();
  doc.history.push(event);
  const id = prior?.id ?? uuid();
  const saved = await ctx.c.query(
    `INSERT INTO structure_capacity(organization_id,id,member_id,week_start,version,document)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(organization_id,member_id,week_start)
    DO UPDATE SET document=excluded.document,version=excluded.version WHERE structure_capacity.version=excluded.version-1`,
    [ctx.org.id, id, memberId, week, version + 1, JSON.stringify(doc)],
  );
  if (saved.rowCount !== 1) return fail(409, "VERSION_CONFLICT");
  await core.changed(ctx, r, id, "structure.capacity.changed");
  return { ok: true };
}
