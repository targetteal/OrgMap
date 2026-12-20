// Production-grade reverse proxy & Maré UI edge server for embedded Fluxer.
// Configured exclusively via environment variables so one pre-built container
// image works on any OrgMap domain without build-time origin hardcoding.
import http from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { createReadinessHandler } from "./sso-discovery.mjs";
import { attachmentRefreshBody } from "./attachment-refresh.mjs";

const MIME_TYPES = {
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff2: "font/woff2",
  wasm: "application/wasm",
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  avif: "image/avif",
  onnx: "application/octet-stream",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  gz: "application/gzip",
};

const COMPRESSIBLE_STATIC_EXTENSIONS = new Set(["js", "css", "wasm"]);

function regularFileSize(file) {
  try {
    const stat = statSync(file);
    return stat.isFile() ? stat.size : -1;
  } catch {
    return -1;
  }
}

// Pick a content coding for pre-compressed static assets. Returns null when
// neither a compressed variant nor identity is acceptable (caller should 406).
export function negotiateEncoding(acceptEncoding, available = { br: false, gzip: false }) {
  const header = typeof acceptEncoding === "string" ? acceptEncoding.trim() : "";
  if (!header) return "identity";

  const qualities = new Map();
  for (const part of header.toLowerCase().split(",")) {
    const [coding, ...params] = part.trim().split(/\s*;\s*/);
    const weight = params.find(p => /^q\s*=/.test(p));
    const q = weight ? Number(weight.split("=")[1]) : 1;
    qualities.set(coding, q >= 0 && q <= 1 ? q : 0);
  }
  const wildcard = qualities.get("*");
  // Prefer the smaller encoding on ties. Implicit identity is a fallback.
  let best = null, score = 0;
  for (const coding of ["br", "gzip", "identity"]) {
    if (coding !== "identity" && !available[coding]) continue;
    const q = qualities.get(coding) ?? (coding === "identity" ? 0 : wildcard ?? 0);
    if (q > score) {
      best = coding;
      score = q;
    }
  }
  if (best) return best;
  return qualities.has("identity") || wildcard === 0 ? null : "identity";
}

function requireOrigin(raw, name) {
  if (!raw) throw new Error(`${name} is required`);
  const url = new URL(raw);
  if (url.origin !== raw || url.username || url.password) {
    throw new Error(`${name} must be a bare origin (got ${raw})`);
  }
  return url;
}

