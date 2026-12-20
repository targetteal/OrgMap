import type { ModuleRuntime } from "../../src/runtime.js";
import { createPlatformScheduling } from "../platform/scheduling.js";
import type { DeliberationChannelPort } from "./ports.js";

export const channelCardParticipant = "deliberation-cards";
export const channelCardScheduling = createPlatformScheduling(channelCardParticipant);

export function createDeliberationCardWorker(core: ModuleRuntime, channels: DeliberationChannelPort) {
  return async function runDelivery(organizationId: string, memberId: string) {
    const claim = await core.withWorkerContext(organizationId, memberId, async ctx => {
      if (ctx.member.member_type !== "MEMBER") return null;
      await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [memberId]);
      const item = (await ctx.c.query<{
        id: string; deliberation_id: string; title: string; publication_room_id: string;
        channel_card_target_id: string; channel_card_attempts: number;
        publishable: boolean;
      }>(
        `SELECT r.id,r.deliberation_id,d.title,d.publication_room_id,r.channel_card_target_id,r.channel_card_attempts,
                (r.state='OPEN' AND (r.closes_at IS NULL OR r.closes_at>clock_timestamp())
                  AND d.archived_at IS NULL
                  AND (r.channel_card_started_at IS NULL OR r.channel_card_started_at>clock_timestamp()-interval '4 minutes')) AS publishable
           FROM deliberation_rounds r JOIN deliberations d
             ON d.organization_id=r.organization_id AND d.id=r.deliberation_id
          WHERE r.organization_id=$1 AND r.created_by=$2 AND r.channel_card_status='PENDING'
            AND r.channel_card_due_at<=clock_timestamp()
          ORDER BY r.channel_card_due_at,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED`,
        [organizationId, memberId],
      )).rows[0];
      if (!item) return null;
      const target = item.publishable && item.channel_card_attempts < 3
        ? await channels.resolve(ctx, item.publication_room_id)
        : null;
      if (!target || target.channelId !== item.channel_card_target_id) {
        await ctx.c.query(
          "UPDATE deliberation_rounds SET channel_card_status='UNCONFIRMED',channel_card_due_at=NULL WHERE organization_id=$1 AND id=$2",
          [organizationId, item.id],
        );
        return { item, target: null };
      }
      // Leave a durable wake before going to Fluxer. If the receipt is lost,
      // the next attempt uses the same webhook nonce within its replay window.
      const due = new Date(Date.now() + 45000);
      await ctx.c.query(
        `UPDATE deliberation_rounds SET channel_card_attempts=channel_card_attempts+1,
                channel_card_started_at=coalesce(channel_card_started_at,clock_timestamp()),
                channel_card_due_at=$3 WHERE organization_id=$1 AND id=$2`,
        [organizationId, item.id, due],
      );
      await channelCardScheduling.schedule(ctx, { availableAt: due });
      return { item, target };
    });
    if (!claim) return false;
    if (!claim.target) return true;
    const { item } = claim;
    let messageId: string | undefined;
    try {
      messageId = await claim.target.publish({ title: item.title, deliberationId: item.deliberation_id, roundId: item.id });
    } catch {
      return true;
    }
    await core.withWorkerContext(organizationId, memberId, async ctx => {
      await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [memberId]);
      await ctx.c.query(
        `UPDATE deliberation_rounds SET channel_card_status='SENT',channel_card_message_id=$3,channel_card_due_at=NULL
          WHERE organization_id=$1 AND id=$2 AND channel_card_status='PENDING' AND channel_card_attempts=$4`,
        [organizationId, item.id, messageId, item.channel_card_attempts + 1],
      );
    });
    return true;
  };
}
