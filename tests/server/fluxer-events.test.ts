import { test } from "node:test";
import assert from "node:assert/strict";
import {
  eventSource,
  pullFluxerEvents,
  readFluxerWindow,
} from "../../server/modules/collaboration/fluxer-events.js";
import type { Ctx } from "../../server/src/runtime.js";
const binding = {
  roomId: "r",
  organizationId: "o",
  memberId: "m",
  accountId: "a",
  subject: "12345678901234567",
  channelId: "12345678901234568",
  guildId: "12345678901234569",
};
const m = {
  id: "22345678901234567",
  channelId: binding.channelId,
  author: "32345678901234567",
  mentions: [binding.subject],
  content: "private",
};
const fixture = {
  binding,
  port: {
    canReadChannel: async () => true,
    readMessages: async () => [
      { ...m, id: "22345678901234568", author: binding.subject },
      m,
      m,
    ],
  },
};
test("Fluxer projects only stable recipient-specific references, oldest first", async () => {
  const [first, last, ...rest] = await pullFluxerEvents(fixture);
  assert.equal(rest.length, 0);
  assert.equal(first.messageId, m.id);
  assert.equal(first.href, "/channels/r?fluxerMessage=" + m.id);
  assert.equal(first.own, false);
  assert.equal(first.mentioned, true);
  assert.equal(last.own, true);
  assert.deepEqual(await pullFluxerEvents(fixture, m.id), [last]);
  assert(!JSON.stringify(first).includes("private"));
  assert(!JSON.stringify(first).includes(m.author));
  assert.notEqual(
    first.eventId,
    (
      await pullFluxerEvents({
        ...fixture,
        binding: { ...binding, organizationId: "different" },
      })
    )[0].eventId,
  );
});
test("Fluxer fails closed for a revoked recipient, malformed cursor and foreign channel", async () => {
  let reads = 0;
  const denied = {
    binding,
    port: {
      canReadChannel: async () => false,
      readMessages: async () => {
        reads++;
        return [];
      },
    },
  };
  await assert.rejects(pullFluxerEvents(denied), /FORBIDDEN/);
  await assert.rejects(
    pullFluxerEvents(denied, "12&limit=500"),
    /INVALID_CURSOR/,
  );
  assert.equal(reads, 0);
  await assert.rejects(
    pullFluxerEvents({
      ...fixture,
      binding: { ...binding, channelId: "42345678901234567" },
    }),
    /INVALID_MESSAGE/,
  );
});
test("Fluxer rejects unmapped, ambiguous or RLS-hidden rooms", async () => {
  const ctx = {
    org: { id: "o" },
    member: {
      id: "m",
      status: "ACTIVE",
      member_type: "MEMBER",
      account_id: "a",
      organization_id: "o",
    },
    account: { id: "a" },
    c: { query: async () => ({ rowCount: 0 }) },
  } as unknown as Ctx;
  const bridge = (channels: Record<string, string>) => ({
    routes: JSON.stringify({
      org: "o",
      guild: binding.guildId,
      members: ["m"],
      channels,
    }),
    identity: () => ({ subject: binding.subject, port: fixture.port }),
  });
  assert.equal(await eventSource(ctx, bridge({}), "r"), undefined);
  assert.equal(
    await eventSource(ctx, bridge({ r: m.channelId, t: m.channelId }), "r"),
    undefined,
  );
  assert.equal(
    await eventSource(ctx, bridge({ r: m.channelId }), "r"),
    undefined,
  );
});

test("Fluxer withholds a batch if the remote grant changes during the read", async () => {
  let allowed = true;
  await assert.rejects(
    pullFluxerEvents({
      binding,
      port: {
        canReadChannel: async () => allowed,
        readMessages: async () => {
          allowed = false;
          return [m];
        },
      },
    }),
    /FORBIDDEN/,
  );
});
test("Fluxer cannot attribute conflicting events to the same message", async () => {
  await assert.rejects(
    pullFluxerEvents({
      binding,
      port: {
        ...fixture.port,
        readMessages: async () => [m, { ...m, author: binding.subject }],
      },
    }),
    /INVALID_MESSAGE/,
  );
});
test("Fluxer with broken routing fails closed before resolving credentials", async () => {
  const ctx = {
    org: { id: "o" },
    member: {
      id: "m",
      status: "ACTIVE",
      member_type: "MEMBER",
      organization_id: "o",
      account_id: "a",
    },
    account: { id: "a" },
  } as unknown as Ctx;
  let calls = 0;
  for (const routes of ["{", "null", "[]"]) {
    assert.equal(
      await eventSource(
        ctx,
        {
          routes,
          identity: () => {
            calls++;
            return undefined;
          },
        },
        "r",
      ),
      undefined,
    );
  }
  assert.equal(calls, 0);
});

