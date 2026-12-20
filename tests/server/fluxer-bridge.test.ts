import { createServer } from "node:http";
import { localFluxerBridge } from "../../server/integration/fluxer-client.js";
import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareFluxerCatalog } from "../../server/modules/collaboration/fluxer-bridge.js";
import type { Ctx } from "../../server/src/runtime.js";
const guild = "1234567890123456789",
  channel = "2234567890123456789",
  subject = "3234567890123456789";
const room = { kind: "channel" as const, id: "r", title: "Oficina" };
const context = (visible = true) =>
  ({
    org: { id: "o" },
    account: { id: "a" },
    member: {
      id: "m",
      account_id: "a",
      organization_id: "o",
      member_type: "MEMBER",
      status: "ACTIVE",
    },
    c: {
      query: async (_sql: string, args: unknown[]) => ({
        rowCount: visible ? (Array.isArray(args[1]) ? args[1].length : 1) : 0,
      }),
    },
  }) as unknown as Ctx;
const routes = JSON.stringify({
  org: "o",
  members: ["m"],
  guild,
  channels: { r: channel },
});
test("Fluxer defers remote access checks until after tenant read, falling back on a mismatch", async () => {
  let count = 0;
  let allow = true;
  const bridge = {
    routes,
    identity: () => ({
      subject,
      port: {
        canReadChannel: async () => {
          count++;
          return allow;
        },
      },
    }),
  };
  const verify = await prepareFluxerCatalog(context(), [room], bridge);
  assert.equal(count, 0);
  assert.ok(verify);
  assert.deepEqual(await verify(), {
    fluxerRoutes: { r: "/channels/" + guild + "/" + channel },
    fluxerViewer: createHash("sha256")
      .update("orgmap-fluxer-v1:" + guild + ":" + subject)
      .digest("hex"),
  });
  allow = false;
  assert.equal(await verify(), undefined);
  assert.equal(
    await prepareFluxerCatalog(context(false), [room], bridge),
    undefined,
  );
  assert.equal(await prepareFluxerCatalog(context(), [], bridge), undefined);
  assert.equal(
    await prepareFluxerCatalog(context(), [room], {
      ...bridge,
      identity: () => undefined,
    }),
    undefined,
  );
  assert.equal(
    await prepareFluxerCatalog(context(), [room], {
      ...bridge,
      routes: JSON.stringify({
        ...JSON.parse(routes),
        channels: { r: channel, restricted: channel },
      }),
    }),
    undefined,
  );
  assert.equal(count, 2);
});
test("unreachable Fluxer does not break Base or Quadros", async () => {
  const verify = await prepareFluxerCatalog(context(), [room], {
    routes,
    identity: () => ({
      subject,
      port: {
        canReadChannel: async () => {
          throw Error("offline");
        },
      },
    }),
  });
  assert.ok(verify);
  assert.equal(await verify(), undefined);
});

const mapped = (id = subject) => ({
  subject: id,
  port: { canReadChannel: async () => true },
});
test("Guard denies a guest before resolving upstream credentials", async () => {
  const ctx = context();
  ctx.member.member_type = "GUEST";
  let calls = 0;
  assert.equal(
    await prepareFluxerCatalog(ctx, [room], {
      routes,
      identity: () => {
        calls++;
        return mapped();
      },
    }),
    undefined,
  );
  assert.equal(calls, 0);
});
test("Guard rejects overflowing channel IDs", async () => {
  assert.equal(
    await prepareFluxerCatalog(context(), [room], {
      routes: routes.replace(channel, "18446744073709551616"),
      identity: () => mapped(),
    }),
    undefined,
  );
});
test("Guard rejects an ambiguous permalink destination", async () => {
  const second = { ...room, id: "r2" };
  assert.equal(
    await prepareFluxerCatalog(context(), [room, second], {
      routes: JSON.stringify({
        ...JSON.parse(routes),
        channels: { r: channel, r2: channel },
      }),
      identity: () => mapped(),
    }),
    undefined,
  );
});
test("Guard leaves the tenant catalog usable when the identity adapter fails", async () => {
  assert.equal(
    await prepareFluxerCatalog(context(), [room], {
      routes,
      identity: () => {
        throw Error("adapter unavailable");
      },
    }),
    undefined,
  );
});
test("Guard rejects a malformed upstream subject", async () => {
  assert.equal(
    await prepareFluxerCatalog(context(), [room], {
      routes,
      identity: () => mapped("18446744073709551616"),
    }),
    undefined,
  );
});
test("Guard detects identity replacement during the upstream check", async () => {
  let id = subject;
  const probe = await prepareFluxerCatalog(context(), [room], {
    routes,
    identity: () => ({
      subject: id,
      port: {
        canReadChannel: async () => {
          id = channel;
          return true;
        },
      },
    }),
  });
  assert.ok(probe);
  assert.equal(await probe(), undefined);
});
test("a truthy non-boolean response cannot expose a channel route", async () => {
  const verify = await prepareFluxerCatalog(context(), [room], {
    routes,
    identity: () => ({
      subject,
      port: { canReadChannel: async () => "false" as unknown as boolean },
    }),
  });
  assert.ok(verify);
  assert.equal(await verify(), undefined);
});

