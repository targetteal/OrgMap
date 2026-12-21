import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { exportJWK, SignJWT } from "jose";
import { transaction } from "../../src/db.js";
import { digest } from "../../src/core.js";
import { lockOrganizationIfActive } from "../../src/organization-lifecycle.js";
import {
  accessibleFluxerChannels,
  prepareMultiOrgFluxerProvisioning,
} from "./fluxer-provisioner.js";
import {
  sanitizeFluxerUsername,
  type FluxerAdminClient,
} from "./fluxer-admin-client.js";

export interface FluxerOidcOptions {
  /** Public origin of the OrgMap shell (e.g. https://orgmap.example.org). */
  publicOrigin: string;
  /** External issuer URL that Fluxer discovers (defaults to `${publicOrigin}/api/v1/fluxer-oidc`). */
  issuerUrl?: string;
  /** Directory to persist fluxer-oidc.key (mode 0600). Ephemeral in-memory key if omitted. */
  dataDir?: string;
  /** Multi-org Fluxer admin client (provides publicOrigin & OIDC client credentials). */
  client: FluxerAdminClient;
}

interface FluxerGrantBinding {
  organizationId: string;
  memberId: string;
  accountId: string;
  guildId: string;
  fluxerUserId: string;
  subject: string;
  tokenHash: string;
}

interface AccessTokenRecord {
  grant: FluxerGrantBinding;
  preferredUsername: string;
  displayName: string;
  expiresAt: number;
}

interface AuthCodeRecord extends AccessTokenRecord {
  nonce: string;
  codeChallenge: string;
}

const SNOWFLAKE = /^[1-9][0-9]{15,19}$/;
const TOKEN_TTL_MS = 60_000;
const CODE_TTL_MS = 60_000;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

async function loadOrCreateSigningKey(dataDir?: string): Promise<{
  privateKey: KeyObject;
  publicKey: KeyObject;
  kid: string;
}> {
  let pem: string | undefined;
  const keyPath = dataDir ? join(dataDir, "fluxer-oidc.key") : undefined;
  if (keyPath) {
    try {
      pem = await readFile(keyPath, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") throw error;
    }
  }
  let privateKey: KeyObject;
  if (pem) {
    privateKey = createPrivateKey(pem);
  } else {
    const pair = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    privateKey = createPrivateKey(pair.privateKey);
    if (keyPath) {
      await mkdir(dirname(keyPath), { recursive: true });
      await writeFile(keyPath, pair.privateKey, { mode: 0o600 });
    }
  }
  const publicKey = createPublicKey(privateKey);
  const spki = publicKey.export({ type: "spki", format: "der" });
  const kid = createHash("sha256").update(spki).digest("hex").slice(0, 32);
  return { privateKey, publicKey, kid };
}

function parseFormEncoded(body: unknown): Record<string, string> {
  if (typeof body === "string") {
    return Object.fromEntries(new URLSearchParams(body).entries());
  }
  if (body && typeof body === "object") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  }
  return {};
}

function extractClientAuth(
  request: FastifyRequest,
  form: Record<string, string>,
): { clientId: string; clientSecret: string } | null {
  const header = request.headers.authorization;
  if (typeof header === "string" && header.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
      const colon = decoded.indexOf(":");
      if (colon > 0) {
        return {
          clientId: decodeURIComponent(decoded.slice(0, colon)),
          clientSecret: decodeURIComponent(decoded.slice(colon + 1)),
        };
      }
    } catch {
      return null;
    }
  }
  if (typeof form.client_id === "string" && typeof form.client_secret === "string") {
    return { clientId: form.client_id, clientSecret: form.client_secret };
  }
  return null;
}

function denyGate(reply: FastifyReply) {
  return reply
    .code(403)
    .header("content-type", "text/html; charset=utf-8")
    .header("cache-control", "no-store")
    .send(
      '<!doctype html><html lang="pt-BR"><meta name=viewport content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;padding:2rem;text-align:center;color:CanvasText;background:Canvas;color-scheme:light dark}</style><h2>Entrada interrompida</h2><p>Confira sua sessão no OrgMap e use “Reiniciar entrada”.</p></html>',
    );
}

