import assert from "node:assert/strict";
import test from "node:test";
import { inlineSso } from "./inline-sso.ts";

const shell = "http://qa.orgmap.localhost:5299";
const client = "http://localhost:21990";
const start = shell + "/orgmap-oidc?state=sample";
const result = client + "/orgmap-sso-result#code=fictitious&state=sample";

function fixture(t, response = result) {
  const config = { shell, client, inline: true };
  const router = [];
  let requests = 0;
  const parent = {
    length: 1,
    frames: [{ location: new URL(response) }],
    postMessage(type, origin, [port]) {
      assert.equal(type, "orgmap:inline-sso");
      assert.equal(origin, shell);
      port.onmessage = ({ data }) => {
        if (data === "close") return port.close();
        assert.equal(data, "?state=sample");
        requests++;
        port.postMessage(0);
      };
      port.postMessage("ready");
      t.after(() => port.close());
    },
  };
  const window = Object.assign(new EventTarget(), {
    name: "orgmap-guild-12345678901234567",
  });
  const location = new URL(client + "/login");
  Object.assign(globalThis, {
    window,
    parent,
    location,
    __ORGMAP_FLUXER_CONFIG__: config,
  });
  t.after(() => {
    for (const key of [
      "window",
      "parent",
      "location",
      "__ORGMAP_FLUXER_CONFIG__",
    ])
      delete globalThis[key];
  });
  return {
    config,
    router,
    window,
    location,
    parent,
    requests: () => requests,
    run: (url = start) => inlineSso(url, "sample", (url) => router.push(url)),
  };
}

test("a single authorization goes to the original callback router", async (t) => {
  const f = fixture(t);
  assert.equal(await f.run(), true);
  assert.equal(f.requests(), 1);
  assert.deepEqual(
    f.router.map((u) => u.href),
    [client + "/auth/sso/callback?code=fictitious&state=sample"],
  );
});

test("disabled, standalone, wrong origin or ambiguous requests keep native navigation", async (t) => {
  const f = fixture(t);
  f.config.inline = false;
  assert.equal(await f.run(), false);
  f.config.inline = true;
  assert.equal(await f.run(start + "&state=other"), false);
  assert.equal(await f.run(start.replace(shell, client)), false);
  f.window.name = "";
  assert.equal(await f.run(), false);
  assert.equal(f.requests(), 0);
});

test("reject changed origin, wrong path, duplicate code and mismatched state without a second grant", async (t) => {
  for (const url of [
    result.replace(client, shell),
    result.replace("-result", "-other"),
    result + "&code=second",
    result.replace("sample", "other"),
    result + "&state=sample",
  ]) {
    await t.test("invalid result", async (child) => {
      const f = fixture(child, url);
      await assert.rejects(f.run(), /interrompido/);
      assert.equal(f.requests(), 1);
      assert.deepEqual(f.router, []);
    });
  }
});

test("leaving the document stops the pending request", async (t) => {
  const f = fixture(t);
  const pending = f.run();
  f.window.dispatchEvent(new Event("pagehide"));
  await assert.rejects(pending, /interrompido/);
  assert.equal(f.requests(), 0);
  assert.deepEqual(f.router, []);
});

test("a shell without support falls back before any authorization request", async t => {
  const f = fixture(t);
  f.parent.postMessage = (_message, _origin, [port]) => port.close();
  assert.equal(await f.run(), false);
  assert.deepEqual(f.router, []);
  assert.equal(f.requests(), 0);
});
