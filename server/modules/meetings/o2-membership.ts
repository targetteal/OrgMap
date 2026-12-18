import type { Ctx, ModuleRuntime } from "../../src/runtime.js";
import type { MeetingReadPolicy } from "./service.js";

export async function o2Membership(
  core: ModuleRuntime,
  ctx: Ctx,
  circleId: string,
): Promise<boolean | null> {
  if (!(await core.governanceModel()?.state(ctx))) return null;
  if (ctx.member.member_type !== "MEMBER" || ctx.member.status !== "ACTIVE")
    return false;
  const reasons = (await core
    .foundationStructure()!
    .membershipReasons(ctx, ctx.member.id)) as { circles: string[] };
  return reasons.circles.includes(circleId);
}

/** Trace and agenda readers run outside registerMeetings' local ports object.
 * Use the same circle membership fallback while keeping explicit denials authoritative. */
export function withO2Membership(
  core: ModuleRuntime,
  policy?: MeetingReadPolicy,
): MeetingReadPolicy {
  return {
    ...policy,
    o2Member:
      policy?.o2Member ??
      ((ctx, circleId) => o2Membership(core, ctx, circleId)),
  };
}
