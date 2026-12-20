import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { request as secure } from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { jwtVerify, importJWK } from "jose";
import { loadConfigFromFile } from "vite";
import { createLocalIssuer } from "./issuer.ts";
import { localFluxerHost } from "../../server/integration/fluxer-local.ts";
import {
  loadFluxerInstallation,
  loadIntegrationOptions,
} from "../../server/integration/config.ts";
import { qaAuthorization } from "./qa-authorization.mjs";

test("opt-in local host, private binding, TLS authorization, replay and revocation", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orgmap-issuer-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const listen = async (server, port = 0) => {
    await new Promise((resolve, reject) =>
      server.once("error", reject).listen(port, "127.0.0.1", resolve),
    );
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    return server.address().port;
  };
  const reserve = createServer();
  await new Promise((resolve) => reserve.listen(0, "127.0.0.1", resolve));
  const port = reserve.address().port;
  await new Promise((resolve) => reserve.close(resolve));
  const org = randomUUID(),
    room = randomUUID(),
    memberId = randomUUID(),
    accountId = randomUUID();
  const guild = "1123456789012345678",
    subject = "2123456789012345678",
    channel = "3123456789012345678";
  const shell = "http://core.orgmap.localhost:5320",
    client = "http://localhost:18780",
    issuer = "https://127.0.0.1:" + port;
  const cookie = "orgmap_session=" + randomUUID(),
    secret = randomUUID(),
    clientId = "channels-local";
  const callback = client + "/auth/sso/callback";
  const grant = createHash("sha256")
    .update("orgmap-fluxer-v1:" + guild + ":" + subject)
    .digest("hex");
  let revoked = false,
    account = accountId;
  const grantPath = "/api/v1/organizations/" + org + "/collaboration/fluxer-authorization";
  const requests = [];
  const api = await listen(
    createServer((req, res) => {
      requests.push(req.url);
      if (req.headers.cookie !== cookie) return res.writeHead(403).end();
      if (req.url === grantPath) {
        if (revoked) return res.writeHead(403).end();
        return res.end(JSON.stringify({ data: { accountId: account, memberId, fluxerViewer: grant } }));
      }
      res.writeHead(404).end();
    }),
  );
  const config = join(dir, "cert.conf");
  await writeFile(
    config,
    "[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=127.0.0.1\n[v3]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:true\n",
  );
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-config",
      config,
      "-keyout",
      join(dir, "server.key"),
      "-out",
      join(dir, "server.crt"),
    ],
    { stdio: "ignore" },
  );
  const ca = await readFile(join(dir, "server.crt"));
  const file = join(dir, "local.json"),
    operator = join(dir, "host.json");
  await writeFile(
    file,
    JSON.stringify({
      localFluxer: {
        org,
        guild,
        api: client,
        channels: { [room]: channel },
        recipients: [
          { accountId, memberId, subject, subjectToken: randomUUID() },
        ],
      },
    }),
    { mode: 0o600 },
  );
  await writeFile(operator, JSON.stringify({ smtp: { port: 2030 } }), {
    mode: 0o600,
  });
  const env = {
    VITE_FLUXER_SHELL: shell,
    VITE_FLUXER_URL: client,
    ORGMAP_FLUXER_CONFIG: file,
    ORGMAP_FLUXER_ORG: org,
    ORGMAP_FLUXER_CA: join(dir, "server.crt"),
    ORGMAP_FLUXER_ISSUER: issuer,
    PORT: String(api),
  };
  const hook = await localFluxerHost(shell, env);
  assert(!hook.vite.includes(file));
  await assert.rejects(localFluxerHost("http://orgmap.localhost:5320", env));
  const old = process.env;
  try {
    process.env = {
      ...old,
      ...env,
      ALLOWED_ORIGINS: shell,
      ORGMAP_FLUXER_ACTIVE_CONFIG: hook.privateFile,
    };
    const generated = join(dir, "vite.config.mjs");
    await writeFile(generated, hook.vite + '{"root":"web"}};\n');
    const vite = await loadConfigFromFile(
      { command: "serve", mode: "development" },
      generated,
    );
    assert.equal(vite.config.plugins.length, 1);
    assert.equal(vite.config.root, "web");
    const options = await loadIntegrationOptions(operator);
    assert.equal(options.smtp.port, 2030);
    assert.equal(
      options.fluxer.identity(org, accountId, memberId).subject,
      subject,
    );
    process.env.ALLOWED_ORIGINS = "http://localhost:7777";
    await assert.rejects(
      loadIntegrationOptions(operator),
      /INTEGRATION_CONFIG_INVALID/,
    );
  } finally {
    process.env = old;
  }
  const bridge = await loadFluxerInstallation(file, org, client);
  const server = await createLocalIssuer({
    organizationId: org,
    issuer,
    clientId,
    clientSecret: secret,
    api: "http://127.0.0.1:" + api,
    redirectUri: callback,
    privateDir: dir,
    bridge,
  });
  await listen(server, port);
  const middleware = qaAuthorization({...env, ORGMAP_FLUXER_INLINE_SSO: "1"});
  let route;
  middleware.configureServer({
    middlewares: {
      use(cb) {
        route = cb;
      },
    },
  });
  const gate = await listen(
    createServer((req, res) => route(req, res, () => res.writeHead(404).end())),
  );
  const call = (url, headers = {}, body) =>
    new Promise((resolve, reject) => {
      const r = (url.startsWith("https:") ? secure : request)(
        url,
        { headers, ca, method: body === undefined ? "GET" : "POST" },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              location: res.headers.location,
              text,
            }),
          );
        },
      );
      r.on("error", reject);
      r.end(body);
    });
  const verifier = randomBytes(32).toString("base64url");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: callback,
    scope: "openid profile",
    state: randomUUID(),
    nonce: randomUUID(),
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const url = "http://127.0.0.1:" + gate + "/orgmap-oidc?" + params;
  const frame = await call(url, { host: new URL(shell).host, "sec-fetch-dest": "iframe" });
  assert.equal(frame.status, 200);
  assert.match(frame.text, /requestSubmit/);
  assert.match(frame.text, /data-orgmap-sso/);
  assert.doesNotMatch(frame.text, /<button|Continuar com OrgMap/);
  assert.equal((await call(url, { host: new URL(shell).host, "sec-fetch-dest": "document" })).status, 403);
  const inlineUrl = url.replace("/orgmap-oidc?", "/orgmap-oidc-inline?");
  const authorize = (changes = {}, endpoint = url) =>
    call(
      endpoint,
      {
        host: new URL(shell).host,
        origin: shell,
        "sec-fetch-dest": "iframe",
        "sec-fetch-site": "same-origin",
        cookie,
        ...changes,
      },
      "",
    );
  assert.equal((await authorize({ origin: client })).status, 403);
  assert.equal(
    (await authorize({ cookie: cookie + "; " + cookie })).status,
    403,
  );
  account = randomUUID();
  assert.equal((await authorize()).status, 403);
  account = accountId;
  const beforeLogin = requests.length;
  const login = await authorize();
  assert.equal(login.status, 303);
  assert.deepEqual(requests.slice(beforeLogin), [grantPath, grantPath]);
  const code = new URL(login.location).searchParams.get("code");
  const token = (code, proof = verifier) =>
    call(
      issuer + "/token",
      { "content-type": "application/x-www-form-urlencoded" },
      new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        grant_type: "authorization_code",
        code,
        redirect_uri: callback,
        code_verifier: proof,
      }).toString(),
    );
  const inline = await authorize({}, inlineUrl);
  assert.equal(inline.status, 303);
  const result = new URL(inline.location);
  assert.equal(result.origin + result.pathname, client + "/orgmap-sso-result");
  assert.equal(result.search, "");
  const fragment = new URLSearchParams(result.hash.slice(1));
  assert.equal(fragment.get("state"), params.get("state"));
  const inlineCode = fragment.get("code");
  assert.equal((await token(inlineCode)).status, 200);
  assert.equal((await token(inlineCode)).status, 400);
  assert.equal((await authorize({origin: client}, inlineUrl)).status, 403);
  assert.equal((await authorize({cookie: ""}, inlineUrl)).status, 403);
  const beforeExchange = requests.length;
  const exchange = await token(code);
  assert.equal(exchange.status, 200);
  assert.deepEqual(requests.slice(beforeExchange), [grantPath]);
  assert.equal((await token(code)).status, 400);
  const jwt = JSON.parse(exchange.text);
  const key = await importJWK(
    JSON.parse((await call(issuer + "/jwks")).text).keys[0],
    "RS256",
  );
  const { payload } = await jwtVerify(jwt.id_token, key, {
    issuer,
    audience: clientId,
  });
  assert.equal(payload.sub, accountId);
  assert.equal(payload.nonce, params.get("nonce"));
  const user = () =>
    call(issuer + "/userinfo", { authorization: "Bearer " + jwt.access_token });
  const beforeUserInfo = requests.length;
  assert.equal((await user()).status, 200);
  assert.deepEqual(requests.slice(beforeUserInfo), [grantPath]);
  const bad = new URL((await authorize()).location).searchParams.get("code");
  assert.equal((await token(bad, "x".repeat(43))).status, 400);
  const denied = new URL((await authorize()).location).searchParams.get("code");
  revoked = true;
  assert.equal((await user()).status, 401);
  assert.equal((await token(denied)).status, 401);
  assert.equal((await authorize({}, inlineUrl)).status, 403);
  assert.equal((await authorize()).status, 403);
});
