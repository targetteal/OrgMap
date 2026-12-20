import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync } from "node:zlib";
import { createEdgeProxy, negotiateEncoding } from "./edge-proxy.mjs";

test("edge-proxy injects runtime origins, rewrites CSP frame-ancestors, and rewrites sso/start to /orgmap-oidc", async () => {
  const probes = [];
  const upstream = http.createServer((req, res) => {
    if (req.url === "/.well-known/fluxer") {
      probes.push(req.headers);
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
    assert.equal(readyOk.headers.get("cache-control"), "no-store");
    const again = await fetch(base + "/orgmap-ready", {
      headers: { origin: "https://app.orgmap.test" },
    });
    assert.equal(again.status, 204);
    assert.equal(probes.length, 1);
    assert.equal(probes[0]["x-forwarded-proto"], "https");
    assert.equal(probes[0]["x-forwarded-host"], "chat.orgmap.test");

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

test("edge-proxy enforces channel history permission on /api/v1/attachments/refresh-urls when ORGMAP_FLUXER_PROTECTED_ATTACHMENTS=1", async () => {
  const allowedChannel = "111111111111111111";
  const deniedChannel = "222222222222222222";
  let refreshForwarded = 0;
  let lastForwardHeaders = {};

  const upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (req.url === `/api/v1/channels/${allowedChannel}/messages?limit=1`) {
      lastForwardHeaders = req.headers;
      const ok = req.headers.authorization === "token-alice";
      res.writeHead(ok ? 200 : 403, { "content-type": "application/json" });
      return res.end(JSON.stringify(ok ? [] : { code: "MISSING_ACCESS" }));
    }
    if (req.url === `/api/v1/channels/${deniedChannel}/messages?limit=1`) {
      res.writeHead(403, { "content-type": "application/json" });
      return res.end(JSON.stringify({ code: "MISSING_ACCESS" }));
    }
    if (req.method === "POST" && req.url === "/api/v1/attachments/refresh-urls") {
      refreshForwarded++;
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ refreshed_urls: parsed.attachment_urls.map((u) => ({ original: u, refreshed: u + "?ex=999" })) }));
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const upPort = upstream.address().port;

  const proxy = createEdgeProxy({
    ORGMAP_PUBLIC_URL: "https://app.orgmap.test",
    ORGMAP_FLUXER_PUBLIC_URL: "https://chat.orgmap.test",
    ORGMAP_FLUXER_UPSTREAM_URL: `http://127.0.0.1:${upPort}`,
    ORGMAP_FLUXER_PROTECTED_ATTACHMENTS: "1",
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${proxy.address().port}`;

  try {
    // 1. Authorized member refreshing attachment in allowedChannel -> 200
    const okRes = await fetch(`${base}/api/v1/attachments/refresh-urls`, {
      method: "POST",
      headers: { authorization: "token-alice", "content-type": "application/json" },
      body: JSON.stringify({
        attachment_urls: [`https://chat.orgmap.test/media/attachments/${allowedChannel}/333333333333333333/doc.pdf`],
      }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(refreshForwarded, 1);
    assert.equal(lastForwardHeaders["x-forwarded-proto"], "https");
    assert.equal(lastForwardHeaders["x-forwarded-host"], "chat.orgmap.test");

    // 2. Unauthorized caller (token-bob) -> 404 and upstream refresh never called
    const deniedUser = await fetch(`${base}/api/v1/attachments/refresh-urls`, {
      method: "POST",
      headers: { authorization: "token-bob", "content-type": "application/json" },
      body: JSON.stringify({
        attachment_urls: [`https://chat.orgmap.test/media/attachments/${allowedChannel}/333333333333333333/doc.pdf`],
      }),
    });
    assert.equal(deniedUser.status, 404);
    assert.equal(refreshForwarded, 1);

    // 3. Mixed batch containing 1 allowed + 1 private/denied channel -> 404
    const mixedBatch = await fetch(`${base}/api/v1/attachments/refresh-urls`, {
      method: "POST",
      headers: { authorization: "token-alice", "content-type": "application/json" },
      body: JSON.stringify({
        attachment_urls: [
          `https://chat.orgmap.test/media/attachments/${allowedChannel}/333333333333333333/doc.pdf`,
          `https://chat.orgmap.test/media/attachments/${deniedChannel}/444444444444444444/secret.pdf`,
        ],
      }),
    });
    assert.equal(mixedBatch.status, 404);
    assert.equal(refreshForwarded, 1);

    // 4. Foreign origin URL -> 404
    const foreignOrigin = await fetch(`${base}/api/v1/attachments/refresh-urls`, {
      method: "POST",
      headers: { authorization: "token-alice", "content-type": "application/json" },
      body: JSON.stringify({
        attachment_urls: [`https://evil.test/media/attachments/${allowedChannel}/333333333333333333/doc.pdf`],
      }),
    });
    assert.equal(foreignOrigin.status, 404);
    assert.equal(refreshForwarded, 1);
  } finally {
    proxy.closeAllConnections();
    upstream.closeAllConnections();
    await new Promise((r) => proxy.close(r));
    await new Promise((r) => upstream.close(r));
  }
});

function rawRequest(url, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

test("edge-proxy Accept-Encoding negotiation handles q=0, wildcard, identity and tie-breaking", () => {
  const both = { br: true, gzip: true };
  const brOnly = { br: true, gzip: false };
  const gzipOnly = { br: false, gzip: true };
  const none = { br: false, gzip: false };
  const cases = [
    [undefined, both, "identity"],
    ["", both, "identity"],
    ["br, gzip", both, "br"],
    ["gzip, br", both, "br"],
    ["gzip;q=0.9, br;q=0.5", both, "gzip"],
    ["br;q=0.5, gzip;q=0.5", both, "br"],
    ["br;q=0, gzip", both, "gzip"],
    ["br;q=0, *;q=1", both, "gzip"],
    ["br;q=0, *;q=1", brOnly, "identity"],
    ["*", both, "br"],
    ["*", gzipOnly, "gzip"],
    ["gzip", brOnly, "identity"],
    ["gzip", gzipOnly, "gzip"],
    ["BR;Q=0, GZIP;Q=0.4", both, "gzip"],
    ["identity", both, "identity"],
    ["identity;q=1, br;q=0.3", both, "identity"],
    ["identity;q=0, br", brOnly, "br"],
    ["identity;q=0, br", none, null],
    ["*;q=0", both, null],
    ["*;q=0, br", brOnly, "br"],
    ["gzip;q=0, *;q=1", gzipOnly, "identity"],
  ];
  for (const [header, available, expected] of cases) {
    assert.equal(
      negotiateEncoding(header, available),
      expected,
      `Accept-Encoding: ${String(header)} available=${JSON.stringify(available)}`,
    );
  }
});

test("edge-proxy serves pre-compressed static js/css/wasm with negotiation and identity fallback", async () => {
  const fixture = mkdtempSync(join(tmpdir(), "orgmap-fluxer-edge-"));
  const dist = join(fixture, "dist");
  const assets = join(dist, "assets");
  mkdirSync(assets, { recursive: true });
  writeFileSync(
    join(dist, "index.html"),
    '<!doctype html><html><head><title>Fixture</title></head><body><div id="root"></div></body></html>',
  );

  const jsSource = "export const fictional = true;\n" + "console.log('cache me');\n".repeat(200);
  const jsBuf = Buffer.from(jsSource);
  const jsBr = brotliCompressSync(jsBuf);
  const jsGz = gzipSync(jsBuf);
  writeFileSync(join(assets, "app.js"), jsBuf);
  writeFileSync(join(assets, "app.js.br"), jsBr);
  writeFileSync(join(assets, "app.js.gz"), jsGz);

  const cssSource = ".fixture-root{display:flex;}\n".repeat(100);
  const cssBuf = Buffer.from(cssSource);
  const cssBr = brotliCompressSync(cssBuf);
  writeFileSync(join(assets, "style.css"), cssBuf);
  writeFileSync(join(assets, "style.css.br"), cssBr);

  const wasmBuf = Buffer.from(Array.from({ length: 512 }, (_, i) => i % 251));
  const wasmGz = gzipSync(wasmBuf);
  writeFileSync(join(assets, "module.wasm"), wasmBuf);
  writeFileSync(join(assets, "module.wasm.gz"), wasmGz);

  const plainSource = "export const uncompressed = true;\n";
  writeFileSync(join(assets, "plain.js"), plainSource);

  const pngBuf = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  writeFileSync(join(assets, "logo.png"), pngBuf);
  writeFileSync(join(assets, "logo.png.br"), brotliCompressSync(Buffer.from("must not be served")));

  const jsonSource = JSON.stringify({ fictional: true });
  writeFileSync(join(assets, "state.json"), jsonSource);
  writeFileSync(join(assets, "state.json.gz"), gzipSync(Buffer.from("must not be served")));

  let upstreamAcceptEncoding = null;
  const privateBody = "export const privateThing = 42;";
  const upstream = http.createServer((req, res) => {
    if (req.url === "/media/private.js") {
      upstreamAcceptEncoding = req.headers["accept-encoding"];
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "private, no-store",
      });
      return res.end(privateBody);
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  const upPort = upstream.address().port;

  const proxy = createEdgeProxy({
    ORGMAP_PUBLIC_URL: "https://app.orgmap.test",
    ORGMAP_FLUXER_PUBLIC_URL: "https://chat.orgmap.test",
    ORGMAP_FLUXER_UPSTREAM_URL: `http://127.0.0.1:${upPort}`,
    ORGMAP_FLUXER_FORK_DIST: dist,
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${proxy.address().port}`;

  try {
    // br preferred when both compressed variants exist and are acceptable.
    const br = await rawRequest(`${base}/assets/app.js`, { headers: { "accept-encoding": "br, gzip" } });
    assert.equal(br.status, 200);
    assert.equal(br.headers["content-encoding"], "br");
    assert.equal(br.headers.vary, "Accept-Encoding");
    assert.equal(br.headers["content-type"], "text/javascript; charset=utf-8");
    assert.equal(br.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(br.headers["x-orgmap-fluxer"], "fork");
    assert.equal(Number(br.headers["content-length"]), jsBr.length);
    assert.equal(brotliDecompressSync(br.body).toString("utf8"), jsSource);

    // q-values pick gzip over br; explicit br;q=0 also sticks to gzip.
    const qGzip = await rawRequest(`${base}/assets/app.js`, {
      headers: { "accept-encoding": "gzip;q=0.9, br;q=0.5" },
    });
    assert.equal(qGzip.headers["content-encoding"], "gzip");
    assert.equal(gunzipSync(qGzip.body).toString("utf8"), jsSource);
    const brRejected = await rawRequest(`${base}/assets/app.js`, {
      headers: { "accept-encoding": "br;q=0, gzip" },
    });
    assert.equal(brRejected.headers["content-encoding"], "gzip");
    assert.equal(gunzipSync(brRejected.body).toString("utf8"), jsSource);

    // Wildcard accepts br when available.
    const wildcardBr = await rawRequest(`${base}/assets/app.js`, { headers: { "accept-encoding": "*" } });
    assert.equal(wildcardBr.headers["content-encoding"], "br");
    assert.equal(brotliDecompressSync(wildcardBr.body).toString("utf8"), jsSource);

    // css with only .br: br is used; gzip-only client falls back to identity.
    const cssBrRes = await rawRequest(`${base}/assets/style.css`, {
      headers: { "accept-encoding": "br, gzip" },
    });
    assert.equal(cssBrRes.headers["content-encoding"], "br");
    assert.equal(brotliDecompressSync(cssBrRes.body).toString("utf8"), cssSource);
    const cssGzipOnly = await rawRequest(`${base}/assets/style.css`, {
      headers: { "accept-encoding": "gzip" },
    });
    assert.equal(cssGzipOnly.status, 200);
    assert.equal(cssGzipOnly.headers["content-encoding"], undefined);
    assert.equal(cssGzipOnly.headers.vary, "Accept-Encoding");
    assert.equal(cssGzipOnly.body.toString("utf8"), cssSource);

    // wasm with only .gz: wildcard and br;q=0 + wildcard pick gzip.
    const wildcardWasm = await rawRequest(`${base}/assets/module.wasm`, {
      headers: { "accept-encoding": "*" },
    });
    assert.equal(wildcardWasm.headers["content-encoding"], "gzip");
    assert.equal(wildcardWasm.headers["content-type"], "application/wasm");
    assert.equal(Number(wildcardWasm.headers["content-length"]), wasmGz.length);
    assert.deepEqual(gunzipSync(wildcardWasm.body), wasmBuf);
    const brZeroWasm = await rawRequest(`${base}/assets/module.wasm`, {
      headers: { "accept-encoding": "br;q=0, *;q=1" },
    });
    assert.equal(brZeroWasm.headers["content-encoding"], "gzip");
    assert.deepEqual(gunzipSync(brZeroWasm.body), wasmBuf);

    // Identity stays uncompressed, with Vary, both explicit and without header.
    for (const headers of [{ "accept-encoding": "identity" }, {}]) {
      const identity = await rawRequest(`${base}/assets/app.js`, { headers });
      assert.equal(identity.status, 200);
      assert.equal(identity.headers["content-encoding"], undefined);
      assert.equal(identity.headers.vary, "Accept-Encoding");
      assert.equal(identity.body.toString("utf8"), jsSource);
    }

    // No compressed sibling -> identity fallback even when br/gzip requested.
    const noVariant = await rawRequest(`${base}/assets/plain.js`, {
      headers: { "accept-encoding": "br, gzip" },
    });
    assert.equal(noVariant.status, 200);
    assert.equal(noVariant.headers["content-encoding"], undefined);
    assert.equal(noVariant.headers.vary, "Accept-Encoding");
    assert.equal(noVariant.body.toString("utf8"), plainSource);

    // identity;q=0 without an acceptable compressed variant -> 406.
    const notAcceptable = await rawRequest(`${base}/assets/plain.js`, {
      headers: { "accept-encoding": "identity;q=0, br" },
    });
    assert.equal(notAcceptable.status, 406);
    assert.equal(notAcceptable.headers.vary, "Accept-Encoding");

    // Non js/css/wasm static files never use sidecar compressed files.
    const png = await rawRequest(`${base}/assets/logo.png`, {
      headers: { "accept-encoding": "br, gzip" },
    });
    assert.equal(png.status, 200);
    assert.equal(png.headers["content-encoding"], undefined);
    assert.equal(png.headers.vary, undefined);
    assert.deepEqual(png.body, pngBuf);
    const json = await rawRequest(`${base}/assets/state.json`, {
      headers: { "accept-encoding": "gzip, br" },
    });
    assert.equal(json.status, 200);
    assert.equal(json.headers["content-encoding"], undefined);
    assert.equal(json.headers.vary, undefined);
    assert.equal(json.body.toString("utf8"), jsonSource);

    // HEAD reports compressed representation headers without a body.
    const head = await rawRequest(`${base}/assets/app.js`, {
      method: "HEAD",
      headers: { "accept-encoding": "br" },
    });
    assert.equal(head.status, 200);
    assert.equal(head.headers["content-encoding"], "br");
    assert.equal(Number(head.headers["content-length"]), jsBr.length);
    assert.equal(head.body.length, 0);

    // Proxied private content stays identity/no-store and never gets compressed.
    const priv = await rawRequest(`${base}/media/private.js`, {
      headers: { "accept-encoding": "br, gzip" },
    });
    assert.equal(priv.status, 200);
    assert.equal(upstreamAcceptEncoding, "identity");
    assert.equal(priv.headers["content-encoding"], undefined);
    assert.equal(priv.headers.vary, undefined);
    assert.equal(priv.body.toString("utf8"), privateBody);
  } finally {
    proxy.closeAllConnections();
    upstream.closeAllConnections();
    await new Promise((r) => proxy.close(r));
    await new Promise((r) => upstream.close(r));
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("single boot requires an explicit local pair and serves a script-free result", async t => {
  const dir = mkdtempSync(join(tmpdir(), "orgmap-inline-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "index.html"), "<!doctype html>");
  for (const [shell, client, flag, enabled] of [
    ["http://qa.orgmap.localhost:5299", "http://localhost:21990", undefined, false],
    ["https://app.orgmap.test", "https://chat.orgmap.test", "1", false],
    ["http://qa.orgmap.localhost:5299", "http://localhost:21990", "1", true],
  ]) {
    const proxy = createEdgeProxy({
      ORGMAP_PUBLIC_URL: shell,
      ORGMAP_FLUXER_PUBLIC_URL: client,
      ORGMAP_FLUXER_FORK_DIST: dir,
      ORGMAP_FLUXER_INLINE_SSO: flag,
    });
    await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
    try {
      const base = "http://127.0.0.1:" + proxy.address().port;
      const runtime = await (await fetch(base + "/orgmap-runtime.js")).text();
      assert.equal(runtime.includes("inline:true"), enabled);
      if (!enabled) continue;
      const result = await fetch(base + "/orgmap-sso-result");
      assert.equal(result.headers.get("cache-control"), "no-store");
      assert.equal(result.headers.get("referrer-policy"), "no-referrer");
      assert.equal(result.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors " + shell);
      assert.doesNotMatch(await result.text(), /script|iframe|form/i);
    } finally {
      proxy.closeAllConnections();
      proxy.close();
    }
  }
});
