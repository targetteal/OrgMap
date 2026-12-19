import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createEdgeProxy } from "./edge-proxy.mjs";

test("edge-proxy injects runtime origins, rewrites CSP frame-ancestors, and rewrites sso/start to /orgmap-oidc", async () => {
  const upstream = http.createServer((req, res) => {
    if (req.url === "/.well-known/fluxer") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          sso: {
            enabled: true,
            redirect_uri: "https://chat.orgmap.test/auth/sso/callback",
          },
        }),
      );
    }
    if (req.method === "POST" && req.url === "/api/v1/auth/sso/start") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          authorization_url:
            "https://app.orgmap.test/api/v1/fluxer-oidc/authorize?response_type=code&state=abc12345&nonce=xyz12345",
          state: "abc12345",
        }),
      );
    }
    if (req.url === "/channels/123/456") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
        "x-frame-options": "DENY",
      });
      return res.end('<!doctype html><html><head><title>Fluxer</title></head><body><div id="root"></div></body></html>');
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const upPort = upstream.address().port;

  const proxy = createEdgeProxy({
    ORGMAP_PUBLIC_URL: "https://app.orgmap.test",
    ORGMAP_FLUXER_PUBLIC_URL: "https://chat.orgmap.test",
    ORGMAP_FLUXER_UPSTREAM_URL: `http://127.0.0.1:${upPort}`,
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const port = proxy.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. /healthz
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, "ok");

    // 2. /orgmap-runtime.js
    const rt = await fetch(`${base}/orgmap-runtime.js`);
    assert.equal(rt.status, 200);
    const rtJs = await rt.text();
    assert.match(rtJs, /shell:"https:\/\/app\.orgmap\.test"/);
    assert.match(rtJs, /client:"https:\/\/chat\.orgmap\.test"/);

    // 3. /orgmap-ready
    const readyDenied = await fetch(`${base}/orgmap-ready`, { headers: { origin: "https://evil.test" } });
    assert.equal(readyDenied.status, 403);
    const readyOk = await fetch(`${base}/orgmap-ready`, { headers: { origin: "https://app.orgmap.test" } });
    assert.equal(readyOk.status, 204);

    // 4. HTML frame-ancestors & runtime script injection
    const htmlRes = await fetch(`${base}/channels/123/456`);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get("x-frame-options"), null);
    assert.match(htmlRes.headers.get("content-security-policy") ?? "", /frame-ancestors https:\/\/app\.orgmap\.test/);
    const html = await htmlRes.text();
    assert.match(html, /src="\/orgmap-runtime\.js"/);
    assert.match(html, /href="\/orgmap-mare\.css"/);

    // 5. POST /api/v1/auth/sso/start rewrites authorize URL to shell /orgmap-oidc
    const ssoRes = await fetch(`${base}/api/v1/auth/sso/start`, {
      method: "POST",
      headers: {
        origin: "https://chat.orgmap.test",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(ssoRes.status, 200);
    const sso = await ssoRes.json();
    assert.equal(
      sso.authorization_url,
      "https://app.orgmap.test/orgmap-oidc?response_type=code&state=abc12345&nonce=xyz12345",
    );
  } finally {
    proxy.closeAllConnections();
    upstream.closeAllConnections();
    await new Promise((r) => proxy.close(r));
    await new Promise((r) => upstream.close(r));
  }
});
