import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareFluxerNotices } from "../../server/modules/collaboration/fluxer-notices.js";
import type { Ctx, NotificationPublisher } from "../../server/src/runtime.js";
function setup() {
  const subject = "12345678901234567",
    channel = "22345678901234567",
    other = "32345678901234567";
  const ctx = {
    mode: "write",
    org: { id: "o", authorization_revision: 1 },
    account: { id: "a" },
    member: {
      id: "m",
      member_type: "MEMBER",
      organization_id: "o",
      account_id: "a",
      status: "ACTIVE",
    },
    c: { query: async () => ({ rowCount: 1 }) },
  } as unknown as Ctx;
  const read = <T>(fn: (c: Ctx) => Promise<T>) => fn({ ...ctx, mode: "read" });
  const rows = [
    {
      id: "42345678901234567",
      author: other,
      channelId: channel,
      mentions: [subject],
    },
  ];
  const port = {
    canReadChannel: async () => true,
    readMessages: async () => rows,
  };
  const bridge = {
    routes: JSON.stringify({
      org: "o",
      members: ["m"],
      guild: "52345678901234567",
      channels: { r: channel },
    }),
    identity: () => ({ subject, port }),
  };
  const calls: Parameters<NotificationPublisher>[1][] = [];
  const publish: NotificationPublisher = async (_, notice) => {
    calls.push(notice);
  };
  return { ctx, read, rows, bridge, calls, publish, subject, channel };
}
test("new grant starts silently, own messages skipped, mention and follow scoped to recipient", async () => {
  const { ctx, read, rows, bridge, calls, publish, subject } = setup();
  const { next } = await (
    await prepareFluxerNotices(bridge, "r", undefined, read)
  )(ctx, publish);
  assert.equal(calls.length, 0);
  rows.push(
    { ...rows[0], id: "42345678901234568" },
    { ...rows[0], id: "42345678901234569", mentions: [] },
    { ...rows[0], id: "42345678901234570", author: subject },
  );
  const operation = await prepareFluxerNotices(bridge, "r", next, read);
  const result = await operation(ctx, publish);
  assert.equal(result.next.after, rows[3].id);
  assert.deepEqual(
    calls.map((n) => n.ref),
    Array(2).fill({ type: "fluxer-channel", id: "r" }),
  );
  assert.deepEqual(
    calls.map((n) => n.recipients),
    [[{ memberId: "m", nominal: true }], [{ memberId: "m", nominal: false }]],
  );
  assert(calls.every((n) => n.includeActor && !n.actorName && !n.followers));
  assert.deepEqual(
    calls.map((n) => n.context),
    [{ fluxerMessage: rows[1].id }, { fluxerMessage: rows[2].id }],
  );
  assert(!JSON.stringify(calls).includes(subject));
});
test("a stale or foreign recipient and a read-only transaction cannot publish", async () => {
  const { ctx, read, rows, bridge, calls, publish } = setup();
  const { next } = await (
    await prepareFluxerNotices(bridge, "r", undefined, read)
  )(ctx, publish);
  rows.push({ ...rows[0], id: "42345678901234568" });
  const op = await prepareFluxerNotices(bridge, "r", next, read);
  await assert.rejects(op({ ...ctx, mode: "read" }, publish), /FORBIDDEN/);
  await assert.rejects(
    op({ ...ctx, account: { id: "b" } }, publish),
    /FORBIDDEN/,
  );
  ctx.org.authorization_revision++;
  await assert.rejects(op(ctx, publish), /FORBIDDEN/);
  await (
    await prepareFluxerNotices(bridge, "r", next, read)
  )(ctx, publish);
  assert.equal(calls.length, 0);
});
test("a racing worker cannot call the publisher and idle polling never rewrites a checkpoint", async () => {
  const { ctx, read, rows, bridge, calls, publish } = setup();
  let claims = 0;
  const claim = async () => {
    claims++;
  };
  const { next } = await (
    await prepareFluxerNotices(bridge, "r", undefined, read)
  )(ctx, publish, claim);
  await (
    await prepareFluxerNotices(bridge, "r", next, read)
  )(ctx, publish, claim);
  assert.equal(claims, 1);
  rows.push({ ...rows[0], id: "42345678901234568" });
  const op = await prepareFluxerNotices(bridge, "r", next, read);
  await assert.rejects(
    op(ctx, publish, async () => {
      throw Error("STALE");
    }),
    /STALE/,
  );
  assert.equal(calls.length, 0);
});

