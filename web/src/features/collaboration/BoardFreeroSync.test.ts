import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { encode } from "./model";
import {
  drawingService,
  deniedDrawing,
  matchesSavedBoard,
  syncDrawing,
  type Drawing,
  type DrawingService,
} from "./BoardFreeroSync";
import type { FeatureContext } from "../../feature-contract";

test("o primeiro desenho concorrente vence sem receber a projeção da outra sessão", async () => {
  const methods: string[] = [];
  const sourceRevision = "a".repeat(64);
  const api = drawingService(
    {
      organizationId: "org",
      async api(path: string, opts: { method?: string; body?: unknown }) {
        assert.equal(
          path,
          "/organizations/org/collaboration/rooms/room/drawing",
        );
        methods.push(opts.method ?? "GET");
        if (opts.method === "POST") {
          assert.deepEqual(opts.body, { revision: "0", update: "AQI=", sourceRevision });
          throw { code: "VERSION_CONFLICT" };
        }
        return { data: { revision: "1", snapshot: "AwQ=" } };
      },
    } as unknown as FeatureContext,
    "room",
  );
  const winner = await api.create(
    new Uint8Array([1, 2]),
    sourceRevision,
    new AbortController().signal,
  );
  assert.deepEqual(methods, ["POST", "GET"]);
  assert.deepEqual(winner, { revision: "1", bytes: new Uint8Array([3, 4]) });
});

test("perda de acesso e falha de rede seguem caminhos diferentes", async () => {
  for (const code of ["RESOURCE_NOT_FOUND", "ACTION_DENIED", "UNAUTHENTICATED"])
    assert(deniedDrawing({ code }));
  for (const code of ["NETWORK_ERROR", "VERSION_CONFLICT"])
    assert(!deniedDrawing({ code }));
});

test("primeira criação detecta exclusão ainda não recebida e não altera a sala", () => {
  const live = new Y.Doc();
  const saved = new Y.Doc();
  live.getMap("cards").set("n", "Nota");
  Y.applyUpdate(saved, Y.encodeStateAsUpdate(live));
  const matches = () =>
    matchesSavedBoard(live, [encode(Y.encodeStateAsUpdate(saved))]);
  assert.ok(matches());
  saved.getMap("cards").delete("n");
  assert.deepEqual(Y.encodeStateVector(saved), Y.encodeStateVector(live));
  assert.ok(!matches());
  assert.equal(live.getMap("cards").get("n"), "Nota");
  Y.applyUpdate(live, Y.encodeStateAsUpdate(saved));
  assert.ok(matches());
  live.getMap("cards").set("draft", "Pendente");
  assert.ok(!matches());
  saved.destroy();
  live.destroy();
});

test("um aviso acorda o GET condicional e mantém a consulta de segurança", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const initial = { revision: "1", bytes: new Uint8Array([1]) };
  const next = { revision: "2", bytes: new Uint8Array([2]) };
  const reads: (string | undefined)[] = [];
  const updates: unknown[] = [];
  let release!: (drawing?: Drawing) => void;
  let revoked = false;
  const api = {
    read(_signal: AbortSignal, revision?: string) {
      reads.push(revision);
      if (reads.length === 1)
        return new Promise<Drawing | undefined>((resolve) => { release = resolve; });
      if (reads.length === 2) return Promise.resolve(next);
      return Promise.reject({ code: "RESOURCE_NOT_FOUND" });
    },
    journal: () => ({ restore: async () => [], close: () => {} }),
  } as unknown as DrawingService;
  const port = {
    onmessage: (_event: { data: unknown }) => {},
    postMessage: (data: unknown) => updates.push(data),
    close: () => {},
  };
  const stop = syncDrawing(api, initial, port as unknown as MessagePort,
    () => {}, () => { revoked = true; });
  await Promise.resolve();
  await Promise.resolve();
  port.onmessage({ data: { type: "connected" } });
  stop.wake();
  stop.wake();
  t.mock.timers.tick(0);
  assert.deepEqual(reads, ["1"]);

  // A second commit may arrive while the first GET is already in flight.
  stop.wake();
  release();
  await Promise.resolve();
  t.mock.timers.tick(0);
  await Promise.resolve();
  assert.deepEqual(reads, ["1", "1"]);
  assert.deepEqual(updates, [{ type: "update", bytes: next.bytes }]);

  t.mock.timers.tick(1499);
  assert.equal(reads.length, 2);
  t.mock.timers.tick(1);
  await Promise.resolve();
  assert.deepEqual(reads, ["1", "1", "2"]);
  assert.equal(revoked, true);
  stop.wake();
  t.mock.timers.tick(1500);
  assert.equal(reads.length, 3);
});
