import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerUxMetrics } from "../../server/src/ux-metrics.js";
import { emptyHistogram } from "../../packages/contracts/ux-metrics.js";
import { counters } from "../../web/src/ux-metrics.js";

test("no sampling header or intake when disabled", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  registerUxMetrics(app, async () => {}, 0);
  app.get("/api/v1/me", async () => ({}));
  assert.equal(
    (await app.inject("/api/v1/me")).headers["x-orgmap-ux-sample"],
    undefined,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/ux-metrics",
        payload: [],
      })
    ).statusCode,
    404,
  );
});
test("private aggregate intake validates before authentication and emits no client fields", async () => {
  const app = Fastify(),
    logs: object[] = [];
  let signedIn = false;
  registerUxMetrics(
    app,
    async () => {
      if (!signedIn)
        throw Object.assign(new Error("denied"), { statusCode: 403 });
    },
    5,
    (x) => logs.push(x),
  );
  app.get("/api/v1/me", async () => ({}));
  const post = async (payload: unknown) =>
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/ux-metrics",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify(payload),
      })
    ).statusCode;
  try {
    assert.equal(
      (await app.inject("/api/v1/me")).headers["x-orgmap-ux-sample"],
      "5",
    );
    assert.equal(await post(emptyHistogram()), 403);
    signedIn = true;
    assert.equal(await post({ url: "/secret" }), 400);
    for (const v of [-1, 1.5, 10001, "name", null]) {
      const invalid: unknown[][] = emptyHistogram();
      invalid[0][0] = v;
      assert.equal(await post(invalid), 400);
    }
    const c = counters();
    c.record("workspaceCover", 250);
    c.record("workspaceCover", 251);
    const data = c.take();
    assert.deepEqual(data?.[0], [0, 1, 1, 0, 0, 0]);
    assert.equal(c.take(), undefined);
    assert.equal(await post(data), 204);
    assert.equal(await post(data), 204);
    assert.equal(logs.length, 0);
  } finally {
    await app.close();
  }
  assert.equal(logs.length, 1);
  assert.deepEqual((logs[0] as any).metrics.workspaceCover, [0, 2, 2, 0, 0, 0]);
});