const backlog = (size: number) => {
  const start = BigInt(m.id);
  const rows = Array.from({ length: size }, (_, n) => ({
    ...m,
    id: String(start + BigInt(n + 1)),
  }));
  const cursors: (string | undefined)[] = [];
  const source = {
    binding,
    port: {
      ...fixture.port,
      readMessages: async (_: typeof binding, after?: string) => {
        cursors.push(after);
        return after
          ? rows
              .filter((x) => BigInt(x.id) > BigInt(after))
              .slice(0, 50)
              .reverse()
          : rows.slice(-50).reverse();
      },
    },
  };
  return { rows, source, cursors };
};
test("reconnection fills a three-page gap, oldest first and without omissions", async () => {
  const { rows, source, cursors } = backlog(117);
  const events = await pullFluxerEvents(source, m.id);
  assert.deepEqual(
    events.map((e) => e.messageId),
    rows.map((r) => r.id),
  );
  assert.deepEqual(cursors, [m.id, rows[49].id, rows[99].id]);
});
test("cold start keeps the newest window, while long resumptions remain bounded", async () => {
  const { rows, source, cursors } = backlog(215);
  const initial = await pullFluxerEvents(source);
  assert.deepEqual(
    initial.map((e) => e.messageId),
    rows.slice(-50).map((x) => x.id),
  );
  assert.equal(cursors.length, 1);
  const first = await pullFluxerEvents(source, m.id);
  assert.equal(first.length, 150);
  const next = await pullFluxerEvents(source, first.at(-1)!.messageId);
  assert.deepEqual(
    [...first, ...next].map((e) => e.messageId),
    rows.map((r) => r.id),
  );
});
test("revocation between pages aborts the entire unpublished batch", async () => {
  const { source, cursors } = backlog(70);
  source.port.canReadChannel = async () => cursors.length < 2;
  await assert.rejects(pullFluxerEvents(source, m.id), /FORBIDDEN/);
  assert.equal(cursors.length, 2);
});
test("a saturated non-advancing page does not silently mark a gap as resolved", async () => {
  const bad = {
    ...fixture,
    port: { ...fixture.port, readMessages: async () => Array(50).fill(m) },
  };
  await assert.rejects(pullFluxerEvents(bad, m.id), /FLUXER_STALLED_CURSOR/);
});
test("the resume cursor is durable across empty polls and never signals a false end on a full window", async () => {
  const { source, rows } = backlog(150);
  const result = await readFluxerWindow(source, m.id);
  assert.equal(result.mode, "resume");
  assert.equal(result.nextAfter, rows.at(-1)!.id);
  assert.equal(result.mayHaveMore, true);
  const empty = await readFluxerWindow(source, result.nextAfter!);
  assert.deepEqual(empty, {
    mode: "resume",
    events: [],
    nextAfter: result.nextAfter,
    mayHaveMore: false,
  });
  assert.deepEqual(await readFluxerWindow(backlog(0).source), {
    mode: "latest",
    events: [],
    nextAfter: null,
    mayHaveMore: false,
  });
});

test("tenant revocation interrupts pagination before requesting more remote data", async () => {
  const { source, cursors } = backlog(170);
  let checks = 0;
  await assert.rejects(
    readFluxerWindow(source, m.id, async () => {
      checks++;
      throw Error("FORBIDDEN");
    }),
    /FORBIDDEN/,
  );
  assert.equal(checks, 1);
  assert.deepEqual(cursors, [m.id]);
});
test("invalid access after reading discards the whole window", async () => {
  let probes = 0;
  await assert.rejects(
    readFluxerWindow({
      binding,
      port: {
        ...fixture.port,
        canReadChannel: async () =>
          ++probes === 1 ? true : ("false" as unknown as boolean),
      },
    }),
    /FORBIDDEN/,
  );
  assert.equal(probes, 2);
});
