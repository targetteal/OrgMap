import assert from "node:assert/strict";
import test from "node:test";
import { readCitations } from "./PageCitations";

test("discard a private source revoked while a later batch is in flight", async () => {
  let calls = 0;
  const get = async <T>(url: string) => {
    calls++;
    const params = new URL(url, "https://example.invalid").searchParams;
    if (params.get("known") === "current")
      return { revision: "current", unchanged: true } as T;
    if (params.has("after")) return { sources: [] } as T;
    return {
      revision: calls === 1 ? "old" : "current",
      sources: calls === 1 ? [{ id: "private" }] : [],
      after: "cursor",
    } as T;
  };
  const signal = new AbortController().signal;
  const result = await readCitations(get, "target", signal);
  assert.deepEqual(result.sources, []);
  assert.equal(result.revision, "current");
  const before = calls;
  assert.equal(await readCitations(get, "target", signal, result), result);
  assert.equal(calls, before + 1);
});

test("reject an older answer even if the transport ignores cancellation", async () => {
  const controller = new AbortController();
  const get = async <T>() => {
    controller.abort();
    return { revision: "old", sources: [{ id: "private" }] } as T;
  };
  await assert.rejects(readCitations(get, "target", controller.signal), {
    name: "AbortError",
  });
});

test("stop at a bounded retry limit when authorization keeps changing", async () => {
  let calls = 0;
  const get = async <T>() => ({ revision: String(++calls), sources: [{ id: "stale" }] }) as T;
  await assert.rejects(
    readCitations(get, "target", new AbortController().signal),
    /changed repeatedly/,
  );
  assert.equal(calls, 3);
});
