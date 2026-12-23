import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { registerPageInvites } from "../../server/modules/collaboration/page-invites.js";
import type {
  Ctx,
  ModuleRuntime,
  TenantOptions,
} from "../../server/src/runtime.js";
import type { NotificationIntent } from "../../packages/contracts/notifications.js";
import { Failure } from "../../server/src/core.js";

test("convites de página são nominais e não ampliam a audiência da organização", async () => {
  const app = Fastify();
  const page = randomUUID(),
    org = randomUUID(),
    sender = randomUUID(),
    first = randomUUID(),
    second = randomUUID();
  const notices: NotificationIntent[] = [];
  let personal = false,
    kind = "page",
    visible = true,
    replay = false;
  const ctx = {
    org: { id: org },
    member: { member_type: "MEMBER", id: sender },
    c: {
      query: async (sql: string, params: [string, string[]]) => {
        assert.match(sql, /status='ACTIVE' AND member_type='MEMBER'/);
        assert.match(sql, /organization_id=\$1/);
        assert.equal(params[0], org);
        return {
          rowCount: params[1].filter((id) => id === first || id === second)
            .length,
        };
      },
    },
  } as unknown as Ctx;
  const core = {
    tenant: async (
      _: unknown,
      guard: TenantOptions,
      op: (ctx: Ctx) => Promise<unknown>,
    ) => {
      assert.equal(guard.mode, "write");
      if (replay) {
        assert.ok(guard.beforeReplay);
        await guard.beforeReplay(ctx, {});
        return {};
      }
      return op(ctx);
    },
    publishNotification: async (_: Ctx, intent: NotificationIntent) =>
      notices.push(intent),
  } as unknown as ModuleRuntime;
  app.setErrorHandler((err, _, reply) =>
    reply.code(err instanceof Failure ? err.status : 500).send({}),
  );
  registerPageInvites(
    app,
    core,
    "",
    (mode) => ({ mode }),
    async (_, id) => {
      assert.equal(id, page);
      if (!visible) throw new Failure(404, "RESOURCE_NOT_FOUND");
      return { kind, personal };
    },
  );
  const invite = async (memberIds: string[]) =>
    app.inject({
      url: "/rooms/" + page + "/invites",
      method: "POST",
      payload: { memberIds },
    });
  try {
    const result = await invite([first, first.toUpperCase(), second]);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), { invited: 2 });
    assert.equal(notices.length, 1);
    assert.equal(notices[0].event, "KnowledgePageInvitation");
    assert.deepEqual(notices[0].ref, { type: "collaboration-room", id: page });
    assert.deepEqual(notices[0].recipients, [
      { memberId: first, nominal: true },
      { memberId: second, nominal: true },
    ]);
    assert.ok(!notices[0].followers);
    assert.equal((await invite([first, randomUUID()])).statusCode, 404);
    assert.equal((await invite([sender])).statusCode, 400);
    assert.equal((await invite([])).statusCode, 400);
    assert.equal((await invite(Array(21).fill(first))).statusCode, 400);
    kind = "board";
    assert.equal((await invite([first])).statusCode, 403);
    kind = "page";
    personal = true;
    assert.equal((await invite([first])).statusCode, 403);
    personal = false;
    visible = false;
    assert.equal((await invite([first])).statusCode, 404);
    replay = true;
    assert.equal((await invite([first])).statusCode, 404);
    assert.equal(notices.length, 1);
  } finally {
    await app.close();
  }
});