test("switching the recipient between cursor and remote read stops before another account is contacted", async () => {
  const { ctx, read, bridge, publish } = setup();
  const { syncFluxerNotices } =
    await import("../../server/modules/collaboration/fluxer-checkpoints.js");
  ctx.c = {
    query: async () => ({ rowCount: 1, rows: [] }),
  } as unknown as Ctx["c"];
  let reads = 0,
    probes = 0;
  const original = bridge.identity();
  original.port.canReadChannel = async () => {
    probes++;
    return true;
  };
  const switched = {
    ...ctx,
    member: { ...ctx.member, account_id: "b" },
    account: { id: "b" },
  };
  const readAs = <T>(fn: (c: Ctx) => Promise<T>) =>
    fn({ ...(++reads === 1 ? ctx : switched), mode: "read" });
  await assert.rejects(
    syncFluxerNotices(
      { ...bridge, identity: () => original },
      "r",
      readAs,
      read,
      publish,
    ),
    /FORBIDDEN/,
  );
  assert.equal(probes, 0);
});
test("empty baseline resumes forward, even when the first burst spans several windows", async () => {
  const { ctx, read, rows, bridge, calls, publish } = setup();
  const [sample] = rows.splice(0);
  const identity = bridge.identity();
  const paged = {
    ...bridge,
    identity: () => ({
      ...identity,
      port: {
        ...identity.port,
        readMessages: async (_binding: unknown, after?: string) =>
          (after
            ? rows.filter((row) => BigInt(row.id) > BigInt(after)).slice(0, 50)
            : rows.slice(-50)
          ).reverse(),
      },
    }),
  };
  const run = async (
    previous?: import("../../server/modules/collaboration/fluxer-notices.js").FluxerCheckpoint,
  ) => (await prepareFluxerNotices(paged, "r", previous, read))(ctx, publish);
  const initial = await run();
  const idle = await run(initial.next);
  assert.deepEqual(initial, idle);
  const start = (BigInt(Date.now() - 1420070400000) << 22n) + 1n;
  for (let i = 0; i < 176; i++)
    rows.push({ ...sample, id: String(start + BigInt(i)) });
  const first = await run(idle.next);
  assert.equal(calls.length, 150);
  assert.equal(first.mayHaveMore, true);
  const last = await run(first.next);
  assert.equal(last.next.after, rows[175].id);
  assert.equal(last.mayHaveMore, false);
  await run(last.next);
  assert.equal(calls.length, 176);
  assert.equal(new Set(calls.map((n) => n.eventId)).size, 176);
});

test("confirmed loss rotates the saved grant once and never replays mentions from the denied window", async () => {
  const { ctx, read, rows, bridge, publish, calls } = setup();
  const { syncFluxerNotices } =
    await import("../../server/modules/collaboration/fluxer-checkpoints.js");
  const { next } = await (
    await prepareFluxerNotices(bridge, "r", undefined, read)
  )(ctx, publish);
  let saved = { version: "1", checkpoint: next };
  let updates = 0;
  ctx.c = {
    query: async (sql: string, params: unknown[]) => {
      if (sql.startsWith("SELECT version")) return { rows: [saved] };
      if (sql.startsWith("UPDATE collaboration_fluxer_checkpoints")) {
        assert.equal(params[4], saved.version);
        updates++;
        saved = {
          version: String(updates + 1),
          checkpoint: JSON.parse(String(params[3])),
        };
      }
      return { rowCount: 1, rows: [] };
    },
  } as unknown as Ctx["c"];
  const write = <T>(fn: (ctx: Ctx) => Promise<T>) => fn(ctx);
  const sync = () => syncFluxerNotices(bridge, "r", read, write, publish);
  const port = bridge.identity().port;
  port.canReadChannel = async () => {
    throw Error("unreachable");
  };
  await assert.rejects(sync(), /unreachable/);
  assert.equal(updates, 0);
  port.canReadChannel = async () => undefined as unknown as boolean;
  await assert.rejects(sync(), /FORBIDDEN/);
  assert.equal(updates, 0);
  rows.push({ ...rows[0], id: "42345678901234568" });
  let checks = 0;
  port.canReadChannel = async () => ++checks === 1;
  await assert.rejects(sync(), /FORBIDDEN/);
  assert.equal(saved.checkpoint.suspended, true);
  assert.equal(saved.checkpoint.after, null);
  await assert.rejects(sync(), /FORBIDDEN/);
  assert.equal(updates, 1);
  port.canReadChannel = async () => true;
  await sync();
  assert.equal(saved.checkpoint.suspended, undefined);
  assert.equal(saved.checkpoint.after, rows[1].id);
  assert.equal(calls.length, 0);
  rows.push({ ...rows[0], id: "42345678901234569" });
  await sync();
  assert.deepEqual(
    calls.map((c) => c.context),
    [{ fluxerMessage: rows[2].id }],
  );
});

test("a delayed denial cannot suspend another account or a replacement binding", async () => {
  const { ctx, bridge, read, publish } = setup();
  const { suspendFluxerNotices } =
    await import("../../server/modules/collaboration/fluxer-checkpoints.js");
  const { next } = await (
    await prepareFluxerNotices(bridge, "r", undefined, read)
  )(ctx, publish);
  const write = <T>(fn: (c: Ctx) => Promise<T>) => fn(ctx);
  let updates = 0;
  ctx.c = {
    query: async (sql: string) => {
      if (sql.startsWith("UPDATE")) updates++;
      return {
        rowCount: 1,
        rows: [
          {
            version: "1",
            checkpoint: {
              ...next,
              binding: { ...next.binding, subject: "72345678901234567" },
            },
          },
        ],
      };
    },
  } as unknown as Ctx["c"];
  await suspendFluxerNotices(bridge, next.binding, write);
  for (const patch of [
    { accountId: "b" },
    { roomId: "other" },
    { memberId: "m2" },
    { organizationId: "other" },
    { subject: "62345678901234567" },
  ])
    await assert.rejects(
      suspendFluxerNotices(bridge, { ...next.binding, ...patch }, write),
      /FORBIDDEN/,
    );
  assert.equal(updates, 0);
});
