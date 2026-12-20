import test, { after } from "node:test";
import { pool } from "../../server/src/db.js";
after(async () => { await pool.end(); });
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createLocalJWKSet, jwtVerify } from "jose";
import pg from "pg";
import { buildApp } from "../../server/src/app.js";
import { createOrgMapIntegration } from "../../server/integration/index.js";
import { createFluxerAdminClient } from "../../server/modules/collaboration/fluxer-admin-client.js";
import { fluxerOidcSubject, fluxerViewerFingerprint } from "../../server/modules/collaboration/fluxer-provisioner.js";

function cookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const found = list.map((c) => String(c).split(";")[0]).find((c) => c.startsWith("orgmap_session="));
  assert.ok(found, "orgmap_session cookie expected");
  return found;
}

test("multi-org Fluxer provisioning, per-member OIDC isolation, and member kick on suspension", async () => {
  const providerId = "39575f8b02bdbb2b3579dd2bad926370";
  const adminKey = "admin_" + randomBytes(24).toString("hex");
  const sessionToken = "flx_" + randomBytes(24).toString("base64url");
  const oidcClientId = "orgmap-fluxer-test";
  const oidcClientSecret = randomBytes(32).toString("hex");

  let nextSnowflake = 1380000000000000001n + BigInt(randomBytes(4).readUInt32BE()) * 10000n;
  const allocId = () => (nextSnowflake++).toString();

  const guilds = new Map<string, { id: string; name: string; defaultChannelId: string; members: Set<string> }>();
  const users = new Map<string, { id: string; username: string; subject?: string }>();
  const subjectToUser = new Map<string, string>();
  const kicks: Array<{ guildId: string; userId: string }> = [];
  let remoteCalls = 0;

  const fakeFluxer = createServer(async (req, res) => {
    remoteCalls++;
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const bodyText = Buffer.concat(chunks).toString("utf8");
    const jsonBody = bodyText ? JSON.parse(bodyText) : {};
    const auth = req.headers.authorization;

    const send = (status: number, data?: unknown) => {
      res.writeHead(status, data === undefined ? {} : { "content-type": "application/json" });
      res.end(data === undefined ? "" : JSON.stringify(data));
    };

    if (req.method === "GET" && url.pathname === "/.well-known/fluxer") {
      return send(200, { sso: { enabled: true, provider_trait: `sso_provider:${providerId}` } });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/guilds") {
      if (auth !== sessionToken) return send(401, { code: "UNAUTHORIZED" });
      const id = allocId();
      const defaultChannelId = allocId();
      guilds.set(id, { id, name: jsonBody.name, defaultChannelId, members: new Set() });
      return send(200, { id, name: jsonBody.name });
    }
    const chanMatch = /^\/api\/v1\/guilds\/(\d+)\/channels$/.exec(url.pathname);
    if (chanMatch && req.method === "GET") {
      if (auth !== sessionToken) return send(401, { code: "UNAUTHORIZED" });
      const g = guilds.get(chanMatch[1]);
      if (!g) return send(404);
      return send(200, [{ id: g.defaultChannelId, type: 0, name: "geral" }]);
    }
    if (url.pathname.startsWith("/api/v1/admin/")) {
      const okAuth =
        req.method === "POST" && url.pathname === "/api/v1/admin/users"
          ? auth === sessionToken || auth === `Admin ${adminKey}`
          : auth === `Admin ${adminKey}`;
      if (!okAuth) return send(401, { code: "UNAUTHORIZED" });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/admin/sso-identities") {
      const sub = url.searchParams.get("subject") ?? "";
      const uid = subjectToUser.get(sub);
      return send(200, { sso_identity: uid ? { user_id: uid, provider_id: providerId, subject: sub } : null });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/admin/users") {
      const id = allocId();
      users.set(id, { id, username: jsonBody.username });
      return send(200, { user: { id, username: jsonBody.username } });
    }
    const bindMatch = /^\/api\/v1\/admin\/users\/(\d+)\/sso-identities$/.exec(url.pathname);
    if (bindMatch && req.method === "PUT") {
      const u = users.get(bindMatch[1]);
      if (!u) return send(404);
      u.subject = jsonBody.subject;
      subjectToUser.set(jsonBody.subject, u.id);
      return send(200, { sso_identities: [{ user_id: u.id, provider_id: providerId, subject: u.subject }] });
    }
    const memberMatch = /^\/api\/v1\/admin\/guilds\/(\d+)\/members\/(\d+)$/.exec(url.pathname);
    if (memberMatch && req.method === "PUT") {
      const g = guilds.get(memberMatch[1]);
      if (!g) return send(404);
      g.members.add(memberMatch[2]);
      return send(200, { success: true });
    }
    if (memberMatch && req.method === "DELETE") {
      const g = guilds.get(memberMatch[1]);
      if (!g) return send(404);
      g.members.delete(memberMatch[2]);
      kicks.push({ guildId: memberMatch[1], userId: memberMatch[2] });
      return send(204);
    }
    return send(404, { path: url.pathname });
  });

  await new Promise<void>((resolve) => fakeFluxer.listen(0, "127.0.0.1", resolve));
  const fluxerPort = (fakeFluxer.address() as AddressInfo).port;
  const fluxerApiOrigin = `http://127.0.0.1:${fluxerPort}`;
  const fluxerPublicOrigin = "https://chat.orgmap.test";
  const shellOrigin = "https://app.orgmap.test";

  const fluxerAdmin = createFluxerAdminClient({
    apiOrigin: fluxerApiOrigin,
    publicOrigin: fluxerPublicOrigin,
    credentials: {
      serviceUserId: "1380000000000000000",
      adminApiKey: adminKey,
      sessionToken,
      oidcClientId,
      oidcClientSecret,
    },
  });

  const prevOrigins = process.env.ALLOWED_ORIGINS;
  process.env.ALLOWED_ORIGINS = shellOrigin;
  const app = await buildApp(
    [
      createOrgMapIntegration({
        fluxerAdmin,
        fluxerOidc: {
          publicOrigin: shellOrigin,
        },
      }),
    ],
    { migrationMaxPrefix: 999 },
  );

  try {
    const suffix = randomBytes(4).toString("hex");
    // Register User 1 (owner of Org A and Org B) and User 2 (member of Org A only)
    const reg1 = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      headers: { origin: shellOrigin },
      payload: { email: `u1-${suffix}@example.test`, password: "Password123!", displayName: "Ana MultiOrg" },
    });
    assert.equal(reg1.statusCode, 201);
    const cookie1 = cookieOf(reg1);
    const csrf1 = reg1.json().data.csrfToken as string;

    const reg2 = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      headers: { origin: shellOrigin },
      payload: { email: `u2-${suffix}@example.test`, password: "Password123!", displayName: "Bruno OrgA" },
    });
    assert.equal(reg2.statusCode, 201);
    const cookie2 = cookieOf(reg2);
    const csrf2 = reg2.json().data.csrfToken as string;

    // Create Org A and Org B as User 1
    const orgARes = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": `org-a-${suffix}` },
      payload: { name: "Organizacao Alpha", locale: "pt-BR", timeZone: "America/Sao_Paulo" },
    });
    assert.equal(orgARes.statusCode, 201);
    const orgA = orgARes.json().data.organization.id as string;
    const member1A = orgARes.json().data.membership.id as string;

    const orgBRes = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": `org-b-${suffix}` },
      payload: { name: "Organizacao Beta", locale: "pt-BR", timeZone: "America/Sao_Paulo" },
    });
    assert.equal(orgBRes.statusCode, 201);
    const orgB = orgBRes.json().data.organization.id as string;
    const member1B = orgBRes.json().data.membership.id as string;

    // Invite User 2 to Org A
    const invRes = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/invitations`,
      headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": `inv-${suffix}` },
      payload: { email: `u2-${suffix}@example.test` },
    });
    assert.equal(invRes.statusCode, 201);
    const invDeliveryId = invRes.json().data.deliveryJobId as string;
    const adminPool = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
    const invToken = (await adminPool.query<{ token: string }>("SELECT token FROM invitation_delivery WHERE id=$1", [invDeliveryId])).rows[0].token;
    await adminPool.end();
    const acceptRes = await app.inject({
      method: "POST",
      url: "/api/v1/invitations/accept",
      headers: { origin: shellOrigin, cookie: cookie2, "x-csrf-token": csrf2, "idempotency-key": `acc-${suffix}` },
      payload: { token: invToken },
    });
    assert.equal(acceptRes.statusCode, 200);
    const member2A = acceptRes.json().data.membership.id as string;

    // Enable chat plugin independently in Org A and Org B
    for (const [orgId, key] of [[orgA, `chat-a-${suffix}`], [orgB, `chat-b-${suffix}`]] as const) {
      const en = await app.inject({
        method: "POST",
        url: `/api/v1/organizations/${orgId}/collaboration/settings`,
        headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": key },
        payload: { plugin: "chat", active: true },
      });
      assert.equal(en.statusCode, 200);
    }

    assert.equal(guilds.size, 2, "Each organization must provision its own dedicated Fluxer guild");

    for (const plugin of ["pages", "boards"]) {
      const en = await app.inject({
        method: "POST",
        url: `/api/v1/organizations/${orgA}/collaboration/settings`,
        headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": `en-${plugin}-${suffix}` },
        payload: { plugin, active: true },
      });
      assert.equal(en.statusCode, 200, en.body);
    }
    async function createRoom(kind: "page" | "board", personal: boolean) {
      const response = await app.inject({
        method: "POST",
        url: `/api/v1/organizations/${orgA}/collaboration/rooms`,
        headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": `res-${kind}-${suffix}` },
        payload: { kind, personal, title: personal ? "Notas pessoais" : "Quadro compartilhado" },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json().data.id as string;
    }
    const personal = await createRoom("page", true);
    const shared = await createRoom("board", false);

    // Local reads preserve room titles and their audience, without creating
    // memberships, provisioning identities or returning a chat grant.
    async function readResources(org: string, cookie: string, expected: string[]) {
      const before = remoteCalls;
      const response = await app.inject({
        method: "GET",
        url: `/api/v1/organizations/${org}/collaboration?scope=resources`,
        headers: { cookie },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(remoteCalls, before);
      const data = response.json().data;
      assert.deepEqual(Object.keys(data).sort(), ["enabled", "rooms"]);
      const rooms: { id: string; kind: string; title: string }[] = data.rooms;
      assert.deepEqual(rooms.filter(r => r.kind !== "channel").map(r => r.id).sort(), [...expected].sort());
      assert.ok(rooms.some(r => r.kind === "channel" && r.title === "Geral"));
      return rooms;
    }
    const inspect = (cookie: string, query = "?diagnostics=1") => app.inject({
      method: "GET", url: `/api/v1/organizations/${orgA}/collaboration/plugins${query}`, headers: { cookie },
    });
    const priorCalls = remoteCalls;
    const diagnosis = await inspect(cookie1);
    assert.equal(diagnosis.statusCode, 200);
    assert.equal(diagnosis.json().data.fluxerOrigin, fluxerPublicOrigin);
    assert.deepEqual(Object.keys(diagnosis.json().data).sort(), ["enabled", "fluxerOrigin"]);
    assert.equal((await inspect(cookie2)).statusCode, 403);
    assert.equal((await inspect(cookie2, "")).json().data.fluxerOrigin, undefined);
    assert.equal(remoteCalls, priorCalls);
    const resources1A = await readResources(orgA, cookie1, [personal, shared]);
    const resources1B = await readResources(orgB, cookie1, []);
    const resources2A = await readResources(orgA, cookie2, [shared]);
    assert.equal(subjectToUser.size, 0);

    const guildA = [...guilds.values()].find((guild) => guild.name === "Organizacao Alpha")!.id;
    const guildB = [...guilds.values()].find((guild) => guild.name === "Organizacao Beta")!.id;
    assert.notEqual(guildA, guildB);

    // Verify native Fastify OIDC discovery & JWKS
    const discRes = await app.inject({ method: "GET", url: "/api/v1/fluxer-oidc/.well-known/openid-configuration" });
    assert.equal(discRes.statusCode, 200);
    const disc = discRes.json();
    assert.equal(disc.issuer, `${shellOrigin}/api/v1/fluxer-oidc`);
    const jwksRes = await app.inject({ method: "GET", url: "/api/v1/fluxer-oidc/jwks" });
    assert.equal(jwksRes.statusCode, 200);
    const jwks = createLocalJWKSet(jwksRes.json());

    // Gate rejects direct top-level GET without sec-fetch-dest: iframe
    const badGate = await app.inject({ method: "GET", url: "/orgmap-oidc?state=12345678" });
    assert.equal(badGate.statusCode, 403);

    // Full PKCE S256 OIDC flow for User 1 entering Guild A
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const state = randomBytes(16).toString("hex");
    const nonce = randomBytes(16).toString("hex");
    const oidcQs = new URLSearchParams({
      response_type: "code",
      client_id: oidcClientId,
      redirect_uri: `${fluxerPublicOrigin}/auth/sso/callback`,
      scope: "openid profile",
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();

    const gateGet = await app.inject({
      method: "GET",
      url: `/orgmap-oidc?${oidcQs}`,
      headers: { "sec-fetch-dest": "iframe" },
    });
    assert.equal(gateGet.statusCode, 200);
    assert.match(gateGet.body, /orgmap-guild-/);

    const authorize = (cookie: string, guild: string) => app.inject({
      method: "POST",
      url: `/orgmap-oidc?${oidcQs}`,
      headers: {
        origin: shellOrigin,
        "sec-fetch-site": "same-origin",
        "sec-fetch-dest": "iframe",
        cookie,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: `guild_id=${guild}`,
    });
    assert.equal((await authorize(cookie2, guildB)).statusCode, 403);

    // The specialized issuer provisions the first account without a catalog read.
    const gatePost = await authorize(cookie1, guildA);
    assert.equal(gatePost.statusCode, 303, gatePost.body);
    assert.match(String(gatePost.headers["server-timing"]), /desc="initial-or-repair"/);
    assert.ok(subjectToUser.has(fluxerOidcSubject(orgA, member1A)));
    const linked = await authorize(cookie1, guildA);
    assert.equal(linked.statusCode, 303);
    assert.match(String(linked.headers["server-timing"]), /desc="linked"/);
    const laterCode = new URL(String(linked.headers.location)).searchParams.get("code")!;

    const redirect = new URL(String(gatePost.headers.location));
    assert.equal(redirect.origin + redirect.pathname, `${fluxerPublicOrigin}/auth/sso/callback`);
    assert.equal(redirect.searchParams.get("state"), state);
    const code = redirect.searchParams.get("code")!;
    assert.ok(code);

    // Fetch collaboration catalogs for User 1 in Org A and Org B, and User 2 in Org A
    const cat1A = (await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgA}/collaboration`,
      headers: { cookie: cookie1 },
    })).json().data;
    const cat1B = (await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgB}/collaboration`,
      headers: { cookie: cookie1 },
    })).json().data;
    const cat2A = (await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgA}/collaboration`,
      headers: { cookie: cookie2 },
    })).json().data;

    assert.deepEqual(resources1A, cat1A.rooms);
    assert.deepEqual(resources1B, cat1B.rooms);
    assert.deepEqual(resources2A, cat2A.rooms);
    assert.equal(cat1A.fluxerCreation, "spaces");
    assert.deepEqual(await readResources(orgA, cookie2, [shared]), cat2A.rooms);

    assert.equal(cat1A.fluxerOrigin, fluxerPublicOrigin);
    assert.equal(cat1B.fluxerOrigin, fluxerPublicOrigin);
    const route1A = Object.values(cat1A.fluxerRoutes as Record<string, string>)[0];
    const route1B = Object.values(cat1B.fluxerRoutes as Record<string, string>)[0];
    assert.equal(route1A.split("/")[2], guildA);
    assert.equal(route1B.split("/")[2], guildB);

    // Verify per-(org, member) identity isolation (D1)
    const sub1A = fluxerOidcSubject(orgA, member1A);
    const sub1B = fluxerOidcSubject(orgB, member1B);
    const sub2A = fluxerOidcSubject(orgA, member2A);
    const uid1A = subjectToUser.get(sub1A)!;
    const uid1B = subjectToUser.get(sub1B)!;
    const uid2A = subjectToUser.get(sub2A)!;
    assert.ok(uid1A && uid1B && uid2A);
    assert.notEqual(uid1A, uid1B, "Same OrgMap account in 2 orgs must have 2 isolated Fluxer identities");
    assert.equal(cat1A.fluxerViewer, fluxerViewerFingerprint(guildA, uid1A));
    assert.equal(cat1B.fluxerViewer, fluxerViewerFingerprint(guildB, uid1B));
    assert.equal(cat2A.fluxerViewer, fluxerViewerFingerprint(guildA, uid2A));
    assert.ok(guilds.get(guildA)!.members.has(uid1A));
    assert.ok(guilds.get(guildA)!.members.has(uid2A));
    assert.ok(guilds.get(guildB)!.members.has(uid1B));
    assert.ok(!guilds.get(guildB)!.members.has(uid2A));

    // Exchange code at /api/v1/fluxer-oidc/token with Basic auth + PKCE verifier
    const exchange = (code: string) => app.inject({
      method: "POST",
      url: "/api/v1/fluxer-oidc/token",
      headers: {
        authorization: `Basic ${Buffer.from(`${oidcClientId}:${oidcClientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `${fluxerPublicOrigin}/auth/sso/callback`,
        code_verifier: verifier,
      }).toString(),
    });
    const tokenRes = await exchange(code);
    assert.equal(tokenRes.statusCode, 200, tokenRes.body);
    const tokenPayload = tokenRes.json();
    const verified = await jwtVerify(tokenPayload.id_token, jwks, {
      issuer: `${shellOrigin}/api/v1/fluxer-oidc`,
      audience: oidcClientId,
    });
    assert.equal(verified.payload.sub, sub1A);
    assert.equal(verified.payload.nonce, nonce);

    const userInfo = () => app.inject({
      method: "GET",
      url: "/api/v1/fluxer-oidc/userinfo",
      headers: { authorization: `Bearer ${tokenPayload.access_token}` },
    });
    const userInfoRes = await userInfo();
    assert.equal(userInfoRes.statusCode, 200);
    assert.equal(userInfoRes.json().sub, sub1A);

    // Suspend User 2 in Org A -> immediate kick from Guild A
    const membersRes = await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgA}/members`,
      headers: { cookie: cookie1 },
    });
    const m2Row = (membersRes.json().data.items as Array<{ id: string; version: number }>).find((m) => m.id === member2A)!;
    const suspendRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${orgA}/members/${member2A}`,
      headers: {
        origin: shellOrigin,
        cookie: cookie1,
        "x-csrf-token": csrf1,
        "if-match": `"${m2Row.version}"`,
        "idempotency-key": `susp-${suffix}`,
      },
      payload: { status: "SUSPENDED" },
    });
    assert.equal(suspendRes.statusCode, 200);
    assert.ok(!guilds.get(guildA)!.members.has(uid2A), "Suspended member must be removed from Fluxer guild immediately");
    assert.deepEqual(kicks, [{ guildId: guildA, userId: uid2A }]);

    // An outstanding code and the userinfo token must respect a tenant revocation.
    const disabled = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/settings`,
      headers: { origin: shellOrigin, cookie: cookie1, "x-csrf-token": csrf1, "idempotency-key": `disable-${suffix}` },
      payload: { plugin: "chat", active: false },
    });
    assert.equal(disabled.statusCode, 200, disabled.body);
    assert.equal((await authorize(cookie1, guildA)).statusCode, 403);
    assert.equal((await exchange(laterCode)).json().error, "invalid_grant");
    assert.equal((await userInfo()).statusCode, 401);
    assert.equal((await authorize(cookie1, guildB)).statusCode, 303);

  } finally {
    await app.close();
    fakeFluxer.closeAllConnections();
    await new Promise<void>((r) => fakeFluxer.close(() => r()));
    if (prevOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevOrigins;
  }
});
