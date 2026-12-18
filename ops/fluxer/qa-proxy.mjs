import { supportsOrgMapLogin } from "./sso-discovery.mjs";
// Local development only. Isolate the Fluxer origin and trust only the configured OrgMap shell.
import { createReadStream, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
const dist = new URL("fluxer_app/dist/", forkRoot());
const internalPort = backendPort();
const fork = process.env.ORGMAP_FLUXER_FORK === "1";
const types = {
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
  wasm: "application/wasm",
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  avif: "image/avif",
  onnx: "application/octet-stream",
  json: "application/json",
};
import http from "node:http";
import { attachmentRefreshBody } from "./attachment-refresh.mjs";
import { readFileSync } from "node:fs";
import { localOrigins, backendPort, forkRoot } from "./local-origins.mjs";
const { shell, client: origin, issuer } = localOrigins();
const host = new URL(origin).host;
const client = (req) => ({
  hostname: "127.0.0.1",
  port: internalPort,
  method: req.method,
  path: req.url,
  headers: {
    ...req.headers,
    host,
    "accept-encoding": "identity",
    "x-forwarded-proto": "http",
    "x-forwarded-host": host,
    "x-forwarded-for": "127.0.0.1",
  },
});
const proxy = http.createServer(async (req, res) => {
  if (
    req.headers.host !== host ||
    !req.url.startsWith("/") ||
    req.url.startsWith("//")
  )
    return res.writeHead(400).end();
  if (fork && ["GET", "HEAD"].includes(req.method)) {
    const path = req.url.split("?")[0];
    if (/^\/(assets\/[a-zA-Z0-9_.-]+|sw\.js|version\.json)$/.test(path)) {
      const type = types[path.split(".").pop()];
      const file = new URL("." + path, dist);
      if (typeof type === "string" && existsSync(file)) {
        res.writeHead(200, {
          "content-type": type,
          "x-content-type-options": "nosniff",
          "cache-control": "no-cache",
          "x-orgmap-fluxer": "fork",
        });
        return createReadStream(file)
          .on("error", () => res.destroy())
          .pipe(res);
      }
    }
  }
  if (req.url === "/orgmap-mare.css")
    return res
      .writeHead(200, {
        "content-type": "text/css",
        "cache-control": "no-store",
      })
      .end(readFileSync(new URL("./mare.css", import.meta.url)));
  if (req.url === "/orgmap-ready") {
    if (req.headers.origin !== shell) return res.writeHead(403).end();
    const finish = (status) => {
      if (!res.writableEnded) res.writeHead(status, {
        "access-control-allow-origin": shell,
        "cache-control": "no-store",
      }).end();
    };
    const probe = http.get(
      `http://127.0.0.1:${internalPort}/.well-known/fluxer`,
      { headers: { host, "accept-encoding": "identity" }, timeout: 3500 },
      (r) => {
        if (r.statusCode !== 200 || !r.headers["content-type"]?.includes("json")) {
          r.resume();
          return finish(503);
        }
        let body = "";
        r.setEncoding("utf8");
        r.on("data", chunk => {
          body += chunk;
          if (body.length > 1_048_576) {
            finish(503);
            r.destroy();
          }
        });
        r.on("error", () => finish(503));
        r.on("end", () => {
          try {
            finish(supportsOrgMapLogin(JSON.parse(body), origin) ? 204 : 409);
          } catch {
            finish(503);
          }
        });
      },
    );
    probe.on("timeout", () => probe.destroy());
    probe.on("error", () => finish(503));
    return;
  }
  let refreshBody;
  if (process.env.ORGMAP_FLUXER_PROTECTED_ATTACHMENTS === "1" &&
      req.url.split("?")[0] === "/api/v1/attachments/refresh-urls") {
    try {
      refreshBody = await attachmentRefreshBody(req, origin, async (channel, authorization) => {
        const url = "http://127.0.0.1:" + internalPort + "/api/v1/channels/" + channel + "/messages?limit=1";
        const result = await fetch(url, {
          headers: {host, authorization, "x-fluxer-features":"channel_threads"},
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        await result.body?.cancel();
        return result.ok;
      });
    } catch {}
    if (!refreshBody) {
      res.writeHead(404, {"content-type":"application/json","cache-control":"no-store"});
      res.end(JSON.stringify({code:"UNKNOWN_CHANNEL",message:"Canal indisponível."}));
      return;
    }
  }
  const upstream = http.request(client(req), (r) => {
    const headers = { ...r.headers };
    if (
      req.method === "POST" &&
      req.url === "/api/v1/auth/sso/start" &&
      req.headers.origin === origin &&
      req.headers["sec-fetch-site"] === "same-origin" &&
      r.statusCode === 200 &&
      !headers["content-encoding"]
    ) {
      let json = "";
      r.setEncoding("utf8");
      r.on("data", (chunk) => {
        json += chunk;
        if (json.length > 32768) r.destroy();
      });
      r.on("error", () => res.destroy());
      r.on("end", () => {
        try {
          const payload = JSON.parse(json),
            authorize = new URL(payload.authorization_url);
          if (
            authorize.origin !== issuer ||
            authorize.username ||
            authorize.password ||
            authorize.hash ||
            authorize.pathname !== "/authorize"
          )
            throw Error();
          payload.authorization_url = shell + "/orgmap-oidc" + authorize.search;
          res
            .writeHead(200, {
              "content-type": "application/json",
              "cache-control": "no-store",
            })
            .end(JSON.stringify(payload));
        } catch {
          res.writeHead(502).end();
        }
      });
      return;
    }
    const html =
      headers["content-type"]?.includes("text/html") && r.statusCode === 200;
    if (
      !html ||
      headers["content-encoding"] ||
      req.url.startsWith("/admin") ||
      req.url.startsWith("/api/") ||
      req.url.startsWith("/media/")
    ) {
      res.writeHead(r.statusCode, headers);
      r.pipe(res);
      return;
    }
    let body = "";
    r.setEncoding("utf8");
    r.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2_000_000) r.destroy();
    });
    r.on("error", () => res.destroy());
    r.on("end", () => {
      if (body.includes('id="root"') && body.includes("</head>")) {
        if (
          fork &&
          headers["content-security-policy"]?.includes("script-src ")
        ) {
          const nonce = randomBytes(20).toString("base64");
          body = readFileSync(new URL("index.html", dist), "utf8")
            .replaceAll("{{STATIC_CDN_ENDPOINT}}", origin)
            .replaceAll("{{MEDIA_ENDPOINT}}", origin + "/media")
            .replaceAll("{{CSP_NONCE_PLACEHOLDER}}", nonce);
          headers["content-security-policy"] = headers[
            "content-security-policy"
          ].replace("script-src ", "script-src 'nonce-" + nonce + "' ");
          headers["x-orgmap-fluxer"] = "fork";
        }
        const policy = headers["content-security-policy"];
        if (policy?.includes("frame-ancestors 'none'")) {
          headers["content-security-policy"] = policy.replace(
            "frame-ancestors 'none'",
            "frame-ancestors " + shell,
          );
          delete headers["x-frame-options"];
        }
        body = body.replace(
          "</head>",
          '<link rel="stylesheet" href="/orgmap-mare.css"></head>',
        );
        delete headers.etag;
        delete headers["content-length"];
        headers["cache-control"] = "no-store";
      }
      res.writeHead(r.statusCode, headers);
      res.end(body);
    });
  });
  upstream.on("error", () => res.writeHead(502).end());
  if (refreshBody) upstream.end(refreshBody);
  else req.pipe(upstream);
});
proxy.on("upgrade", (req, socket, head) => {
  if (
    req.headers.host !== host ||
    req.headers.origin !== origin ||
    !(/^\/gateway(?:[/?]|$)/.test(req.url) ||
      (process.env.VITE_FLUXER_VOICE === "1" && /^\/livekit\/rtc(?:\/v1)?(?:\?|$)/.test(req.url)))
  )
    return socket.destroy();
  const upstream = http.request(client(req));
  upstream.on("upgrade", (r, peer, first) => {
    const lines = [];
    for (let i = 0; i < r.rawHeaders.length; i += 2)
      lines.push(r.rawHeaders[i] + ": " + r.rawHeaders[i + 1]);
    socket.write(
      ["HTTP/1.1 101 Switching Protocols", ...lines, "", ""].join("\r\n"),
    );
    socket.on("error", () => peer.destroy());
    peer.on("error", () => socket.destroy());
    if (head.length) peer.write(head);
    if (first.length) socket.write(first);
    socket.pipe(peer).pipe(socket);
  });
  upstream.on("response", (r) => {
    r.resume();
    socket.destroy();
  });
  upstream.on("error", () => socket.destroy());
  upstream.end();
});
proxy.listen(Number(new URL(origin).port), "127.0.0.1");