test("an explicit upstream denial hides only that route, uncertainty hides the entire client", async () => {
  const other = "4234567890123456789";
  let decision: unknown = false;
  const verify = await prepareFluxerCatalog(
    context(),
    [room, { ...room, id: "r2" }],
    {
      routes: JSON.stringify({
        ...JSON.parse(routes),
        channels: { r: channel, r2: other },
      }),
      identity: () => ({
        subject,
        port: {
          canReadChannel: async (b) =>
            b.roomId === "r2" ? true : (decision as boolean),
        },
      }),
    },
  );
  assert.ok(verify);
  assert.deepEqual((await verify())?.fluxerRoutes, {
    r2: "/channels/" + guild + "/" + other,
  });
  decision = undefined;
  assert.equal(await verify(), undefined);
  decision = "false";
  assert.equal(await verify(), undefined);
  decision = true;
  assert.equal(Object.keys((await verify())!.fluxerRoutes).length, 2);
});

test("the platform reader keeps the other channel only for a confirmed masked denial", async () => {
  const other = "4234567890123456789";
  let viewerChecks = 0;
  let status = 404,
    body = '{"code":"UNKNOWN_CHANNEL"}';
  const api = createServer((request, response) => {
    if (
      request.method !== "GET" ||
      request.headers.authorization !== "qa-subject"
    ) {
      response.statusCode = 401;
      return response.end();
    }
    if (request.url === "/api/v1/users/@me") {
      viewerChecks++;
      return response.end(JSON.stringify({ id: subject }));
    }
    if (request.url === "/api/v1/channels/" + other)
      return response.end(JSON.stringify({ id: other, guild_id: guild }));
    if (request.url === "/api/v1/channels/" + channel) {
      response.statusCode = status;
      return response.end(body);
    }
    response.statusCode = 500;
    response.end();
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  try {
    const address = api.address();
    assert.ok(address && typeof address !== "string");
    const bridge = localFluxerBridge({
      api: "http://127.0.0.1:" + address.port,
      org: "o",
      guild,
      channels: { r: channel, remaining: other },
      recipients: [
        { memberId: "m", accountId: "a", subject, subjectToken: "qa-subject" },
      ],
    });
    const verify = await prepareFluxerCatalog(
      context(),
      [room, { ...room, id: "remaining" }],
      bridge,
    );
    assert.ok(verify);
    assert.deepEqual((await verify())?.fluxerRoutes, {
      remaining: "/channels/" + guild + "/" + other,
    });
    assert.equal(viewerChecks, 1, "one remote identity check for both channel bindings");
    for (const malformed of [
      "",
      "not JSON",
      "null",
      '{"code":"NOT_FOUND"}',
      '{"code":"UNKNOWN_GUILD"}',
    ]) {
      body = malformed;
      assert.equal(await verify(), undefined);
    }
    body = '{"code":"UNKNOWN_CHANNEL"}';
    for (status of [401, 429, 500]) assert.equal(await verify(), undefined);
    assert.equal(viewerChecks, 9, "each new catalog revalidates the viewer");
  } finally {
    api.closeAllConnections();
    await new Promise<void>((resolve) => api.close(() => resolve()));
  }
});

test("a missing RLS row invalidates all routes on recheck after a successful remote probe", async () => {
  const second = { ...room, id: "remaining" };
  const other = "4234567890123456789";
  const bridge = {
    routes: JSON.stringify({
      ...JSON.parse(routes),
      channels: { r: channel, remaining: other },
    }),
    identity: () => mapped(),
  };
  const ctx = context();
  const visible = [room, second];
  const verify = await prepareFluxerCatalog(ctx, visible, bridge);
  assert.ok(verify);
  assert.equal(Object.keys((await verify())!.fluxerRoutes).length, 2);

  // The previous list of room IDs is still in memory, but only one row is
  // visible in the fresh tenant read. A cached grant would expose both.
  const changed = context();
  changed.c = { query: async () => ({ rowCount: 1 }) } as unknown as Ctx["c"];
  assert.equal(await prepareFluxerCatalog(changed, visible, bridge), undefined);
});