async function currentFluxerGrant(binding: FluxerGrantBinding, expectedRevision?: number) {
  const { organizationId, guildId, memberId, accountId, subject, fluxerUserId, tokenHash } = binding;
  return transaction(async (c) => {
    await c.query(
      "SELECT set_config('orgmap.organization_id',$1,true), set_config('orgmap.collaboration_member_id',$2,true)",
      [organizationId, memberId],
    );
    const org = await lockOrganizationIfActive(c, organizationId);
    if (!org || (expectedRevision !== undefined && org.authorization_revision !== expectedRevision)) return false;
    const result = await c.query(
      `SELECT 1 FROM members m
         JOIN sessions sess ON sess.account_id = m.account_id
         JOIN collaboration_settings s ON s.organization_id = m.organization_id
         JOIN collaboration_fluxer_guilds g ON g.organization_id = m.organization_id
         JOIN collaboration_fluxer_identities i ON i.organization_id = m.organization_id AND i.member_id = m.id
        WHERE m.organization_id = $1 AND g.guild_id = $2 AND m.id = $3
          AND m.account_id = $4 AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
          AND g.status = 'ACTIVE' AND 'chat' = ANY(s.enabled)
          AND i.account_id = $4 AND i.oidc_subject = $5 AND i.fluxer_user_id = $6
          AND i.guild_member_synced_at IS NOT NULL AND i.revoked_at IS NULL
          AND sess.token_hash = $7 AND sess.expires_at > clock_timestamp()
          AND EXISTS (SELECT 1 ${accessibleFluxerChannels})
        FOR SHARE OF sess`,
      [organizationId, guildId, memberId, accountId, subject, fluxerUserId, tokenHash],
    );
    return result.rowCount === 1;
  }).catch(() => false);
}

async function resolveSessionForGuild(
  sessionToken: string,
  guildId: string,
  client: FluxerAdminClient,
) {
  if (!sessionToken || !SNOWFLAKE.test(guildId)) return null;
  const started = performance.now();
  const tokenHash = digest(sessionToken);
  const candidates = await transaction(async (c) => {
    const account = (
      await c.query<{ id: string; display_name: string }>(
        `SELECT a.id, a.display_name
           FROM sessions s
           JOIN accounts a ON a.id = s.account_id
          WHERE s.token_hash = $1 AND s.expires_at > clock_timestamp()`,
        [tokenHash],
      )
    ).rows[0];
    if (!account) return null;
    await c.query("SELECT set_config('orgmap.account_id',$1,true)", [account.id]);
    const memberships = (
      await c.query<{ organization_id: string; member_id: string }>(
        `SELECT m.organization_id, m.id AS member_id
           FROM members m
           JOIN organization_lifecycle l
             ON l.organization_id = m.organization_id AND l.state = 'ACTIVE'
          WHERE m.account_id = $1 AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
          ORDER BY m.organization_id`,
        [account.id],
      )
    ).rows;
    return { account, memberships };
  });
  if (!candidates) return null;
  const { account, memberships } = candidates;

  for (const membership of memberships) {
    const matched = await transaction(async (c) => {
      await c.query("SELECT set_config('orgmap.organization_id',$1,true)", [
        membership.organization_id,
      ]);
      const org = await lockOrganizationIfActive(c, membership.organization_id);
      if (!org) return null;
      const member = (
        await c.query(
          `SELECT m.id, m.organization_id, m.account_id, m.status, m.member_type, m.org_role,
                  (i.fluxer_user_id IS NOT NULL AND i.guild_member_synced_at IS NOT NULL AND i.revoked_at IS NULL)
                    AS already_linked
             FROM members m
             JOIN collaboration_fluxer_guilds g ON g.organization_id = m.organization_id
             JOIN collaboration_settings s ON s.organization_id = m.organization_id
             LEFT JOIN collaboration_fluxer_identities i
               ON i.organization_id = m.organization_id AND i.member_id = m.id AND i.account_id = m.account_id
            WHERE m.organization_id = $1 AND g.guild_id = $2 AND m.id = $3 AND m.account_id = $4
              AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
              AND g.status = 'ACTIVE' AND 'chat' = ANY(s.enabled)`,
          [membership.organization_id, guildId, membership.member_id, account.id],
        )
      ).rows[0];
      if (!member) return null;
      const provision = await prepareMultiOrgFluxerProvisioning({ c, org, member, account }, client);
      return provision ? { revision: org.authorization_revision, provision, alreadyLinked: member.already_linked } : null;
    });
    if (!matched) continue;

    // Provisioning and any remote repair must run outside PostgreSQL locks.
    const provisionStarted = performance.now();
    const identity = await matched.provision().catch(() => undefined);
    if (!identity || identity.guildId !== guildId) return null;
    const grant = {
      organizationId: membership.organization_id,
      memberId: membership.member_id,
      accountId: account.id,
      guildId,
      fluxerUserId: identity.fluxerUserId,
      subject: identity.oidcSubject,
      tokenHash,
    };
    const confirmStarted = performance.now();
    if (!(await currentFluxerGrant(grant, matched.revision))) return null;

    const displayName = account.display_name || "Pessoa OrgMap";
    return {
      grant,
      displayName,
      preferredUsername: sanitizeFluxerUsername(displayName, grant.memberId),
      timing: [
        `orgmap-fluxer-resolve;dur=${(provisionStarted - started).toFixed(1)}`,
        `orgmap-fluxer-provision;dur=${(confirmStarted - provisionStarted).toFixed(1)};desc="${matched.alreadyLinked ? "linked" : "initial-or-repair"}"`,
        `orgmap-fluxer-confirm;dur=${(performance.now() - confirmStarted).toFixed(1)}`,
      ].join(", "),
    };
  }
  return null;
}

