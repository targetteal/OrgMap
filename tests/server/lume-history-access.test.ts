import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import Fastify from "fastify";
import { Failure } from "../../server/src/core.js";
import type { Ctx, ModuleRuntime } from "../../server/src/runtime.js";
import { lumeLocal } from "../../server/integration/lume-local.js";
import {
  LumeHistory,
  privateScope,
  type SavedTurn,
} from "../../server/modules/lume/history.js";
import {
  historyReader,
  TurnReservations,
} from "../../server/modules/lume/history-access.js";

function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((ok) => {
    resolve = ok;
  });
  return { promise, resolve };
}

const secret: SavedTurn = {
  question: "privado",
  answer: "privado",
  context: "privado",
  done: true,
  at: "2026-12-16T00:00:00Z",
};
test("GET history rechecks selected card, sources and preview targets once and redacts entire turns including titles", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const ctx = {
    org: { id: "org" },
    account: { id: "user" },
    member: { id: "member" },
  } as Ctx;
  let reads = 0;
  const core = {
    isGuest: () => false,
    registerGuestAccessAdapter: () => {},
    tenant: async (
      _request: unknown,
      options: { authorize: (context: Ctx) => boolean },
      read: (context: Ctx) => unknown,
    ) => {
      assert.equal(options.authorize(ctx), true);
      return { data: await read(ctx) };
    },
    foundationStructure: () => ({
      structureForest: async () => {
        reads++;
        return {
          roles: [{ id: "visible-role" }],
          circles: [{ id: "visible-circle" }],
        };
      },
    }),
  } as unknown as ModuleRuntime;
  const messages = [
    {
      ...secret,
      sources: [{ id: "private-role", name: "privado", version: 1 }],
    },
    {
      ...secret,
      draft: { roleId: "private-role", circleId: "visible-circle" },
    },
    {
      ...secret,
      draft: { roleId: "visible-role", circleId: "private-circle" },
    },
    { ...secret, tensionDraft: { circleId: "private-circle" } },
    { ...secret, selection: "private-role" },
    { ...secret, sources: [{ id: "visible-role" }, { id: "private-role" }] },
    {
      question: "visível",
      answer: "ok",
      context: "mapa",
      done: true as const,
      at: secret.at,
      draft: {
        roleId: "visible-circle",
        circleId: "visible-circle",
        targetId: "future-role",
      },
    },
  ];
  t.mock.method(LumeHistory.prototype, "load", async (key: string) => {
    assert.equal(key, privateScope(ctx));
    return {
      chats: [
        {
          id: "session",
          version: 7,
          updated: secret.at,
          messages: structuredClone(messages),
        },
      ],
    };
  });
  await lumeLocal("", ["org"])(app, core);
  const res = await app.inject({
    method: "GET",
    url: "/api/v1/organizations/org/lume/history",
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(reads, 1);
  assert.ok(!res.body.includes("privado") && !res.body.includes("private-"));
  const { items, current } = res.json().data;
  assert.equal(items[0].title, "Fonte indisponível");
  assert.equal(current.messages.length, 7);
  assert.equal(current.messages.filter((m: SavedTurn) => m.hidden).length, 6);
  assert.equal(current.messages.at(-1).draft.targetId, "future-role");
});

test("checks linked proposal, tension and meeting once per reference, and handles revoked access without disclosing details", async () => {
  let cards = 0,
    calls = 0;
  const check = historyReader(
    async () => {
      cards++;
      return new Set(["c", "r"]);
    },
    async (ref) => {
      calls++;
      if (ref.kind === "proposal") throw new Failure(404, "RESOURCE_NOT_FOUND");
      if (ref.kind === "meeting") throw new Failure(403, "ACTION_DENIED");
      return ref.id === "ok";
    },
  );
  assert.equal((await check(secret)).hidden, undefined);
  assert.equal(
    (await check({ ...secret, contributionDraft: { meetingId: "m" } })).hidden,
    true,
  );
  assert.equal(cards, 0);
  const draft = {
    roleId: "r",
    circleId: "c",
    tension: { id: "ok" },
    tensionId: "ok",
  };
  assert.equal((await check({ ...secret, draft })).hidden, undefined);
  assert.equal(
    (await check({ ...secret, draft: { ...draft, proposalId: "p" } })).hidden,
    true,
  );
  assert.equal(
    (await check({ ...secret, draft: { ...draft, tension: { id: "denied" } } }))
      .hidden,
    true,
  );
  assert.equal(
    (await check({ ...secret, record: { kind: "proposal", id: "p" } })).hidden,
    true,
  );
  assert.equal(cards, 1);
  assert.equal(calls, 4);
});

test("Fastify reserves a turn before async version read and through the first delta, then releases it on success or failure", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const reservations = new TurnReservations();
  const versionRead = barrier(),
    start = barrier(),
    beforeText = barrier(),
    release = barrier();
  let version = 0,
    modelCalls = 0,
    loads = 0;
  app.setErrorHandler((error, _request, reply) =>
    reply
      .status(error instanceof Failure ? error.status : 500)
      .send({ error: "failed" }),
  );
  app.post("/turn", async (request, reply) =>
    reservations.run("scope:session", async () => {
      loads++;
      versionRead.resolve();
      await start.promise;
      if ((request.body as { version: number }).version !== version)
        throw new Failure(409, "STATE_CONFLICT");
      async function* stream() {
        modelCalls++;
        beforeText.resolve();
        await release.promise;
        version++;
        yield "confirmed";
      }
      await reply.send(Readable.from(stream()));
    }),
  );
  const send = (version = 0) =>
    app
      .inject({ method: "POST", url: "/turn", payload: { version } })
      .then((result) => result.statusCode);
  const first = send();
  await versionRead.promise;
  assert.equal(await send(), 409);
  assert.equal(loads, 1);
  start.resolve();
  await beforeText.promise;
  assert.equal(await send(), 409);
  assert.equal(modelCalls, 1);
  release.resolve();
  assert.equal(await first, 200);
  assert.equal(await send(), 409);
  assert.equal(await send(1), 200);
  assert.equal(modelCalls, 2);
});
