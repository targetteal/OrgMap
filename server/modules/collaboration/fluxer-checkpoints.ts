import type { Ctx, NotificationPublisher } from "../../src/runtime.js";
import { fail } from "../../src/core.js";
import type { FluxerBridge } from "./fluxer-bridge.js";
import { eventSource } from "./fluxer-events.js";
import {
  prepareFluxerNotices,
  sameFluxerBinding,
  type FluxerCheckpoint,
} from "./fluxer-notices.js";
import type { FluxerChannelBinding } from "./fluxer-access.js";
import { snowflake } from "./fluxer-id.js";

type Saved = { version: string; checkpoint: FluxerCheckpoint };
type Read = <T>(fn: (ctx: Ctx) => Promise<T>) => Promise<T>;
type Write = <T>(fn: (ctx: Ctx) => Promise<T>) => Promise<T>;
const key = (ctx: Ctx, roomId: string) => [ctx.org.id, roomId, ctx.member.id];

// Resolution has already verified the member, subject and room under RLS.
// Never return the stored binding or a server cursor to the client.
async function load(ctx: Ctx, roomId: string) {
  const {
    rows: [saved],
  } = await ctx.c.query<Saved>(
    "SELECT version::text, checkpoint FROM collaboration_fluxer_checkpoints WHERE organization_id=$1 AND room_id=$2 AND member_id=$3",
    key(ctx, roomId),
  );
  if (!saved) return;
  const prior = saved.checkpoint;
  if (
    !prior?.binding ||
    prior.binding.organizationId !== ctx.org.id ||
    prior.binding.roomId !== roomId ||
    prior.binding.memberId !== ctx.member.id ||
    (prior.after !== null && !snowflake(prior.after)) ||
    (prior.suspended !== undefined && prior.suspended !== true) ||
    !/^[1-9]\d*$/.test(saved.version)
  )
    throw Error("FLUXER_INVALID_CHECKPOINT");
  return saved;
}

// SQL compare-and-swap and the platform outbox use the *same* transaction.
// A stale worker must restart from the current checkpoint. Never acknowledge
// a batch after a failed publication, even if only its last event failed.
async function advance(
  ctx: Ctx,
  roomId: string,
  saved: Saved | undefined,
  next: FluxerCheckpoint,
) {
  const values = [...key(ctx, roomId), JSON.stringify(next)];
  const result = saved
    ? await ctx.c.query(
        "UPDATE collaboration_fluxer_checkpoints SET checkpoint=$4::jsonb,version=version+1 WHERE organization_id=$1 AND room_id=$2 AND member_id=$3 AND version=$5",
        [...values, saved.version],
      )
    : await ctx.c.query(
        "INSERT INTO collaboration_fluxer_checkpoints(organization_id,room_id,member_id,checkpoint) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING",
        values,
      );
  if (result.rowCount !== 1) fail(409, "FLUXER_CHECKPOINT_CHANGED");
}

async function suspend(ctx: Ctx, roomId: string, saved: Saved) {
  if (saved.checkpoint.suspended) return;
  await advance(ctx, roomId, saved, {
    ...saved.checkpoint,
    suspended: true,
    after: null,
  });
}

// The channel queue can observe a complete deny/restore between worker polls.
// Never invalidate a checkpoint that belongs to another mapped identity.
export async function suspendFluxerNotices(
  bridge: FluxerBridge,
  binding: FluxerChannelBinding,
  write: Write,
) {
  await write(async (ctx) => {
    if (
      ctx.mode !== "write" ||
      ctx.org.id !== binding.organizationId ||
      ctx.member.id !== binding.memberId ||
      ctx.account.id !== binding.accountId
    )
      return fail(403, "FORBIDDEN");
    const source = await eventSource(ctx, bridge, binding.roomId);
    if (!source || !sameFluxerBinding(source.binding, binding))
      return fail(403, "FORBIDDEN");
    const saved = await load(ctx, binding.roomId);
    if (saved && sameFluxerBinding(saved.checkpoint.binding, binding))
      await suspend(ctx, binding.roomId, saved);
  });
}

export async function syncFluxerNotices(
  bridge: FluxerBridge,
  roomId: string,
  read: Read,
  write: Write,
  publish: NotificationPublisher,
) {
  const { saved, org, member, account } = await read(async (ctx) => {
    if (!(await eventSource(ctx, bridge, roomId)))
      return fail(403, "FORBIDDEN");
    return {
      saved: await load(ctx, roomId),
      org: ctx.org.id,
      member: ctx.member.id,
      account: ctx.account.id,
    };
  });
  const operation = await prepareFluxerNotices(
    bridge,
    roomId,
    saved?.checkpoint,
    (fn) =>
      read(async (ctx) => {
        if (
          ctx.org.id !== org ||
          ctx.member.id !== member ||
          ctx.account.id !== account
        )
          return fail(403, "FORBIDDEN");
        return fn(ctx);
      }),
    async (check) => {
      // Commit a grant boundary before returning FORBIDDEN. The SQL trigger
      // rotates binding_id, invalidating both queued and already visible notices.
      if (!saved || saved.checkpoint.suspended) return;
      await write(async (ctx) => {
        if (
          ctx.mode !== "write" ||
          ctx.org.id !== org ||
          ctx.member.id !== member ||
          ctx.account.id !== account
        )
          return fail(403, "FORBIDDEN");
        await check(ctx);
        await suspend(ctx, roomId, saved);
      });
    },
  );
  return write(async (ctx) => {
    const { mayHaveMore } = await operation(ctx, publish, (next) =>
      advance(ctx, roomId, saved, next),
    );
    return { mayHaveMore };
  });
}
