import type { Ctx } from "../../src/runtime.js";
import { visibleRoomAudience } from "./room-search.js";

export type FluxerChannelBinding = {
  organizationId: string;
  roomId: string;
  guildId: string;
  channelId: string;
  memberId: string;
  accountId: string;
  subject: string;
};
import { snowflake } from "./fluxer-id.js";
const valid = (b: FluxerChannelBinding) =>
  !!b.organizationId &&
  !!b.roomId &&
  !!b.memberId &&
  !!b.accountId &&
  snowflake(b.subject) &&
  snowflake(b.guildId) &&
  snowflake(b.channelId);

export function authorizeFluxerChannel(ctx: Ctx, binding: FluxerChannelBinding) {
  return authorizeFluxerChannels(ctx, [binding]);
}

/** Call within each core.tenant read, including the recheck after remote I/O. */
export async function authorizeFluxerChannels(
  ctx: Ctx,
  bindings: readonly FluxerChannelBinding[],
): Promise<boolean> {
  if (
    !bindings.length ||
    ctx.principal ||
    ctx.member.status !== "ACTIVE" ||
    ctx.member.member_type !== "MEMBER" ||
    ctx.member.account_id !== ctx.account.id ||
    ctx.member.organization_id !== ctx.org.id
  )
    return false;
  const roomIds = new Set<string>();
  for (const binding of bindings) {
    if (
      !valid(binding) ||
      binding.organizationId !== ctx.org.id ||
      binding.accountId !== ctx.account.id ||
      binding.memberId !== ctx.member.id ||
      binding.subject !== bindings[0].subject ||
      binding.guildId !== bindings[0].guildId ||
      roomIds.has(binding.roomId)
    )
      return false;
    roomIds.add(binding.roomId);
  }
  await ctx.c.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
    [ctx.member.id],
  );
  // Both keys are unique within the organization. Missing even one room
  // under RLS invalidates the entire grant, just as with individual checks.
  const result = await ctx.c.query(
    `SELECT r.id FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
     WHERE r.organization_id=$1 AND r.id=ANY($2::uuid[]) AND r.kind='channel'
       AND r.personal_owner_id IS NULL AND NOT r.archived AND 'chat'=ANY(s.enabled)
       AND ${visibleRoomAudience}`,
    [ctx.org.id, [...roomIds]],
  );
  return result.rowCount === roomIds.size;
}

export interface FluxerAccessPort {
  /** Probe effective channel permission as the mapped Fluxer subject. */
  canReadChannel(binding: FluxerChannelBinding): Promise<boolean>;
  isGuildMember(binding: FluxerChannelBinding): Promise<boolean>;
  /** Only the named member on this channel. Must never fall back to a guild kick. */
  denyChannelView?(
    binding: FluxerChannelBinding,
    stillDenied: () => Promise<boolean>,
  ): Promise<"denied" | "obsolete">;
  removeFromGuild(binding: FluxerChannelBinding): Promise<void>;
  terminateSessions?(binding: FluxerChannelBinding): Promise<void>;
}
export type FluxerReconcileResult = {
  state: "allowed" | "revoked";
  sessions: "not_requested" | "terminated" | "unavailable";
};
/** Invoke after commit. Caller must durably retry failures and deny routing while pending.
 * Guild removal affects all channels in the guild. Session termination is account-wide. */
export async function reconcileFluxerAccess(
  b: FluxerChannelBinding,
  allowed: boolean,
  port: FluxerAccessPort,
  terminateSessions = false,
): Promise<FluxerReconcileResult> {
  if (!valid(b)) throw new Error("FLUXER_INVALID_BINDING");
  if (allowed) {
    if ((await port.canReadChannel(b)) !== true)
      throw new Error("FLUXER_ACCESS_NOT_EFFECTIVE");
    return { state: "allowed", sessions: "not_requested" };
  }
  await port.removeFromGuild(b);
  if (
    (await port.isGuildMember(b)) !== false ||
    (await port.canReadChannel(b)) !== false
  )
    throw new Error("FLUXER_REVOCATION_NOT_EFFECTIVE");
  let sessions: FluxerReconcileResult["sessions"] = "not_requested";
  if (terminateSessions) {
    if (port.terminateSessions) {
      await port.terminateSessions(b);
      sessions = "terminated";
    } else sessions = "unavailable";
  }
  return { state: "revoked", sessions };
}

/** Called after an explicit channel-level denial, not merely a circle change. */
export async function revokeFluxerChannel(
  b: FluxerChannelBinding,
  port: Pick<
    FluxerAccessPort,
    "isGuildMember" | "canReadChannel" | "denyChannelView"
  >,
  stillDenied: () => Promise<boolean>,
) {
  if (!valid(b)) throw new Error("FLUXER_INVALID_BINDING");
  if (!port.denyChannelView)
    throw new Error("FLUXER_CHANNEL_REVOCATION_UNSUPPORTED");
  if ((await port.isGuildMember(b)) !== true)
    throw new Error("FLUXER_MEMBERSHIP_UNVERIFIED");
  const decision = await port.denyChannelView(b, stillDenied);
  if (decision === "obsolete") return decision;
  if (
    decision !== "denied" ||
    (await port.canReadChannel(b)) !== false ||
    (await port.isGuildMember(b)) !== true
  )
    throw new Error("FLUXER_CHANNEL_REVOCATION_NOT_EFFECTIVE");
  return "done";
}
