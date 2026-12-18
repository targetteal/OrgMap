import { createServer } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import type { FluxerBridge } from "../../server/modules/collaboration/fluxer-bridge.js";

const b64 = () => randomBytes(32).toString("base64url");
const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
const equal = (a: string, b: string) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
type Config = {
  organizationId: string;
  clientSecret: string;
  redirectUri: string;
  issuer: string;
  clientId: string;
  api: string;
  privateDir: string;
  bridge: FluxerBridge;
  allowInternalApi?: boolean;
};
const loopbackHosts = ["localhost", "127.0.0.1"];
const localIssuerHosts = [
  ...loopbackHosts,
  "qa.orgmap.localhost",
  "orgmap.localhost",
  "core.orgmap.localhost",
];
export async function createLocalIssuer(config: Config) {
  const { issuer, clientId, privateDir: dir } = config;
  const callback = new URL(config.redirectUri);
  const idp = new URL(issuer);
  const api = new URL(config.api);
  const allowInternalApi =
    config.allowInternalApi === true ||
    process.env.ORGMAP_FLUXER_ALLOW_INTERNAL_API === "1";
  // Dev/QA keeps plain HTTP on loopback; production requires explicit HTTPS.
  const callbackAllowed =
    ((callback.protocol === "http:" &&
      loopbackHosts.includes(callback.hostname) &&
      !!callback.port) ||
      (callback.protocol === "https:" &&
        !callback.username &&
        !callback.password)) &&
    config.redirectUri === callback.origin + "/auth/sso/callback";
  const issuerAllowed =
    idp.protocol === "https:" &&
    issuer === idp.origin &&
    !idp.username &&
    !idp.password &&
    (localIssuerHosts.includes(idp.hostname) ? !!idp.port : true);
  const apiAllowed =
    ((api.protocol === "http:" &&
      api.hostname === "127.0.0.1" &&
      !!api.port) ||
      (api.protocol === "https:" && !api.username && !api.password) ||
      (allowInternalApi &&
        api.protocol === "http:" &&
        !!api.hostname &&
        !api.username &&
        !api.password)) &&
    config.api === api.origin;
  if (
    !callbackAllowed ||
    !issuerAllowed ||
    !apiAllowed ||
    !/^[A-Za-z0-9_-]{3,120}$/.test(clientId) ||
    config.clientSecret.length < 32 ||
    !/^[a-f0-9-]{36}$/.test(config.organizationId)
  )
    throw Error("FLUXER_ISSUER_INVALID");

  async function resolveSession(cookie: string) {
    if (!/^orgmap_session=[A-Za-z0-9_.~%-]+$/.test(cookie)) throw Error();
    const read = async (path: string) => {
      const res = await fetch(config.api + "/api/v1" + path, {
        headers: { cookie },
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw Error();
      return (await res.json()).data;
    };
    const session = await read("/me");
    const accountId = session.account.id;
    const members = session.organizations.filter(
      (o: { id: string }) => o.id === config.organizationId,
    );
    if (members.length !== 1 || !accountId) throw Error();
    const memberId = members[0].memberId;
    const identity = config.bridge.identity(
      config.organizationId,
      accountId,
      memberId,
    );
    if (!identity) throw Error();
    const catalog = await read(
      "/organizations/" + config.organizationId + "/collaboration",
    );
    const guild = JSON.parse(config.bridge.routes).guild;
    const expected = createHash("sha256")
      .update("orgmap-fluxer-v1:" + guild + ":" + identity.subject)
      .digest("hex");
    if (
      catalog.fluxerViewer !== expected ||
      !Object.keys(catalog.fluxerRoutes ?? {}).length
    )
      throw Error();
    return { accountId, memberId };
  }
  const { privateKey, publicKey } = await generateKeyPair("RS256", {
    modulusLength: 2048,
  });
  const kid = randomBytes(16).toString("hex");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid,
    alg: "RS256",
    use: "sig",
  };
  const codes = new Map<
    string,
    {
      cookie: string;
      subject: string;
      memberId: string;
      nonce: string;
      challenge: string;
      expires: number;
    }
  >();
  const tokens = new Map<
    string,
    { cookie: string; subject: string; memberId: string; expires: number }
  >();
  const json = (res: ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
      pragma: "no-cache",
    });
    res.end(JSON.stringify(data));
  };
  const server = createServer(
    {
      key: await readFile(`${dir}/server.key`),
      cert: await readFile(`${dir}/server.crt`),
    },
    async (req: IncomingMessage, res: ServerResponse) => {
      try {
        const url = new URL(req.url ?? "/", issuer);
        if (
          req.headers.host !== idp.host ||
          url.origin !== issuer ||
          url.href.length > 8192
        )
          return json(res, 400, { error: "invalid_request" });
        if (codes.size + tokens.size >= 1000 && url.pathname === "/authorize")
          return json(res, 429, { error: "temporarily_unavailable" });
        if (
          req.method === "GET" &&
          url.pathname === "/.well-known/openid-configuration"
        )
          return json(res, 200, {
            issuer,
            authorization_endpoint: issuer + "/authorize",
            token_endpoint: issuer + "/token",
            jwks_uri: issuer + "/jwks",
            userinfo_endpoint: issuer + "/userinfo",
            response_types_supported: ["code"],
            subject_types_supported: ["public"],
            id_token_signing_alg_values_supported: ["RS256"],
            token_endpoint_auth_methods_supported: [
              "client_secret_basic",
              "client_secret_post",
            ],
            code_challenge_methods_supported: ["S256"],
            scopes_supported: ["openid", "profile"],
          });
        if (req.method === "GET" && url.pathname === "/jwks")
          return json(res, 200, { keys: [jwk] });
        if (req.method === "GET" && url.pathname === "/authorize") {
          const p = url.searchParams;
          for (const k of [
            "response_type",
            "client_id",
            "redirect_uri",
            "scope",
            "state",
            "nonce",
            "code_challenge",
            "code_challenge_method",
          ])
            if (p.getAll(k).length !== 1)
              return json(res, 400, { error: "invalid_request" });
          if (
            p.get("response_type") !== "code" ||
            p.get("client_id") !== clientId ||
            p.get("redirect_uri") !== config.redirectUri ||
            !p.get("scope")!.split(" ").includes("openid") ||
            !p.get("state") ||
            !p.get("nonce") ||
            p.get("code_challenge_method") !== "S256" ||
            !/^[A-Za-z0-9_-]{43}$/.test(p.get("code_challenge")!)
          )
            return json(res, 400, { error: "invalid_request" });
          const cookies = req.headers.cookie
            ?.split(";")
            .map((s) => s.trim())
            .filter((s) => s.startsWith("orgmap_session="));
          const cookie = cookies?.length === 1 ? cookies[0] : undefined;
          if (!cookie) return json(res, 401, { error: "login_required" });
          const who = await resolveSession(cookie);
          const code = b64();
          codes.set(code, {
            cookie,
            subject: who.accountId,
            memberId: who.memberId,
            nonce: p.get("nonce")!,
            challenge: p.get("code_challenge")!,
            expires: Date.now() + 60000,
          });
          const target = new URL(config.redirectUri);
          target.searchParams.set("code", code);
          target.searchParams.set("state", p.get("state")!);
          res.writeHead(302, {
            location: target.href,
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
          });
          return res.end();
        }
        if (req.method === "POST" && url.pathname === "/token") {
          let raw = "";
          for await (const part of req) {
            raw += part;
            if (raw.length > 8192) throw Error();
          }
          const p = new URLSearchParams(raw);
          let id = p.get("client_id") ?? "",
            secret = p.get("client_secret") ?? "";
          if (req.headers.authorization?.startsWith("Basic ")) {
            const decoded = Buffer.from(
              req.headers.authorization.slice(6),
              "base64",
            ).toString();
            const at = decoded.indexOf(":");
            if (at < 0) throw Error();
            id = decodeURIComponent(decoded.slice(0, at));
            secret = decodeURIComponent(decoded.slice(at + 1));
          }
          if (id !== clientId || !equal(secret, config.clientSecret))
            return json(res, 401, { error: "invalid_client" });
          const code = p.get("code") ?? "";
          const grant = codes.get(code);
          codes.delete(code);
          const verifier = p.get("code_verifier") ?? "";
          if (
            p.get("grant_type") !== "authorization_code" ||
            p.get("redirect_uri") !== config.redirectUri ||
            !grant ||
            grant.expires < Date.now() ||
            !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
            !equal(sha(verifier), grant.challenge)
          )
            return json(res, 400, { error: "invalid_grant" });
          const who = await resolveSession(grant.cookie);
          if (
            who.accountId !== grant.subject ||
            who.memberId !== grant.memberId
          )
            return json(res, 400, { error: "invalid_grant" });
          const token = b64();
          tokens.set(token, {
            cookie: grant.cookie,
            subject: grant.subject,
            memberId: grant.memberId,
            expires: Date.now() + 60000,
          });
          const idToken = await new SignJWT({
            nonce: grant.nonce,
            preferred_username:
              "om" + grant.memberId.replaceAll("-", "").slice(0, 14),
          })
            .setProtectedHeader({ alg: "RS256", kid })
            .setIssuer(issuer)
            .setAudience(clientId)
            .setSubject(grant.subject)
            .setIssuedAt()
            .setExpirationTime("60s")
            .sign(privateKey);
          return json(res, 200, {
            access_token: token,
            token_type: "Bearer",
            expires_in: 60,
            id_token: idToken,
          });
        }
        if (req.method === "GET" && url.pathname === "/userinfo") {
          const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
          const grant = token && tokens.get(token);
          if (!grant || grant.expires < Date.now())
            return json(res, 401, { error: "invalid_token" });
          const who = await resolveSession(grant.cookie);
          if (
            who.accountId !== grant.subject ||
            who.memberId !== grant.memberId
          )
            return json(res, 401, { error: "invalid_token" });
          return json(res, 200, {
            sub: grant.subject,
            preferred_username:
              "om" + grant.memberId.replaceAll("-", "").slice(0, 14),
          });
        }
        return json(res, 404, { error: "not_found" });
      } catch {
        return json(res, 401, { error: "access_denied" });
      }
    },
  );
  const dispose = setInterval(() => {
    for (const entries of [codes, tokens])
      for (const [key, value] of entries)
        if (value.expires <= Date.now()) entries.delete(key);
  }, 15000);
  dispose.unref();
  server.once("close", () => {
    clearInterval(dispose);
    codes.clear();
    tokens.clear();
  });
  return server;
}
