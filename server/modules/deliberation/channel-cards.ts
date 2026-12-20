import type { ModuleRuntime } from "../../src/runtime.js";
import { channelCardResult, channelCardScheduling } from "./channel-card-result.js";
import type { DeliberationChannelCard, DeliberationChannelPort } from "./ports.js";

export function createDeliberationCardWorker(core: ModuleRuntime, channels: DeliberationChannelPort) {
  return async function runDelivery(organizationId: string, memberId: string) {
    const claim = await core.withWorkerContext(organizationId, memberId, async ctx => {
      if (ctx.member.member_type !== "MEMBER") return null;
      await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [memberId]);
      const item = (await ctx.c.query<{
        id: string; deliberation_id: string; title: string; publication_room_id: string;
        channel_card_target_id: string; channel_card_message_id: string | null; attempts: number;
        editing: boolean; publishable: boolean; state: string; cancelled: boolean;
        result: unknown; eligible: number;
      }>(
        `SELECT r.id,r.deliberation_id,d.title,d.publication_room_id,r.channel_card_target_id,r.channel_card_message_id,
                r.channel_card_status='SENT' AS editing,
                CASE WHEN r.channel_card_status='SENT' THEN r.channel_card_result_attempts ELSE r.channel_card_attempts END AS attempts,
                r.state,r.cancelled_at IS NOT NULL AS cancelled,r.result,
                CASE WHEN r.state='CLOSED' AND r.cancelled_at IS NULL THEN
                  (SELECT count(*)::int FROM deliberation_round_voters v WHERE v.organization_id=r.organization_id AND v.round_id=r.id)
                  ELSE 0 END AS eligible,
                (r.channel_card_status='SENT' OR
                 ((d.archived_at IS NULL OR (r.cancelled_at IS NOT NULL AND r.channel_card_started_at IS NOT NULL))
                  AND (r.channel_card_started_at IS NULL OR r.channel_card_started_at>clock_timestamp()-interval '4 minutes'))) AS publishable
           FROM deliberation_rounds r JOIN deliberations d
             ON d.organization_id=r.organization_id AND d.id=r.deliberation_id
          WHERE r.organization_id=$1 AND
            (r.created_by=$2 OR ($3='OWNER' AND r.state='CLOSED' AND NOT EXISTS (
              SELECT 1 FROM members m WHERE m.organization_id=r.organization_id AND m.id=r.created_by
                AND m.member_type='MEMBER' AND m.status='ACTIVE')))
            AND ((r.channel_card_status='PENDING' AND r.channel_card_due_at<=clock_timestamp()
                  AND (r.state='CLOSED' OR r.closes_at IS NULL OR r.closes_at>clock_timestamp())) OR
                 (r.channel_card_status='SENT' AND r.channel_card_result_due_at<=clock_timestamp()))
          ORDER BY coalesce(r.channel_card_due_at,r.channel_card_result_due_at),r.id
          LIMIT 1 FOR UPDATE OF r SKIP LOCKED`,
        [organizationId, memberId, ctx.member.org_role],
      )).rows[0];
      if (!item) return null;
      const result = item.state === "CLOSED" && !item.cancelled
        ? channelCardResult(item.result, item.eligible)
        : undefined;
      const state: DeliberationChannelCard["state"] = item.cancelled ? { kind: "cancelled" } :
        result ? { kind: "closed", result } : undefined;
      const target = item.publishable && item.attempts < 3 && (item.state !== "CLOSED" || state)
        ? await channels.resolve(ctx, item.publication_room_id)
        : null;
      if (!target || target.channelId !== item.channel_card_target_id) {
        await ctx.c.query(
          item.editing
            ? "UPDATE deliberation_rounds SET channel_card_result_due_at=NULL,channel_card_result_attempts=3 WHERE organization_id=$1 AND id=$2"
            : "UPDATE deliberation_rounds SET channel_card_status='UNCONFIRMED',channel_card_due_at=NULL,channel_card_result_due_at=NULL WHERE organization_id=$1 AND id=$2",
          [organizationId, item.id],
        );
        return { item, target: null, state };
      }
      // Leave a durable wake before going to Fluxer. If the receipt is lost,
      // the next attempt uses the same webhook nonce within its replay window.
      const due = new Date(Date.now() + 45000);
      await ctx.c.query(
        item.editing
          ? `UPDATE deliberation_rounds SET channel_card_result_attempts=channel_card_result_attempts+1,
                    channel_card_result_due_at=$3 WHERE organization_id=$1 AND id=$2`
          : `UPDATE deliberation_rounds SET channel_card_attempts=channel_card_attempts+1,
                    channel_card_started_at=coalesce(channel_card_started_at,clock_timestamp()),
                    channel_card_due_at=$3 WHERE organization_id=$1 AND id=$2`,
        [organizationId, item.id, due],
      );
      await channelCardScheduling.schedule(ctx, { availableAt: due });
      return { item, target, state };
    });
    if (!claim) return false;
    if (!claim.target) return true;
    const { item } = claim;
    const card = { title: item.title, deliberationId: item.deliberation_id, roundId: item.id, state: claim.state };
    let messageId = item.channel_card_message_id;
    try {
      if (messageId) await claim.target.edit(messageId, card);
      else messageId = await claim.target.publish(card);
    } catch {
      return true;
    }
    await core.withWorkerContext(organizationId, memberId, async ctx => {
      await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [memberId]);
      await ctx.c.query(
        item.editing
          ? `UPDATE deliberation_rounds SET channel_card_result_due_at=NULL,channel_card_result_updated_at=clock_timestamp()
              WHERE organization_id=$1 AND id=$2 AND channel_card_message_id=$3
                AND channel_card_result_due_at IS NOT NULL AND channel_card_result_attempts=$4`
          : `UPDATE deliberation_rounds SET channel_card_status='SENT',channel_card_message_id=$3,channel_card_due_at=NULL
              WHERE organization_id=$1 AND id=$2 AND channel_card_status='PENDING' AND channel_card_attempts=$4`,
        [organizationId, item.id, messageId, item.attempts + 1],
      );
    });
    return true;
  };
}
