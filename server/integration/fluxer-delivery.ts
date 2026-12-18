import { Failure, id } from "../src/core.js";
import type { Ctx, ModuleRuntime } from "../src/runtime.js";
import type { ResourceAccessPort } from "../modules/platform/ports.js";
import type { FluxerBridge } from "../modules/collaboration/fluxer-bridge.js";
import { eventSource } from "../modules/collaboration/fluxer-events.js";
import { syncFluxerNotices } from "../modules/collaboration/fluxer-checkpoints.js";
import { lookupRoom } from "../modules/collaboration/room-notifications.js";

async function memberScope(ctx: Ctx) {
  await ctx.c.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
    [ctx.member.id],
  );
}

// One request may contain many notices for the same channel. Never reuse an
// authorization across requests, delivery attempts, accounts, or new bindings.
export function fluxerDeliveryResource(
  bridge?: FluxerBridge,
): ResourceAccessPort {
  type Result = Awaited<ReturnType<typeof lookupRoom>>;
  const pending = new WeakMap<
    Ctx,
    { deadline: number; results: Map<string, Promise<Result>> }
  >();
  async function resolve(
    ctx: Ctx,
    ref: string,
    deadline: number,
  ): Promise<Result> {
    if (!bridge || ctx.principal || ctx.member.member_type !== "MEMBER")
      return null;
    await memberScope(ctx);
    const {
      rows: [record],
    } = await ctx.c.query(
      "SELECT room_id,checkpoint FROM collaboration_fluxer_checkpoints WHERE organization_id=$1 AND member_id=$2 AND binding_id=$3",
      [ctx.org.id, ctx.member.id, ref],
    );
    if (!record) return null;
    const source = await eventSource(ctx, bridge, record.room_id);
    if (
      !source ||
      !Object.entries(source.binding).every(
        ([k, v]) => record.checkpoint.binding?.[k] === v,
      )
    )
      return null;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const granted = await Promise.race([
        source.port.canReadChannel(source.binding),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), remaining);
        }),
      ]);
      if (granted !== true) return null;
    } catch {
      // The inbox must remain usable. A delivery worker retries a transient
      // failure rather than recording an irrevocable denial.
      if (ctx.mode === "read") return null;
      throw new Failure(503, "FLUXER_ACCESS_UNAVAILABLE");
    } finally {
      clearTimeout(timer);
    }
    const room = await lookupRoom(ctx, record.room_id);
    return room && { ...room, id: ref };
  }
  function lookup(ctx: Ctx, ref: string) {
    let state = pending.get(ctx);
    if (!state) {
      state = { deadline: Date.now() + 1200, results: new Map() };
      pending.set(ctx, state);
    }
    let result = state.results.get(ref);
    if (!result) {
      result = resolve(ctx, ref, state.deadline);
      state.results.set(ref, result);
    }
    return result;
  }
  return {
    authorize: async (ctx, ref, action) =>
      action === "read" && !!(await lookup(ctx, ref)),
    lookup,
  };
}

// The worker never accepts a browser-provided cursor or event payload.
export function fluxerConsumer(core: ModuleRuntime, bridge?: FluxerBridge) {
  async function runFluxerChannel(org: string, member: string, room: string) {
    if (!bridge) throw new Failure(403, "MODULE_DISABLED");
    const transaction = <T>(fn: (ctx: Ctx) => Promise<T>) =>
      core.withWorkerContext(org, member, fn);
    return syncFluxerNotices(
      bridge,
      id(room),
      transaction,
      transaction,
      async (ctx, input) => {
        if (
          input.ref.type !== "fluxer-channel" ||
          input.ref.id !== room ||
          input.recipients.length !== 1 ||
          input.recipients[0].memberId !== member
        )
          throw new Failure(403, "FORBIDDEN");
        const {
          rows: [row],
        } = await ctx.c.query(
          "SELECT binding_id FROM collaboration_fluxer_checkpoints WHERE organization_id=$1 AND member_id=$2 AND room_id=$3",
          [org, member, room],
        );
        if (!row) throw new Failure(409, "FLUXER_CHECKPOINT_CHANGED");
        await core.publishNotification(ctx, {
          ...input,
          ref: { type: "fluxer-channel", id: row.binding_id },
          recipientFollowRef: { type: "collaboration-room", id: room },
        });
      },
    );
  }
  // One configured pair per tick; a busy channel must not starve other members.
  let cursor = 0,
    due = 0;
  async function poll() {
    if (!bridge || Date.now() < due) return;
    due = Date.now() + 1000;
    const routes = JSON.parse(bridge.routes);
    const members = Array.isArray(routes.members) ? routes.members : [];
    const rooms = Object.keys(routes.channels ?? {});
    if (!members.length || !rooms.length) return;
    const next = cursor++ % (rooms.length * members.length);
    const result = await runFluxerChannel(
      id(routes.org),
      id(members[next % members.length]),
      id(rooms[Math.floor(next / members.length)]),
    );
    if (result.mayHaveMore) due = 0;
  }
  return { runFluxerChannel, poll };
}
