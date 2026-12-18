import type { Ctx, NotificationPublisher } from "../../src/runtime.js";
import { fail } from "../../src/core.js";
import type { FluxerBridge } from "./fluxer-bridge.js";
import type { FluxerChannelBinding } from "./fluxer-access.js";
import { eventSource, readFluxerWindow } from "./fluxer-events.js";

// Server-only checkpoint. The scheduler must own it and advance it atomically
// with publishNotification. A client must never choose another user's cursor.
export type FluxerCheckpoint = {
  binding: FluxerChannelBinding;
  revision: string;
  suspended?: true;
  after: string | null;
};
type RecipientRead = <T>(fn: (ctx: Ctx) => Promise<T>) => Promise<T>;
export function sameFluxerBinding(
  a: FluxerChannelBinding,
  b: FluxerChannelBinding,
) {
  return (
    a.organizationId === b.organizationId &&
    a.accountId === b.accountId &&
    a.memberId === b.memberId &&
    a.subject === b.subject &&
    a.guildId === b.guildId &&
    a.channelId === b.channelId &&
    a.roomId === b.roomId
  );
}

// No network I/O in an OrgMap write transaction. The returned operation only
// accepts a freshly authorized recipient context, never a list of event IDs.
export async function prepareFluxerNotices(
  bridge: FluxerBridge,
  roomId: string,
  previous: FluxerCheckpoint | undefined,
  read: RecipientRead,
  onDenied?: (check: (ctx: Ctx) => Promise<void>) => Promise<void>,
) {
  const first = await read(async (ctx) => {
    const source = await eventSource(ctx, bridge, roomId);
    if (!source) return fail(403, "FORBIDDEN");
    return { source, revision: String(ctx.org.authorization_revision) };
  });
  const { source, revision } = first;
  const check = async (ctx: Ctx) => {
    const current = await eventSource(ctx, bridge, roomId);
    if (
      !current ||
      !sameFluxerBinding(source.binding, current.binding) ||
      String(ctx.org.authorization_revision) !== revision
    )
      fail(403, "FORBIDDEN");
  };
  // Treat a new grant as a baseline. Never backfill notifications across a
  // changed membership, Fluxer identity, channel or authorization revision.
  const resume =
    previous &&
    !previous.suspended &&
    sameFluxerBinding(previous.binding, source.binding) &&
    previous.revision === revision;
  // Empty latest windows need a real lower bound, too. Fluxer snowflakes
  // count milliseconds since 2015 UTC with 22 worker/sequence bits. "after"
  // is exclusive, so include the first possible ID of the baseline millisecond.
  const baseline = (
    (BigInt(Date.now() - 1420070400000) << 22n) -
    1n
  ).toString();
  const batch = await readFluxerWindow(
    source,
    resume ? (previous.after ?? undefined) : undefined,
    () => read(check),
    onDenied ? () => onDenied(check) : undefined,
  );
  const next: FluxerCheckpoint = {
    binding: { ...source.binding },
    revision,
    after: batch.nextAfter ?? baseline,
  };
  return async (
    ctx: Ctx,
    publish: NotificationPublisher,
    claim?: (next: FluxerCheckpoint) => Promise<void>,
  ) => {
    if (ctx.mode !== "write") fail(403, "FORBIDDEN");
    await check(ctx);
    if (!resume || previous.after !== next.after) await claim?.(next);
    if (resume) {
      for (const event of batch.events) {
        if (event.own) continue;
        // This is the recipient's session, not the author's. Explicit mentions
        // are nominal. Other messages require an active follow in the platform.
        await publish(ctx, {
          eventId: event.eventId,
          context: { fluxerMessage: event.messageId },
          event: "ChannelMessagePosted",
          ref: { type: "fluxer-channel", id: roomId },
          recipients: [
            { memberId: source.binding.memberId, nominal: event.mentioned },
          ],
          includeActor: true,
          actorName: "",
        });
      }
    }
    return { next, mayHaveMore: batch.mayHaveMore };
  };
}
