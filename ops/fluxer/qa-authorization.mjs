import { randomBytes } from "node:crypto";
import https from "node:https";
import { readFileSync } from "node:fs";
import { localOrigins, validateCallback } from "./local-origins.mjs";
export function qaAuthorization(env = process.env) {
  const { shell, client, issuer: upstream, legacy } = localOrigins(env);
  if (!legacy && !env.ORGMAP_FLUXER_CA) throw Error("FLUXER_CA_REQUIRED");
  const ca = readFileSync(
    legacy ? ".orgmap/fluxer/orgmap/private/ca.crt" : env.ORGMAP_FLUXER_CA,
  );
  return {
    name: "orgmap-qa-authorization",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const inline = !legacy && env.ORGMAP_FLUXER_INLINE_SSO === "1" &&
          new URL(shell).hostname.endsWith(".localhost") && new URL(client).hostname === "localhost" &&
          req.url.startsWith("/orgmap-oidc-inline?");
        if (!inline && !req.url.startsWith("/orgmap-oidc?")) return next();
        const nonce = randomBytes(24).toString("base64");
        res.setHeader("cache-control", "no-store");
        res.setHeader("referrer-policy", "same-origin");
        res.setHeader(
          "content-security-policy",
          `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self' ${client}; frame-ancestors 'self'; style-src 'unsafe-inline'`,
        );
        const deny = (reason) => {
          if (res.writableEnded) return;
          res
            .writeHead(403, { "content-type": "text/html; charset=utf-8" })
            .end(
              '<!doctype html><html lang="pt-BR"><meta name=viewport content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;padding:2rem;text-align:center;color:CanvasText;background:Canvas;color-scheme:light dark}</style><h2>Entrada interrompida</h2><p>Confira sua sessão no OrgMap e use “Reiniciar entrada”.</p></html>',
            );
        };
        if (
          req.headers.host !== new URL(shell).host ||
          req.headers["sec-fetch-dest"] !== "iframe" ||
          req.url.length > 4096
        )
          return deny("frame");
        if (req.method === "GET") {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          // Only a same-origin, active Channels frame can continue. A direct
          // visit or a URL embedded by a different site cannot approve a grant.
          return res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
            <title>Canais</title><form method="post"></form>
            <p role="status">Conectando ao OrgMap…</p>
            <script nonce="${nonce}">
              const frame = window.frameElement;
              if (frame && frame.matches('iframe[data-orgmap-sso="ready"]') &&
                  ${inline ? 'frame.dataset.orgmapInline === "1" &&' : ""}
                  frame.contentWindow === window && parent.location.origin === location.origin &&
                  /^orgmap-guild-[1-9][0-9]{15,19}$/.test(frame.name)) {
                document.forms[0].requestSubmit();
              } else {
                document.querySelector('p').textContent = 'Abra Canais pelo OrgMap para continuar.';
              }
            </script></html>`);
        }
        if (
          req.method !== "POST" ||
          req.headers.origin !== shell ||
          req.headers["sec-fetch-site"] !== "same-origin"
        )
          return deny("origin");
        const cookies = req.headers.cookie
          ?.split(";")
          .map((s) => s.trim())
          .filter((s) => s.startsWith("orgmap_session="));
        if (
          cookies?.length !== 1 ||
          !/^orgmap_session=[A-Za-z0-9_.~%-]+$/.test(cookies[0])
        )
          return deny("session");
        const cookie = cookies[0];
        // The issuer validates PKCE and checks the account on every exchange.
        // The normal host also requires this session's tenant-scoped chat grant.
        if (!legacy) {
          if (
            !/^\d{4,5}$/.test(env.PORT) ||
            !/^[a-f0-9-]{36}$/.test(env.ORGMAP_FLUXER_ORG)
          )
            return deny("config");
          try {
            const current = await fetch(
              "http://127.0.0.1:" +
                env.PORT +
                "/api/v1/organizations/" +
                env.ORGMAP_FLUXER_ORG +
                "/collaboration",
              {
                headers: { cookie, origin: shell },
                redirect: "error",
                signal: AbortSignal.timeout(6000),
              },
            );
            if (!current.ok) return deny("access");
            const { data } = await current.json();
            if (
              !/^[a-f0-9]{64}$/.test(data?.fluxerViewer) ||
              !Object.keys(data?.fluxerRoutes ?? {}).length
            )
              return deny("access");
          } catch {
            return deny("access");
          }
        }
        const request = https.get(
          upstream + "/authorize" + new URL(req.url, shell).search,
          { ca, headers: { cookie }, timeout: 5000 },
          (r) => {
            r.resume();
            if (
              r.statusCode !== 302 ||
              !validateCallback(
                r.headers.location,
                client,
                new URL(req.url, shell).searchParams.get("state"),
              )
            )
              return deny("callback");
            const location = inline
              ? client + "/orgmap-sso-result#" + new URL(r.headers.location).search.slice(1)
              : r.headers.location;
            res.writeHead(303, { location }).end();
          },
        );
        request.on("error", deny);
        request.on("timeout", () => request.destroy());
      });
    },
  };
}
