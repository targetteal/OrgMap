import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createReadinessHandler, supportsOrgMapLogin } from "./sso-discovery.mjs";

test("Canais requires active SSO and the exact callback for this installation", () => {
  const client = "http://localhost:21990";
  const sso = { enabled: true, redirect_uri: client + "/auth/sso/callback" };
  assert.equal(supportsOrgMapLogin({ sso }, client), true);
  for (const config of [null, {}, { enabled: true }, { ...sso, enabled: false },
    { ...sso, enabled: "true" }, { ...sso, redirect_uri: sso.redirect_uri + "?next=other" }]) {
    assert.equal(supportsOrgMapLogin({ sso: config }, client), false);
  }
  assert.equal(supportsOrgMapLogin({ sso }, "http://localhost:18780"), false);
});

const shell = "https://app.test";
const client = "http://localhost:21990";
const enabled = JSON.stringify({
  sso: { enabled: true, redirect_uri: client + "/auth/sso/callback" },
});

async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}

async function ready(url, origin = shell) {
  const response = await fetch(url + "/orgmap-ready", {
    headers: { origin, authorization: "synthetic", cookie: "fake=1" },
  });
  if (response.status !== 403) {
    assert.equal(response.headers.get("access-control-allow-origin"), shell);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  return response.status;
}

test("simultaneous probes share only public SSO configuration for two seconds per proxy", async (t) => {
  const requests = [];
  let time = 0;
  const upstream = await serve(t, (req, res) => {
    requests.push(req);
    setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(enabled), 20);
  });
  const proxy = () => serve(t, createReadinessHandler({
    shell, client, upstream, now: () => time, headers: { host: "localhost:21990" },
  }));
  const first = await proxy();
  const second = await proxy();
  assert.equal(await ready(first, "https://other.test"), 403);
  assert.equal(requests.length, 0);
  assert.deepEqual(await Promise.all([ready(first), ready(first), ready(first)]), [204, 204, 204]);
  assert.equal(requests.length, 1);
  time = 1999;
  assert.equal(await ready(first), 204);
  assert.equal(await ready(first, "https://other.test"), 403);
  assert.equal(requests.length, 1);
  assert.equal(await ready(second), 204);
  assert.equal(requests.length, 2);
  time = 2000;
  assert.equal(await ready(first), 204);
  assert.equal(requests.length, 3);
  for (const req of requests) {
    assert.equal(req.url, "/.well-known/fluxer");
    assert.equal(req.headers.host, "localhost:21990");
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.origin, undefined);
  }
});

test("unavailable or disabled SSO never populates readiness, even after a partial response timeout", async (t) => {
  let calls = 0;
  const upstream = await serve(t, (_req, res) => {
    switch (++calls) {
      case 1: return res.writeHead(200, { "content-type": "application/json" }).end("{}");
      case 2: return res.writeHead(200, { "content-type": "application/json" }).end("bad json");
      case 3: return res.writeHead(302, { location: "/.well-known/fluxer" }).end();
      case 4: return res.writeHead(200, { "content-type": "text/plain" }).end(enabled);
      case 5: return res.writeHead(200, { "content-type": "application/json" }).end(enabled + " ".repeat(1048576));
      case 6: return res.writeHead(200, { "content-type": "application/json" }).write("{");
      default: return res.writeHead(200, { "content-type": "application/json" }).end(enabled);
    }
  });
  const handler = createReadinessHandler({ shell, client, upstream, timeoutMs: 500 });
  const proxy = await serve(t, handler);
  for (const expected of [409, 503, 503, 503, 503, 503, 204, 204]) {
    assert.equal(await ready(proxy), expected);
  }
  assert.equal(calls, 7);
});
