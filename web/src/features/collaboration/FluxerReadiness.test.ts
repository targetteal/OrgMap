import test from "node:test";
import assert from "node:assert/strict";
import { checkReadiness, readinessSlot } from "./FluxerReadiness";
import { resumeCatalog } from "./FluxerSession";
import type { FeatureContext } from "../../feature-contract";

test("intent is consumed once and never shared across origins or after expiry", async t => {
  let calls = 0;
  const slot = readinessSlot(async () => { calls++; return "ready"; });
  const signal = new AbortController().signal;
  slot.warm("https://a");
  slot.warm("https://a");
  await slot.consume("https://a", signal);
  assert.equal(calls, 1);
  await slot.consume("https://a", signal);
  assert.equal(calls, 2);
  slot.warm("https://a");
  await slot.consume("https://b", signal);
  assert.equal(calls, 4);
  slot.warm("https://b");
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 5000);
  await slot.consume("https://b", signal);
  assert.equal(calls, 6);
});

test("a failed speculative probe cannot block entry, carry cookies or follow redirects", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(url.href, "https://chat.example/orgmap-ready");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.referrerPolicy, "no-referrer");
    return new Response(null, { status: ++calls === 1 ? 503 : 204 });
  });
  const slot = readinessSlot(checkReadiness);
  slot.warm("https://chat.example");
  assert.equal(await slot.consume("https://chat.example", new AbortController().signal), "ready");
  assert.equal(calls, 2);
});

test("a cancelled return or another account cannot start remote provisioning", async () => {
  for (const changed of [true, false]) {
    const calls: string[] = [];
    const abort = new AbortController();
    const context = { session: { account: { id: "me" } }, organizationId: "org",
      bootstrap: { membership: { id: "member" } }, api: async (path: string) => {
        calls.push(path);
        if (!changed) abort.abort();
        return { data: { account: { id: changed ? "other" : "me" },
          organizations: [{ id: "org", memberId: "member" }] } };
      } } as unknown as FeatureContext;
    const result = resumeCatalog(context, abort.signal);
    if (changed) assert.equal(await result, undefined);
    else await assert.rejects(result, { name: "AbortError" });
    assert.deepEqual(calls, ["/me"]);
  }
});
