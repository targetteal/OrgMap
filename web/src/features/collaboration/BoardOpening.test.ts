import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureContext } from "../../feature-contract";
import { beginDrawing } from "./BoardOpening";

function context(
  organizationId: string,
  api: (path: string, options: { signal: AbortSignal }) => unknown,
) {
  return { organizationId, api } as unknown as FeatureContext;
}

test("a leitura antecipada pertence à visita e uma troca cancela até respostas atrasadas", async () => {
  let start!: (signal: AbortSignal) => void;
  let finish!: (response: unknown) => void;
  const started = new Promise<AbortSignal>((resolve) => {
    start = resolve;
  });
  const late = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const first = beginDrawing(
    context("one", (path: string, { signal }: { signal: AbortSignal }) => {
      assert.equal(
        path,
        "/organizations/one/collaboration/rooms/board/drawing",
      );
      start(signal);
      return late;
    }),
    "board",
  );
  const signal = await started;
  first.cancel();
  assert(signal.aborted);
  const next = beginDrawing(
    context("two", async (path: string) => {
      assert.equal(
        path,
        "/organizations/two/collaboration/rooms/board/drawing",
      );
      return { data: { revision: "2", snapshot: "Ag==" } };
    }),
    "board",
  );
  finish({ data: { revision: "1", snapshot: "AQ==" } });
  await assert.rejects(first.result, { name: "AbortError" });
  assert.deepEqual(await next.result, {
    revision: "2",
    bytes: new Uint8Array([2]),
  });
});

test("negação antecipada não é convertida em desenho local e nova visita refaz a leitura", async () => {
  const denial = { code: "ACTION_DENIED" };
  let reads = 0;
  const c = context("org", async () => {
    if (++reads === 1) throw denial;
    return { data: { revision: "0", snapshot: null } };
  });
  const first = beginDrawing(c, "board");
  await assert.rejects(first.result, (error) => error === denial);
  assert.equal(await beginDrawing(c, "board").result, null);
  assert.equal(reads, 2);
});

test("cancelar antes de importar o cliente não dispara a consulta", async () => {
  let requests = 0;
  const opening = beginDrawing(
    context("org", () => requests++),
    "board",
  );
  opening.cancel();
  await assert.rejects(opening.result, { name: "AbortError" });
  assert.equal(requests, 0);
});
