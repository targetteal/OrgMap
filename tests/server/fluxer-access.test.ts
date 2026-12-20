import { test } from "node:test";
import assert from "node:assert/strict";
import {
  authorizeFluxerChannel,
  authorizeFluxerChannels,
  reconcileFluxerAccess,
  type FluxerChannelBinding,
} from "../../server/modules/collaboration/fluxer-access.js";
import type { Ctx } from "../../server/src/runtime.js";
import { createServer } from "node:http";
import {
  channelViewDenial,
  localFluxerAccess,
} from "../../ops/fluxer/access-local.js";
const b: FluxerChannelBinding = {
  organizationId: "o",
  roomId: "r",
  accountId: "a",
  memberId: "m",
  subject: "12345678901234569",
  guildId: "12345678901234567",
  channelId: "12345678901234568",
};
function context(visible = true) {
  const calls: string[] = [];
  const ctx = {
    org: { id: "o" },
    account: { id: "a" },
    member: {
      id: "m",
      organization_id: "o",
      account_id: "a",
      status: "ACTIVE",
      member_type: "MEMBER",
    },
    c: {
      query: async (sql: string) => {
        calls.push(sql);
        return { rowCount: visible ? 1 : 0 };
      },
    },
  } as unknown as Ctx;
  return { ctx, calls };
}
test("channel decision uses guarded member and RLS-scoped active chat room", async () => {
  const { ctx, calls } = context();
  assert.equal(await authorizeFluxerChannel(ctx, b), true);
  assert.match(calls[0], /collaboration_member_id/);
  assert.match(calls[1], /NOT r.archived/);
  assert.equal(await authorizeFluxerChannel(context(false).ctx, b), false);
  assert.equal(
    await authorizeFluxerChannel(
      { ...ctx, member: { ...ctx.member, status: "SUSPENDED" } },
      b,
    ),
    false,
  );
  assert.equal(
    await authorizeFluxerChannel({ ...ctx, org: { id: "other" } }, b),
    false,
  );
  assert.equal(
    await authorizeFluxerChannel({ ...ctx, principal: {} as any }, b),
    false,
  );
});
test("reconcile verifies effective denial, reports sessions and propagates failure", async () => {
  let access = true,
    terminated = 0;
  const port = {
    isGuildMember: async () => access,
    canReadChannel: async () => access,
    removeFromGuild: async () => {
      access = false;
    },
    terminateSessions: async () => {
      terminated++;
    },
  };
  assert.deepEqual(await reconcileFluxerAccess(b, true, port), {
    state: "allowed",
    sessions: "not_requested",
  });
  assert.deepEqual(await reconcileFluxerAccess(b, false, port, true), {
    state: "revoked",
    sessions: "terminated",
  });
  assert.equal(terminated, 1);
  await assert.rejects(reconcileFluxerAccess(b, true, port));
  await assert.rejects(
    reconcileFluxerAccess(b, false, {
      ...port,
      canReadChannel: async () => true,
    }),
  );
  await assert.rejects(
    reconcileFluxerAccess(b, false, {
      ...port,
      removeFromGuild: async () => {
        throw Error("offline");
      },
    }),
  );
  assert.deepEqual(
    await reconcileFluxerAccess(
      b,
      false,
      {
        isGuildMember: async () => false,
        canReadChannel: async () => false,
        removeFromGuild: async () => {},
      },
      true,
    ),
    { state: "revoked", sessions: "unavailable" },
  );
});
test("local HTTP adapter verifies identity, channel and termination", async () => {
  let access = true,
    terminated = false;
  const server = createServer((req, res) => {
    if (req.url === "/api/v1/users/@me")
      return res.end(JSON.stringify({ id: b.subject }));
    if (req.url === `/api/v1/channels/${b.channelId}`) {
      if (!access && req.headers.authorization !== "owner") {
        res.statusCode = 403;
        return res.end();
      }
      return res.end(JSON.stringify({ id: b.channelId, guild_id: b.guildId }));
    }
    if (
      req.method === "GET" &&
      req.url === `/api/v1/guilds/${b.guildId}/members/${b.subject}`
    ) {
      if (!access) res.statusCode = 404;
      return res.end(
        JSON.stringify(
          access ? { user: { id: b.subject } } : { code: "UNKNOWN_MEMBER" },
        ),
      );
    }
    if (
      req.url === `/api/v1/guilds/${b.guildId}/members/${b.subject}` &&
      req.method === "DELETE"
    ) {
      access = false;
      res.statusCode = 204;
      return res.end();
    }
    if (
      req.url === `/api/v1/admin/users/${b.subject}/sessions` &&
      req.headers.authorization === "Admin adminkey"
    ) {
      terminated = true;
      return res.end("{}");
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const port = localFluxerAccess({
      api: `http://127.0.0.1:${address.port}`,
      subjectToken: "subject",
      guildAdminToken: "owner",
      sessionAdminKey: "adminkey",
    });
    assert.equal((await reconcileFluxerAccess(b, true, port)).state, "allowed");
    assert.deepEqual(await reconcileFluxerAccess(b, false, port, true), {
      state: "revoked",
      sessions: "terminated",
    });
    assert.equal(terminated, true);
    assert.throws(() =>
      localFluxerAccess({
        api: "https://example.com",
        subjectToken: "x",
        guildAdminToken: "y",
      }),
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
test("access and revocation require explicit confirmation", async () => {
  const port = {
    isGuildMember: async () => false,
    canReadChannel: async () => "false" as unknown as boolean,
    removeFromGuild: async () => {},
  };
  await assert.rejects(
    reconcileFluxerAccess(b, true, port),
    /ACCESS_NOT_EFFECTIVE/,
  );
  await assert.rejects(
    reconcileFluxerAccess(b, false, {
      ...port,
      canReadChannel: async () => null as unknown as boolean,
    }),
    /REVOCATION_NOT_EFFECTIVE/,
  );
});

test("masked 404 is only denial with the exact channel independently confirmed", async () => {
  let code = "UNKNOWN_CHANNEL",
    memberCode = "UNKNOWN_MEMBER",
    adminGuild = b.guildId;
  const server = createServer((req, res) => {
    if (req.url === "/api/v1/users/@me")
      return res.end(JSON.stringify({ id: b.subject }));
    if (
      req.url === `/api/v1/guilds/${b.guildId}/members/${b.subject}` &&
      req.headers.authorization === "admin"
    ) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ code: memberCode }));
    }
    if (req.url === `/api/v1/channels/${b.channelId}`) {
      if (req.headers.authorization === "admin")
        return res.end(
          JSON.stringify({ id: b.channelId, guild_id: adminGuild }),
        );
      res.statusCode = 404;
      return res.end(JSON.stringify({ code }));
    }
    res.statusCode = 500;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const port = localFluxerAccess({
      api: `http://127.0.0.1:${address.port}`,
      subjectToken: "subject",
      guildAdminToken: "admin",
    });
    assert.equal(await port.canReadChannel(b), false);
    assert.equal(await port.isGuildMember(b), false);
    memberCode = "UNKNOWN_GUILD";
    await assert.rejects(port.isGuildMember(b), /MEMBERSHIP_UNVERIFIED/);
    adminGuild = "other";
    await assert.rejects(port.canReadChannel(b), /CHANNEL_MISMATCH/);
    code = "NOT_FOUND";
    await assert.rejects(port.canReadChannel(b), /CHANNEL_PROBE_FAILED/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("member view denial preserves unrelated high bits and refuses ambiguous overrides", () => {
  const other = 1n << 60n;
  const row = {
    id: b.subject,
    type: 1,
    allow: String(other | 1024n),
    deny: "2048",
  };
  const result = channelViewDenial([row], b.subject);
  assert.deepEqual(result, {
    changed: true,
    body: { type: 1, allow: String(other), deny: "3072" },
  });
  assert.equal(
    channelViewDenial([{ ...row, ...result.body }], b.subject).changed,
    false,
  );
  assert.deepEqual(channelViewDenial([], b.subject).body, {
    type: 1,
    allow: "0",
    deny: "1024",
  });
  for (const values of [
    null,
    {},
    [row, row],
    [{ ...row, type: 0 }],
    [{ ...row, allow: 0 }],
    [{ ...row, deny: "-1" }],
  ]) {
    assert.throws(
      () => channelViewDenial(values, b.subject),
      /OVERWRITES_INVALID/,
    );
  }
});
test("channel permission restored before writing skips the PUT", async () => {
  let writes = 0;
  const server = createServer((req, res) => {
    if (req.method !== "GET") writes++;
    if (req.url === "/api/v1/users/@me")
      return res.end(JSON.stringify({ id: b.subject }));
    return res.end(
      JSON.stringify({
        id: b.channelId,
        guild_id: b.guildId,
        permission_overwrites: [],
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const port = localFluxerAccess({
      api: `http://127.0.0.1:${address.port}`,
      subjectToken: "subject",
      guildAdminToken: "admin",
    });
    assert.equal(await port.denyChannelView!(b, async () => false), "obsolete");
    await assert.rejects(
      port.denyChannelView!(b, async () => undefined as unknown as boolean),
      /INVALID_DENIAL_DECISION/,
    );
    assert.equal(writes, 0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("catalog validates all bindings with one scoped room query and never reuses a prior decision", async () => {
  const { ctx } = context();
  const bindings = Array.from({ length: 100 }, (_, i) => ({
    ...b,
    roomId: "room-" + i,
    channelId: String(2234567890123456789n + BigInt(i)),
  }));
  let visible = bindings.length;
  const calls: string[] = [];
  ctx.c = {
    async query(sql: string, args: unknown[]) {
      calls.push(sql);
      if (sql.includes("set_config")) {
        assert.deepEqual(args, [ctx.member.id]);
        return { rowCount: 1 };
      }
      assert.match(sql, /r.organization_id=\$1/);
      assert.match(sql, /r.id=ANY\(\$2::uuid\[\]\)/);
      assert.match(sql, /r.kind='channel'/);
      assert.match(sql, /r.personal_owner_id IS NULL/);
      assert.match(sql, /NOT r.archived/);
      assert.match(sql, /'chat'=ANY\(s.enabled\)/);
      assert.deepEqual(args, [
        ctx.org.id,
        bindings.map(({ roomId }) => roomId),
      ]);
      return { rowCount: visible };
    },
  } as unknown as Ctx["c"];
  assert.equal(await authorizeFluxerChannels(ctx, bindings), true);
  assert.equal(calls.length, 2);
  visible--;
  assert.equal(await authorizeFluxerChannels(ctx, bindings), false);
  assert.equal(calls.length, 4);
});

test("invalid or mixed bindings cannot reach the database", async () => {
  const { ctx, calls } = context();
  assert.equal(await authorizeFluxerChannels(ctx, []), false);
  for (const override of [
    { organizationId: "other" },
    { memberId: "other" },
    { accountId: "other" },
    { subject: "12345678901234570" },
    { guildId: "12345678901234571" },
    { channelId: "invalid" },
    { roomId: b.roomId },
    { roomId: "" },
  ]) {
    const other = {
      ...b,
      roomId: "second",
      channelId: "12345678901234572",
      ...override,
    };
    assert.equal(await authorizeFluxerChannels(ctx, [b, other]), false);
  }
  assert.equal(calls.length, 0);
});
