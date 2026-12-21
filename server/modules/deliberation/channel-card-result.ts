import type { Ctx } from "../../src/runtime.js";
import { createPlatformScheduling } from "../platform/scheduling.js";
import type { ChannelCardResult } from "./ports.js";

export const channelCardParticipant = "deliberation-cards";
export const channelCardScheduling = createPlatformScheduling(channelCardParticipant);

export async function queueChannelCardResult(ctx: Ctx, roundId: string) {
  const { rows: [queued] } = await ctx.c.query<{ created_by: string }>(
    `UPDATE deliberation_rounds SET channel_card_result_due_at=clock_timestamp()
      WHERE organization_id=$1 AND id=$2 AND state='CLOSED'
        AND channel_card_status IN ('PENDING','SENT') AND channel_card_result_updated_at IS NULL
        AND channel_card_result_due_at IS NULL AND channel_card_result_attempts<3
      RETURNING created_by`,
    [ctx.org.id, roundId],
  );
  if (!queued) return;
  const activeAuthor = await ctx.c.query(
    "SELECT 1 FROM members WHERE organization_id=$1 AND id=$2 AND member_type='MEMBER' AND status='ACTIVE'",
    [ctx.org.id, queued.created_by],
  );
  await channelCardScheduling.schedule(ctx, {
    memberId: activeAuthor.rowCount ? queued.created_by : ctx.member.id,
  });
}

/** Only aggregate values leave deliberation. Individual reasons and ballots stay in the app. */
export function channelCardResult(snapshot: unknown, eligible: number): ChannelCardResult | undefined {
  if (!snapshot || typeof snapshot !== "object") return;
  const { method, totalBallots, options } = snapshot as {
    method?: string; totalBallots?: number; options?: {
      label: string; count?: number; mean?: number; points?: number;
    }[];
  };
  if (typeof totalBallots !== "number" || !Number.isInteger(totalBallots) || totalBallots < 0 ||
      !Array.isArray(options)) return;
  const average = method === "SCORE";
  const points = method === "ALLOCATE" || method === "RANK";
  if (!average && !points && method !== "POSITION" && method !== "CHOOSE") return;
  const ranked = options.flatMap(option => {
    if (!option || typeof option !== "object") return [];
    const value = average ? option.mean : points ? option.points : option.count;
    return typeof option.label === "string" && typeof value === "number" && Number.isFinite(value)
      ? [{ label: option.label, value }] : [];
  }).sort((left, right) => right.value - left.value);
  return {
    ballots: totalBallots,
    eligible,
    metric: average ? "average" : points ? "points" : "count",
    options: totalBallots ? ranked.slice(0, 4) : [],
    tied: totalBallots > 0 && ranked.length > 1 && ranked[0].value === ranked[1].value,
  };
}
