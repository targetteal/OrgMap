import assert from "node:assert/strict";
import test from "node:test";
import Fastify, { type FastifyRequest } from "fastify";
import { registerLive } from "../../server/modules/collaboration/live.js";
import type {
  Ctx,
  ModuleRuntime,
  TenantOptions,
} from "../../server/src/runtime.js";

test(
  "SSE distinguishes membership changes from document reads, even during authorization",
  { timeout: 8000 },
  async () => {
    const app = Fastify();
    const params = {
      organizationId: "studio",
      roomId: "11111111-1111-4111-8111-111111111111",
    };
    const req = { params } as FastifyRequest;
    let revoked = false;
    let gate: Promise<void> | undefined;
    let checks = 0;
    const core = {
      async tenant(
        request: FastifyRequest,
        _: unknown,
        work: (ctx: Ctx) => Promise<unknown>,
      ) {
        return {
          data: await work({
            member: { id: request.headers["x-member"] },
          } as Ctx),
        };
      },
    } as unknown as ModuleRuntime;
    const wake = registerLive(
      app,
      core,
      "/:organizationId",
      () => ({ mode: "read" }) as TenantOptions,
      async (ctx) => {
        if (ctx.member.id === "a") {
          checks++;
          await gate;
          if (revoked) throw Error("access revoked");
        }
        return { kind: "board" };
      },
    );
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const stop = new AbortController();
    const timeout = setTimeout(() => stop.abort(), 5500);
    async function open(member: string) {
      const response = await fetch(
        address + "/studio/rooms/" + params.roomId + "/live",
        {
          headers: { "x-member": member, connection: "close" },
          signal: stop.signal,
        },
      );
      assert.equal(response.status, 200);
      const reader = response.body!.getReader();
      let buffer = "";
      const next = async () => {
        for (;;) {
          const boundary = buffer.indexOf("\n\n");
          if (boundary === -1) {
            const chunk = await reader.read();
            if (chunk.done) return null;
            buffer += new TextDecoder().decode(chunk.value);
            continue;
          }
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (frame.startsWith("data: ")) return JSON.parse(frame.slice(6));
        }
      };
      return { next, close: () => reader.cancel() };
    }
    try {
      const a = await open("a");
      assert.deepEqual(await a.next(), {
        full: true,
        online: 1,
        members: ["a"],
      });
      const b = await open("b");
      assert.deepEqual(await b.next(), {
        full: true,
        online: 2,
        members: ["a", "b"],
      });
      assert.deepEqual(await a.next(), {
        full: false,
        online: 2,
        members: ["a", "b"],
        presenceOnly: true,
      });
      await b.close();
      assert.deepEqual(await a.next(), {
        full: false,
        online: 1,
        members: ["a"],
        presenceOnly: true,
      });
      let release!: () => void;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      wake(req);
      wake(req);
      const replacement = await open("b");
      await replacement.next();
      release();
      for (let i = 0; i < 2; i++)
        assert.deepEqual(await a.next(), {
          full: false,
          online: 2,
          members: ["a", "b"],
        });
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      wake(req);
      wake(req, true);
      wake(req);
      release();
      assert.equal((await a.next()).full, false);
      assert.equal((await a.next()).full, true);
      const before = checks;
      revoked = true;
      await replacement.close();
      assert.equal(await a.next(), null);
      assert.ok(
        checks > before,
        "departures must reauthorize the remaining member",
      );
    } finally {
      clearTimeout(timeout);
      stop.abort();
      app.server.closeAllConnections();
      await app.close();
    }
  },
);