export function createEdgeProxy(env = process.env) {
  const shellUrl = requireOrigin(env.ORGMAP_PUBLIC_URL, "ORGMAP_PUBLIC_URL");
  const clientUrl = requireOrigin(env.ORGMAP_FLUXER_PUBLIC_URL, "ORGMAP_FLUXER_PUBLIC_URL");
  if (shellUrl.origin === clientUrl.origin) {
    throw new Error("ORGMAP_FLUXER_PUBLIC_URL must use a distinct origin from ORGMAP_PUBLIC_URL");
  }
  const upstreamUrl = new URL(env.ORGMAP_FLUXER_UPSTREAM_URL || "http://fluxer:8080");
  const issuerBase = (env.ORGMAP_FLUXER_ISSUER || `${shellUrl.origin}/api/v1/fluxer-oidc`).replace(/\/+$/, "");
  const issuerAuthorizeUrl = new URL(`${issuerBase}/authorize`);
  const shell = shellUrl.origin;
  const origin = clientUrl.origin;
  const publicHost = clientUrl.host;
  const publicProto = clientUrl.protocol.replace(":", "");
  const forkDist = env.ORGMAP_FLUXER_FORK_DIST ? resolve(env.ORGMAP_FLUXER_FORK_DIST) : null;
  const hasFork = !!forkDist && existsSync(resolve(forkDist, "index.html"));
  const mareCss = readFileSync(new URL("./mare.css", import.meta.url), "utf8");
  const inline = env.ORGMAP_FLUXER_INLINE_SSO === "1" && hasFork &&
    shellUrl.hostname.endsWith(".localhost") && clientUrl.hostname === "localhost";
  const runtimeScript = `window.__ORGMAP_FLUXER_CONFIG__=Object.freeze({shell:${JSON.stringify(shell)},client:${JSON.stringify(origin)}${inline ? ",inline:true" : ""}});\n`;

  const readiness = createReadinessHandler({
    shell,
    client: origin,
    upstream: upstreamUrl.origin,
    headers: { "x-forwarded-proto": publicProto, "x-forwarded-host": publicHost },
  });

  function upstreamOptions(req) {
    const headers = {
      ...req.headers,
      host: publicHost,
      "accept-encoding": "identity",
      "x-forwarded-proto": publicProto,
      "x-forwarded-host": publicHost,
    };
    return {
      hostname: upstreamUrl.hostname,
      port: Number(upstreamUrl.port || (upstreamUrl.protocol === "https:" ? 443 : 80)),
      method: req.method,
      path: req.url,
      headers,
    };
  }

  const server = http.createServer(async (req, res) => {
    if (!req.url || !req.url.startsWith("/") || req.url.startsWith("//")) {
      return res.writeHead(400).end();
    }
    const pathname = req.url.split("?", 1)[0];

    if (pathname === "/healthz") {
      return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(
        JSON.stringify({ status: "ok", fork: hasFork }),
      );
    }

    if (pathname === "/orgmap-mare.css") {
      return res.writeHead(200, {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      }).end(mareCss);
    }

    if (pathname === "/orgmap-runtime.js") {
      return res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      }).end(runtimeScript);
    }

    if (inline && pathname === "/orgmap-sso-result") {
      // The fragment stays in the browser. No scripts, cookies or state here.
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "content-security-policy": `default-src 'none'; frame-ancestors ${shell}`,
      }).end("<!doctype html><title>OrgMap</title>");
      return;
    }
    if (pathname === "/orgmap-ready") return readiness(req, res);

    if (hasFork && (req.method === "GET" || req.method === "HEAD")) {
      if (/^\/(assets\/[a-zA-Z0-9_.-]+|sw\.js|version\.json|manifest\.json)$/.test(pathname)) {
        const ext = pathname.includes(".") ? pathname.slice(pathname.lastIndexOf(".") + 1).toLowerCase() : "";
        const type = Object.hasOwn(MIME_TYPES, ext) ? MIME_TYPES[ext] : undefined;
        const file = resolve(forkDist, "." + pathname);
        const fileSize = type && file.startsWith(forkDist + "/") ? regularFileSize(file) : -1;
        if (type && fileSize >= 0) {
          const headers = {
            "content-type": type,
            "x-content-type-options": "nosniff",
            "cache-control": pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
            "x-orgmap-fluxer": "fork",
          };
          let servedFile = file;
          let servedSize = fileSize;
          if (pathname.startsWith("/assets/") && COMPRESSIBLE_STATIC_EXTENSIONS.has(ext)) {
            headers.vary = "Accept-Encoding";
            const brFile = `${file}.br`;
            const gzipFile = `${file}.gz`;
            const brSize = regularFileSize(brFile);
            const gzipSize = regularFileSize(gzipFile);
            const encoding = negotiateEncoding(req.headers["accept-encoding"], {
              br: brSize >= 0,
              gzip: gzipSize >= 0,
            });
            if (encoding === null) {
              res.writeHead(406, {
                "content-type": type,
                "x-content-type-options": "nosniff",
                "cache-control": "no-store",
                "x-orgmap-fluxer": "fork",
                vary: "Accept-Encoding",
              });
              return res.end();
            }
            if (encoding === "br") {
              servedFile = brFile;
              servedSize = brSize;
              headers["content-encoding"] = "br";
            } else if (encoding === "gzip") {
              servedFile = gzipFile;
              servedSize = gzipSize;
              headers["content-encoding"] = "gzip";
            }
          }
          headers["content-length"] = String(servedSize);
          res.writeHead(200, headers);
          if (req.method === "HEAD") return res.end();
          return createReadStream(servedFile).on("error", () => res.destroy()).pipe(res);
        }
      }
    }

    let refreshBody;
    if (
      env.ORGMAP_FLUXER_PROTECTED_ATTACHMENTS === "1" &&
      pathname === "/api/v1/attachments/refresh-urls"
    ) {
      try {
        refreshBody = await attachmentRefreshBody(req, origin, async (channel, authorization) => {
          const result = await fetch(
            `${upstreamUrl.origin}/api/v1/channels/${channel}/messages?limit=1`,
            {
              headers: {
                host: publicHost,
                "x-forwarded-proto": publicProto,
                "x-forwarded-host": publicHost,
                authorization,
                "x-fluxer-features": "channel_threads",
              },
              redirect: "error",
              signal: AbortSignal.timeout(5000),
            },
          );
          await result.body?.cancel();
          return result.ok;
        });
      } catch {}
      if (!refreshBody) {
        return res
          .writeHead(404, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify({ code: "UNKNOWN_CHANNEL", message: "Canal indisponível." }));
      }
    }

    const upstream = http.request(upstreamOptions(req), (r) => {
      const headers = { ...r.headers };
      if (
        req.method === "POST" &&
        pathname === "/api/v1/auth/sso/start" &&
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
            const payload = JSON.parse(json);
            const authorize = new URL(payload.authorization_url);
            if (
              authorize.origin !== issuerAuthorizeUrl.origin ||
              authorize.pathname !== issuerAuthorizeUrl.pathname ||
              authorize.username ||
              authorize.password ||
              authorize.hash
            ) {
              throw new Error("UNEXPECTED_AUTHORIZE_URL");
            }
            payload.authorization_url = `${shell}/orgmap-oidc${authorize.search}`;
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

      const isHtml = headers["content-type"]?.includes("text/html") && r.statusCode === 200;
      if (
        !isHtml ||
        headers["content-encoding"] ||
        pathname.startsWith("/admin") ||
        pathname.startsWith("/api/") ||
        pathname.startsWith("/media/")
      ) {
        res.writeHead(r.statusCode ?? 502, headers);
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
          const nonce = randomBytes(20).toString("base64");
          if (hasFork) {
            body = readFileSync(resolve(forkDist, "index.html"), "utf8")
              .replaceAll("{{STATIC_CDN_ENDPOINT}}", origin)
              .replaceAll("{{MEDIA_ENDPOINT}}", origin + "/media")
              .replaceAll("{{CSP_NONCE_PLACEHOLDER}}", nonce);
            headers["x-orgmap-fluxer"] = "fork";
          }
          if (typeof headers["content-security-policy"] === "string") {
            let csp = headers["content-security-policy"];
            if (csp.includes("script-src ")) {
              csp = csp.replace("script-src ", `script-src 'nonce-${nonce}' `);
            }
            if (csp.includes("frame-ancestors 'none'")) {
              csp = csp.replace("frame-ancestors 'none'", `frame-ancestors ${shell}`);
            }
            headers["content-security-policy"] = csp;
            delete headers["x-frame-options"];
          } else {
            headers["content-security-policy"] = `frame-ancestors ${shell}`;
            delete headers["x-frame-options"];
          }
          body = body.replace(
            "</head>",
            `<script nonce="${nonce}" src="/orgmap-runtime.js"></script><link rel="stylesheet" href="/orgmap-mare.css"></head>`,
          );
          delete headers.etag;
          delete headers["content-length"];
          headers["cache-control"] = "no-store";
        }
        res.writeHead(r.statusCode ?? 200, headers);
        res.end(body);
      });
    });

    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502).end();
    });
    if (refreshBody) upstream.end(refreshBody);
    else req.pipe(upstream);
  });

  server.on("upgrade", (req, socket, head) => {
    if (
      req.headers.origin !== origin ||
      !req.url ||
      !(
        /^\/gateway(?:[/?]|$)/.test(req.url) ||
        (env.VITE_FLUXER_VOICE === "1" && /^\/livekit\/rtc(?:\/v1)?(?:\?|$)/.test(req.url))
      )
    ) {
      return socket.destroy();
    }
    const upstream = http.request(upstreamOptions(req));
    upstream.on("upgrade", (r, peer, first) => {
      const lines = [];
      for (let i = 0; i < r.rawHeaders.length; i += 2) {
        lines.push(`${r.rawHeaders[i]}: ${r.rawHeaders[i + 1]}`);
      }
      socket.write(["HTTP/1.1 101 Switching Protocols", ...lines, "", ""].join("\r\n"));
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

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const host = process.env.HOST || "0.0.0.0";
  const port = Number(process.env.PORT || 8080);
  const server = createEdgeProxy(process.env);
  server.listen(port, host, () => {
    console.log(JSON.stringify({ status: "fluxer_edge_ready", host, port }));
  });
}
