import type { ModuleRuntime } from "../../src/runtime.js";
import { uuid } from "../../src/core.js";
import { finalizeRound, lockRound } from "./lifecycle.js";

export function createDeliberationWorker(core: ModuleRuntime) {
  return {
    async runDelivery(organizationId: string, memberId: string) {
      return core.withWorkerContext(organizationId, memberId, async ctx => {
        if (ctx.member.member_type !== "MEMBER") return false;
        await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [ctx.member.id]);
        const { rows } = await ctx.c.query(
          `SELECT r.id FROM deliberation_rounds r
            WHERE r.organization_id=$1 AND r.state='OPEN' AND r.closes_at IS NOT NULL
              AND (r.created_by=$2 OR $3='OWNER')
              AND (r.closes_at<=clock_timestamp() OR
                (r.reminder_sent_at IS NULL AND r.closes_at<=clock_timestamp()+interval '24 hours'))
            ORDER BY r.closes_at,r.id LIMIT 1`,
          [ctx.org.id,ctx.member.id,ctx.member.org_role],
        );
        if (!rows.length) return false;
        await lockRound(ctx,rows[0].id);
        const round = (await ctx.c.query(
          `SELECT r.*,d.title,r.closes_at<=clock_timestamp() AS expired
             FROM deliberation_rounds r JOIN deliberations d
               ON d.organization_id=r.organization_id AND d.id=r.deliberation_id
            WHERE r.organization_id=$1 AND r.id=$2 AND r.state='OPEN'
              AND (r.created_by=$3 OR $4='OWNER')`,
          [ctx.org.id,rows[0].id,ctx.member.id,ctx.member.org_role],
        )).rows[0];
        if (!round) return false;
        if (round.expired) {
          await finalizeRound(ctx,round,core,round.title);
          return true;
        }
        const reminder = await ctx.c.query(
          `UPDATE deliberation_rounds SET reminder_sent_at=clock_timestamp()
            WHERE organization_id=$1 AND id=$2 AND reminder_sent_at IS NULL
              AND closes_at BETWEEN clock_timestamp() AND clock_timestamp()+interval '24 hours'
            RETURNING id`,
          [ctx.org.id,round.id],
        );
        if (!reminder.rowCount) return false;
        const { rows: voters } = await ctx.c.query<{ member_id: string }>(
          `SELECT v.member_id FROM deliberation_round_voters v JOIN members m
             ON m.organization_id=v.organization_id AND m.id=v.member_id
            WHERE v.organization_id=$1 AND v.round_id=$2 AND NOT v.voted
              AND m.status='ACTIVE' AND m.member_type='MEMBER'`,
          [ctx.org.id,round.id],
        );
        await core.publishNotification(ctx,{
          eventId: uuid(), event:"DeliberationDeadlineSoon", includeActor:true,
          ref:{type:"deliberation",id:round.deliberation_id},
          recipients:voters.map(voter => ({memberId:voter.member_id,nominal:true})),
          context:{resourceTitle:round.title},
        });
        return true;
      });
    },
  };
}
