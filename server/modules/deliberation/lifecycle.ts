import type { Ctx, ModuleRuntime } from "../../src/runtime.js";
import { uuid } from "../../src/core.js";
import { tally, type DeliberationMethod, type DeliberationOption, type DeliberationConfig } from "./domain.js";
import type { ScopeSchedulingPort } from "../platform/scheduling.js";
import { queueChannelCardResult } from "./channel-card-result.js";

export const reminderLeadMs = 24 * 60 * 60 * 1000;

export async function managerRecipients(ctx: Ctx, author: string) {
  const { rows } = await ctx.c.query<{ id: string }>(
    `SELECT id FROM members WHERE organization_id=$1 AND status='ACTIVE'
       AND member_type='MEMBER' AND (id=$2 OR org_role='OWNER')`,
    [ctx.org.id, author],
  );
  return rows.map(row => row.id);
}

export async function scheduleDeadline(
  ctx: Ctx, scheduling: ScopeSchedulingPort, author: string, deadline: Date | null,
) {
  if (!deadline) return;
  for (const memberId of await managerRecipients(ctx, author)) {
    await scheduling.schedule(ctx, { memberId, availableAt: deadline });
    await scheduling.schedule(ctx, {
      memberId,
      availableAt: new Date(deadline.getTime() - reminderLeadMs),
    });
  }
}

export async function lockRound(ctx: Ctx, rid: string) {
  await ctx.c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::text,0::bigint))",
    ["deliberation:" + rid],
  );
}

export async function persistResult(ctx: Ctx, round: any) {
  const ballots = (
    await ctx.c.query(
      "SELECT member_id,response FROM deliberation_ballots WHERE organization_id=$1 AND round_id=$2",
      [ctx.org.id, round.id],
    )
  ).rows;
  const result = tally(
    round.method as DeliberationMethod,
    round.config as DeliberationConfig,
    round.options as DeliberationOption[],
    ballots.map((b: any) => ({ memberId: b.member_id, response: b.response })),
  );
  await ctx.c.query(
    `UPDATE deliberation_rounds
        SET result=$3::jsonb,version=version+1,updated_at=clock_timestamp()
      WHERE organization_id=$1 AND id=$2`,
    [ctx.org.id, round.id, JSON.stringify(result)],
  );
  await queueChannelCardResult(ctx, round.id);
}

export async function finalizeRound(ctx: Ctx, round: any, core: ModuleRuntime, title: string) {
  const closed = (
    await ctx.c.query(
      `UPDATE deliberation_rounds
          SET state='CLOSED',
              deadline_notified_at=CASE WHEN closes_at <= clock_timestamp() THEN clock_timestamp() END,
              closed_at=CASE WHEN closes_at IS NOT NULL AND closes_at <= clock_timestamp()
                              THEN closes_at ELSE clock_timestamp() END,
              updated_at=clock_timestamp()
        WHERE organization_id=$1 AND id=$2 AND state='OPEN'
        RETURNING *`,
      [ctx.org.id, round.id],
    )
  ).rows[0];
  if (!closed) return;
  await persistResult(ctx, closed);
  if (!closed.deadline_notified_at) return;
  const recipients = await managerRecipients(ctx, closed.created_by);
  await core.publishNotification(ctx, {
    eventId: uuid(), event: "DeliberationDeadlineReached", includeActor: true,
    ref: { type: "deliberation", id: round.deliberation_id },
    recipients: recipients.map(memberId => ({ memberId, nominal: true })),
    context: { resourceTitle: title },
  });
}