export async function registerFluxerOidc(
  app: FastifyInstance,
  options: FluxerOidcOptions,
): Promise<void> {
  const publicOrigin = new URL(options.publicOrigin).origin;
  const fluxerOrigin = options.client.publicOrigin;
  const expectedCallback = `${fluxerOrigin}/auth/sso/callback`;
  const issuer = (options.issuerUrl ?? `${publicOrigin}/api/v1/fluxer-oidc`).replace(/\/+$/, "");

  const { privateKey, publicKey, kid } = await loadOrCreateSigningKey(options.dataDir);
  const publicJwk = {
    ...(await exportJWK(publicKey)),
    kid,
    alg: "RS256",
    use: "sig",
  };

  const codes = new Map<string, AuthCodeRecord>();
  const tokens = new Map<string, AccessTokenRecord>();

  function pruneExpired() {
    const now = Date.now();
    for (const [k, v] of codes) if (v.expiresAt <= now) codes.delete(k);
    for (const [k, v] of tokens) if (v.expiresAt <= now) tokens.delete(k);
  }

  await app.register(async (scope) => {
    scope.get("/api/v1/fluxer-oidc/.well-known/openid-configuration", async (_req, reply) => {
      reply.header("cache-control", "no-store");
      return {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        userinfo_endpoint: `${issuer}/userinfo`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
        scopes_supported: ["openid", "profile"],
      };
    });

    scope.get("/api/v1/fluxer-oidc/jwks", async (_req, reply) => {
      reply.header("cache-control", "no-store");
      return { keys: [publicJwk] };
    });

    // Direct /authorize rejects unmediated top-level browser visits; embedded
    // flow goes through /orgmap-oidc same-origin iframe gate.
    scope.get("/api/v1/fluxer-oidc/authorize", async (_req, reply) => {
      return reply.code(400).send({ error: "invalid_request", error_description: "Use /orgmap-oidc" });
    });

    scope.get("/orgmap-oidc", async (request, reply) => {
      const nonce = randomBytes(24).toString("base64");
      reply.header("cache-control", "no-store");
      reply.header("referrer-policy", "same-origin");
      reply.header(
        "content-security-policy",
        `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self' ${fluxerOrigin}; frame-ancestors 'self'; style-src 'unsafe-inline'`,
      );
      if (
        request.headers["sec-fetch-dest"] !== "iframe" ||
        request.url.length > 4096
      ) {
        return denyGate(reply);
      }
      return reply
        .code(200)
        .header("content-type", "text/html; charset=utf-8")
        .send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<title>Canais</title>
<form method="post"><input type="hidden" name="guild_id" value=""></form>
<p role="status">Conectando ao OrgMap…</p>
<script nonce="${nonce}">
  const frame = window.frameElement;
  const match = frame && /^orgmap-guild-([1-9][0-9]{15,19})$/.exec(frame.name);
  if (frame && match && frame.matches('iframe[data-orgmap-sso="ready"]') &&
      frame.contentWindow === window && parent.location.origin === location.origin) {
    document.querySelector('input[name="guild_id"]').value = match[1];
    document.forms[0].requestSubmit();
  } else {
    document.querySelector('p').textContent = 'Abra Canais pelo OrgMap para continuar.';
  }
</script></html>`);
    });

    scope.post("/orgmap-oidc", async (request, reply) => {
      reply.header("cache-control", "no-store");
      reply.header("referrer-policy", "same-origin");
      if (
        request.headers.origin !== publicOrigin ||
        request.headers["sec-fetch-site"] !== "same-origin" ||
        request.headers["sec-fetch-dest"] !== "iframe" ||
        request.url.length > 4096
      ) {
        return denyGate(reply);
      }

      const query = new URL(request.url, publicOrigin).searchParams;
      const form = parseFormEncoded(request.body);
      const guildId = form.guild_id ?? "";
      const creds = await options.client.getCredentials().catch(() => null);
      if (!creds) return denyGate(reply);

      const responseType = query.get("response_type");
      const clientId = query.get("client_id");
      const redirectUri = query.get("redirect_uri");
      const state = query.get("state") ?? "";
      const nonce = query.get("nonce") ?? "";
      const codeChallenge = query.get("code_challenge") ?? "";
      const challengeMethod = query.get("code_challenge_method");
      const scopeParam = (query.get("scope") ?? "").split(/\s+/).filter(Boolean);

      if (
        responseType !== "code" ||
        !clientId ||
        !safeEqual(clientId, creds.oidcClientId) ||
        redirectUri !== expectedCallback ||
        !/^[A-Za-z0-9._~-]{8,256}$/.test(state) ||
        !/^[A-Za-z0-9._~-]{8,256}$/.test(nonce) ||
        !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge) ||
        challengeMethod !== "S256" ||
        !scopeParam.includes("openid")
      ) {
        return denyGate(reply);
      }

      const sessionCookie = request.cookies?.orgmap_session;
      if (!sessionCookie) return denyGate(reply);

      const resolved = await resolveSessionForGuild(sessionCookie, guildId, options.client);
      if (!resolved) return denyGate(reply);

      pruneExpired();
      const code = randomToken();
      codes.set(code, {
        grant: resolved.grant,
        preferredUsername: resolved.preferredUsername,
        displayName: resolved.displayName,
        nonce,
        codeChallenge,
        expiresAt: Date.now() + CODE_TTL_MS,
      });

      reply.header("Server-Timing", resolved.timing);
      const callbackUrl = new URL(expectedCallback);
      callbackUrl.searchParams.set("code", code);
      callbackUrl.searchParams.set("state", state);
      return reply.code(303).redirect(callbackUrl.href);
    });

    scope.post("/api/v1/fluxer-oidc/token", async (request, reply) => {
      reply.header("cache-control", "no-store");
      reply.header("pragma", "no-cache");
      const form = parseFormEncoded(request.body);
      const auth = extractClientAuth(request, form);
      const creds = await options.client.getCredentials().catch(() => null);
      if (
        !creds ||
        !auth ||
        !safeEqual(auth.clientId, creds.oidcClientId) ||
        !safeEqual(auth.clientSecret, creds.oidcClientSecret)
      ) {
        return reply.code(401).send({ error: "invalid_client" });
      }

      if (
        form.grant_type !== "authorization_code" ||
        form.redirect_uri !== expectedCallback ||
        !form.code ||
        !form.code_verifier
      ) {
        return reply.code(400).send({ error: "invalid_request" });
      }

      pruneExpired();
      const record = codes.get(form.code);
      codes.delete(form.code);
      if (!record || record.expiresAt <= Date.now()) {
        return reply.code(400).send({ error: "invalid_grant" });
      }
      if (!safeEqual(sha256Base64Url(form.code_verifier), record.codeChallenge)) {
        return reply.code(400).send({ error: "invalid_grant" });
      }

      if (!(await currentFluxerGrant(record.grant))) {
        return reply.code(400).send({ error: "invalid_grant" });
      }

      const syntheticEmail = `${record.preferredUsername}@orgmap.internal`;
      const idToken = await new SignJWT({
        nonce: record.nonce,
        preferred_username: record.preferredUsername,
        name: record.displayName,
        email: syntheticEmail,
        email_verified: true,
      })
        .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
        .setIssuer(issuer)
        .setSubject(record.grant.subject)
        .setAudience(creds.oidcClientId)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);

      const accessToken = randomToken();
      tokens.set(accessToken, {
        grant: record.grant,
        preferredUsername: record.preferredUsername,
        displayName: record.displayName,
        expiresAt: Date.now() + TOKEN_TTL_MS,
      });

      return {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: Math.floor(TOKEN_TTL_MS / 1000),
        id_token: idToken,
      };
    });

    scope.get("/api/v1/fluxer-oidc/userinfo", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const header = request.headers.authorization;
      if (typeof header !== "string" || !header.startsWith("Bearer ")) {
        return reply.code(401).send({ error: "invalid_token" });
      }
      pruneExpired();
      const token = header.slice(7).trim();
      const record = tokens.get(token);
      if (!record || record.expiresAt <= Date.now() || !(await currentFluxerGrant(record.grant))) {
        tokens.delete(token);
        return reply.code(401).send({ error: "invalid_token" });
      }
      return {
        sub: record.grant.subject,
        preferred_username: record.preferredUsername,
        name: record.displayName,
        email: `${record.preferredUsername}@orgmap.internal`,
        email_verified: true,
      };
    });
  });
}
