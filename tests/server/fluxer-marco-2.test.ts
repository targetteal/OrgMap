import test, { after } from "node:test";
import { pool } from "../../server/src/db.js";
after(async () => { await pool.end(); });
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { buildApp } from "../../server/src/app.js";
import { createOrgMapIntegration } from "../../server/integration/index.js";
import { createFluxerAdminClient } from "../../server/modules/collaboration/fluxer-admin-client.js";
import { fluxerOidcSubject } from "../../server/modules/collaboration/fluxer-provisioner.js";

function cookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const found = list.map((c) => String(c).split(";")[0]).find((c) => c.startsWith("orgmap_session="));
  assert.ok(found, "orgmap_session cookie expected");
  return found;
}

test("Marco 2: circle categories sync, nominal private channels with governance, and multi-org bot webhooks", async () => {
  const providerId = "49575f8b02bdbb2b3579dd2bad926371";
  const adminKey = "admin_" + randomBytes(24).toString("hex");
  const sessionToken = "flx_" + randomBytes(24).toString("base64url");
  const oidcClientId = "orgmap-fluxer-m2";
  const oidcClientSecret = randomBytes(32).toString("hex");

  let nextSnowflake = 1480000000000000001n + BigInt(randomBytes(4).readUInt32BE()) * 10000n;
  const allocId = () => (nextSnowflake++).toString();

  type FakeChannel = {
    id: string;
    guild_id: string;
    name: string;
    type: number;
    parent_id: string | null;
    url?: string;
    permission_overwrites?: Array<{ id: string; type: number; allow: string; deny: string }>;
  };
  type FakeWebhook = { id: string; token: string; guild_id: string; channel_id: string; name: string };

  const guilds = new Map<string, { id: string; name: string; defaultChannelId: string; members: Set<string> }>();
  const channels = new Map<string, FakeChannel>();
  const webhooks = new Map<string, FakeWebhook>();
  const webhookMessages: Array<{ webhookId: string; channelId: string; content: string; username?: string }> = [];
  const users = new Map<string, { id: string; username: string; subject?: string }>();
  const subjectToUser = new Map<string, string>();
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
      if (auth !== sessionToken) return send(401);
      const id = allocId();
      const defaultChannelId = allocId();
      guilds.set(id, { id, name: jsonBody.name, defaultChannelId, members: new Set() });
      channels.set(defaultChannelId, { id: defaultChannelId, guild_id: id, name: "geral", type: 0, parent_id: null });
      return send(200, { id, name: jsonBody.name });
    }
    const guildChans = /^\/api\/v1\/guilds\/(\d+)\/channels$/.exec(url.pathname);
    if (guildChans && req.method === "GET") {
      if (auth !== sessionToken) return send(401);
      const list = [...channels.values()].filter((c) => c.guild_id === guildChans[1]);
      return send(200, list);
    }
    if (guildChans && req.method === "POST") {
      if (auth !== sessionToken) return send(401);
      const id = allocId();
      const ch: FakeChannel = {
        id,
        guild_id: guildChans[1],
        name: jsonBody.name,
        type: jsonBody.type ?? 0,
        parent_id: jsonBody.parent_id ?? null,
        ...(jsonBody.url ? { url: jsonBody.url } : {}),
        ...(jsonBody.permission_overwrites ? { permission_overwrites: jsonBody.permission_overwrites } : {}),
      };
      channels.set(id, ch);
      return send(200, ch);
    }
    const singleChan = /^\/api\/v1\/channels\/(\d+)$/.exec(url.pathname);
    if (singleChan && req.method === "PATCH") {
      if (auth !== sessionToken) return send(401);
      const ch = channels.get(singleChan[1]);
      if (!ch) return send(404);
      if (jsonBody.name !== undefined) ch.name = jsonBody.name;
      if (jsonBody.parent_id !== undefined) ch.parent_id = jsonBody.parent_id;
      if (jsonBody.permission_overwrites !== undefined) ch.permission_overwrites = jsonBody.permission_overwrites;
      return send(200, ch);
    }
    const chanWebhooks = /^\/api\/v1\/channels\/(\d+)\/webhooks$/.exec(url.pathname);
    if (chanWebhooks && req.method === "GET") {
      if (auth !== sessionToken) return send(401);
      return send(200, [...webhooks.values()].filter(hook => hook.channel_id === chanWebhooks[1]));
    }
    if (chanWebhooks && req.method === "POST") {
      if (auth !== sessionToken) return send(401);
      const ch = channels.get(chanWebhooks[1]);
      if (!ch) return send(404);
      const wh: FakeWebhook = {
        id: allocId(),
        token: randomBytes(24).toString("base64url"),
        guild_id: ch.guild_id,
        channel_id: ch.id,
        name: jsonBody.name || "OrgMap Bot",
      };
      webhooks.set(wh.id, wh);
      return send(200, wh);
    }
    const execWh = /^\/api\/v1\/webhooks\/(\d+)\/([^/]+)$/.exec(url.pathname);
    if (execWh && req.method === "POST") {
      const wh = webhooks.get(execWh[1]);
      if (!wh || wh.token !== execWh[2]) return send(404);
      const msgId = allocId();
      webhookMessages.push({
        webhookId: wh.id,
        channelId: wh.channel_id,
        content: jsonBody.content,
        username: jsonBody.username,
      });
      return send(200, {
        id: msgId,
        channel_id: wh.channel_id,
        webhook_id: wh.id,
        author: { id: wh.id, bot: true, username: jsonBody.username ?? wh.name },
      });
    }
    if (/^\/api\/v1\/guilds\/\d+\/(roles|members)/.test(url.pathname)) {
      return send(200, req.method === "GET" ? [] : { id: allocId() });
    }
    if (url.pathname.startsWith("/api/v1/admin/")) {
      const okAuth =
        req.method === "POST" && url.pathname === "/api/v1/admin/users"
          ? auth === sessionToken || auth === `Admin ${adminKey}`
          : auth === `Admin ${adminKey}`;
      if (!okAuth) return send(401);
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
      return send(204);
    }
    return send(404, { path: url.pathname });
  });

  await new Promise<void>((resolve) => fakeFluxer.listen(0, "127.0.0.1", resolve));
  const fluxerPort = (fakeFluxer.address() as AddressInfo).port;
  const shellOrigin = "https://app.orgmap.test";
  const fluxerAdmin = createFluxerAdminClient({
    apiOrigin: `http://127.0.0.1:${fluxerPort}`,
    publicOrigin: "https://chat.orgmap.test",
    credentials: {
      serviceUserId: "1480000000000000000",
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
        fluxerOidc: { publicOrigin: shellOrigin },
      }),
    ],
    { migrationMaxPrefix: 999 },
  );

  try {
    const suffix = randomBytes(4).toString("hex");
    async function register(name: string, emailPrefix: string) {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        headers: { origin: shellOrigin },
        payload: { email: `${emailPrefix}-${suffix}@example.test`, password: "Password123!", displayName: name },
      });
      assert.equal(res.statusCode, 201);
      return { cookie: cookieOf(res), csrf: res.json().data.csrfToken as string, email: `${emailPrefix}-${suffix}@example.test` };
    }

    const ana = await register("Ana Gestora", "ana");
    const bruno = await register("Bruno Membro", "bruno");
    const carla = await register("Carla Membro", "carla");
    const davi = await register("Davi OutraOrg", "davi");

    // Org A (Ana owner) & Org B (Davi owner)
    const orgARes = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf, "idempotency-key": `m2-orga-${suffix}` },
      payload: { name: "Org Alpha M2", locale: "pt-BR", timeZone: "America/Sao_Paulo" },
    });
    assert.equal(orgARes.statusCode, 201);
    const orgA = orgARes.json().data.organization.id as string;
    const rootCircleA = orgARes.json().data.rootCircle.id as string;
    const anaMemberA = orgARes.json().data.membership.id as string;

    const orgBRes = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: { origin: shellOrigin, cookie: davi.cookie, "x-csrf-token": davi.csrf, "idempotency-key": `m2-orgb-${suffix}` },
      payload: { name: "Org Beta M2", locale: "pt-BR", timeZone: "America/Sao_Paulo" },
    });
    assert.equal(orgBRes.statusCode, 201);
    const daviMemberB = orgBRes.json().data.membership.id as string;

    async function inviteToOrgA(email: string, user: { cookie: string; csrf: string }, tag: string) {
      const inv = await app.inject({
        method: "POST",
        url: `/api/v1/organizations/${orgA}/invitations`,
        headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf, "idempotency-key": `inv-${tag}-${suffix}` },
        payload: { email },
      });
      assert.equal(inv.statusCode, 201);
      const deliveryId = inv.json().data.deliveryJobId as string;
      const adminPool = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
      const token = (await adminPool.query<{ token: string }>("SELECT token FROM invitation_delivery WHERE id=$1", [deliveryId])).rows[0].token;
      await adminPool.end();
      const acc = await app.inject({
        method: "POST",
        url: "/api/v1/invitations/accept",
        headers: { origin: shellOrigin, cookie: user.cookie, "x-csrf-token": user.csrf, "idempotency-key": `acc-${tag}-${suffix}` },
        payload: { token },
      });
      assert.equal(acc.statusCode, 200);
      return acc.json().data.membership.id as string;
    }

    const brunoMemberA = await inviteToOrgA(bruno.email, bruno, "bruno");
    const carlaMemberA = await inviteToOrgA(carla.email, carla, "carla");

    // Enable chat plugin in Org A
    const enableChat = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/settings`,
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf, "idempotency-key": `en-chat-${suffix}` },
      payload: { plugin: "chat", active: true },
    });
    assert.equal(enableChat.statusCode, 200);
    assert.equal(guilds.size, 1);
    const guildA = [...guilds.keys()][0];

    // 1. Circle creation -> auto Fluxer category (type 4) + default circle channel
    const circleRes = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/circles`,
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf, "idempotency-key": `circ1-${suffix}` },
      payload: { parentCircleId: rootCircleA, name: "Design & Produto", mode: "DIRECT" },
    });
    assert.equal(circleRes.statusCode, 201);
    const circleId = circleRes.json().data.circle.id as string;
    const circleVersion = circleRes.json().data.circle.version as number;

    const createdCats = [...channels.values()].filter((c) => c.guild_id === guildA && c.type === 4);
    assert.equal(createdCats.length, 1, "Creating a non-root circle must auto-provision a Fluxer category");
    assert.equal(createdCats[0].name, "Design & Produto");
    const catId = createdCats[0].id;
    const circleDefaultChans = [...channels.values()].filter((c) => c.parent_id === catId && c.type === 0);
    assert.equal(circleDefaultChans.length, 1);
    assert.equal(circleDefaultChans[0].name, "design-produto");

    // Rename circle -> updates Fluxer category name
    const renameRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/organizations/${orgA}/circles/${circleId}`,
      headers: {
        origin: shellOrigin,
        cookie: ana.cookie,
        "x-csrf-token": ana.csrf,
        "if-match": `"${circleVersion}"`,
        "idempotency-key": `circ-ren-${suffix}`,
      },
      payload: { name: "Design Core", mode: "DIRECT" },
    });
    assert.equal(renameRes.statusCode, 200);
    assert.equal(channels.get(catId)?.name, "Design Core");

    // 2. Governance & nominal private channel creation
    // Restrict channel creation policy to 'owners', then verify Bruno is denied
    const currentPolicy = (await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgA}/collaboration/channel-policy`,
      headers: { cookie: ana.cookie },
    })).json().data;
    const policyRes = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/channel-policy`,
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf, "idempotency-key": `pol-own-${suffix}` },
      payload: { mode: "owners", members: [], roles: [], revision: currentPolicy.revision },
    });
    assert.equal(policyRes.statusCode, 200);

    const brunoOpts = (await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgA}/collaboration/fluxer-spaces/options`,
      headers: { cookie: bruno.cookie },
    })).json().data;
    assert.equal(brunoOpts.canCreate, false);

    const brunoDenied = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/fluxer-spaces`,
      headers: { origin: shellOrigin, cookie: bruno.cookie, "x-csrf-token": bruno.csrf },
      payload: { name: "clandestino", type: 0, circleId, isPrivate: false },
    });
    assert.equal(brunoDenied.statusCode, 403);

    // Ana sees circle & active members
    const anaOpts = (await app.inject({
      method: "GET",
      url: `/api/v1/organizations/${orgA}/collaboration/fluxer-spaces/options`,
      headers: { cookie: ana.cookie },
    })).json().data;
    assert.equal(anaOpts.canCreate, true);
    assert.equal(anaOpts.general, true);
    assert.equal(anaOpts.circles.length, 1);
    assert.equal(anaOpts.circles[0].id, circleId);
    assert.equal(anaOpts.circles[0].categoryId, catId);
    assert.equal(anaOpts.members.length, 3);

    // Cross-org reader injection MUST fail with 403
    const crossOrgAttempt = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/fluxer-spaces`,
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf },
      payload: { name: "vazamento", type: 0, circleId, isPrivate: true, readerIds: [daviMemberB] },
    });
    assert.equal(crossOrgAttempt.statusCode, 403);

    // Ana creates private nominal channel for [Ana, Bruno] (excluding Carla) inside Design Core
    const privRes = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/fluxer-spaces`,
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf },
      payload: { name: "estrategia-restrita", type: 0, circleId, isPrivate: true, readerIds: [brunoMemberA] },
    });
    assert.equal(privRes.statusCode, 201);
    const privData = privRes.json().data;
    assert.equal(privData.categoryId, catId);
    assert.equal(privData.isPrivate, true);
    assert.ok(privData.roomId);

    const anaFluxerId = subjectToUser.get(fluxerOidcSubject(orgA, anaMemberA))!;
    const brunoFluxerId = subjectToUser.get(fluxerOidcSubject(orgA, brunoMemberA))!;
    assert.ok(anaFluxerId && brunoFluxerId);
    const privChan = channels.get(privData.channelId)!;
    assert.equal(privChan.parent_id, catId);
    assert.deepEqual(privChan.permission_overwrites, [
      { id: guildA, type: 0, allow: "0", deny: "1024" },
      { id: anaFluxerId, type: 1, allow: "1024", deny: "0" },
      { id: brunoFluxerId, type: 1, allow: "1024", deny: "0" },
    ]);

    // A missing route must not leave a discoverable room in either catalog,
    // a global search hit or a directly readable conversation.
    async function checkAudience(cookie: string, allowed: boolean) {
      const base = `/api/v1/organizations/${orgA}`;
      const get = (path: string) => app.inject({ method: "GET", url: base + path, headers: { cookie } });
      const full = await get("/collaboration");
      assert.equal(full.statusCode, 200);
      const catalog = full.json().data;
      assert.equal(catalog.fluxerRoutes[privData.roomId], allowed ? `/channels/${guildA}/${privData.channelId}` : undefined);
      const before = remoteCalls;
      const resources = await get("/collaboration?scope=resources");
      assert.equal(resources.statusCode, 200);
      assert.equal(remoteCalls, before);
      const search = await get("/platform/search?q=estrategia-restrita");
      assert.equal(search.statusCode, 200);
      const detail = await get("/collaboration/rooms/" + privData.roomId);
      const references = await get("/collaboration/rooms/" + privData.roomId + "/backlinks");
      assert.equal(references.statusCode, allowed ? 200 : 404);
      const hasTitle = (rooms: {id: string; title: string}[]) =>
        rooms.some(room => room.id === privData.roomId && room.title === "estrategia-restrita");
      assert.deepEqual({
        catalog: hasTitle(catalog.rooms),
        resources: hasTitle(resources.json().data.rooms),
        search: hasTitle(search.json().data.items),
        detail: detail.statusCode,
      }, { catalog: allowed, resources: allowed, search: allowed, detail: allowed ? 200 : 404 });
      if (!allowed) {
        for (const response of [full, resources, search, detail, references]) {
          assert.ok(!response.body.includes(privData.roomId));
          assert.ok(!response.body.includes("estrategia-restrita"));
        }
      }
    }
    await checkAudience(carla.cookie, false);
    await checkAudience(ana.cookie, true);
    await checkAudience(bruno.cookie, true);

    // 3. Multi-org channel bot installation & webhook delivery
    const botSecret = randomBytes(32).toString("hex");
    const botSecretHash = createHash("sha256").update(botSecret).digest("hex");
    const installBot = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/rooms/${privData.roomId}/agent-jobs/bots`,
      headers: { origin: shellOrigin, cookie: bruno.cookie, "x-csrf-token": bruno.csrf, "idempotency-key": `bot1-${suffix}` },
      payload: { label: "Sentinela Produto", secretHash: botSecretHash },
    });
    assert.equal(installBot.statusCode, 201);
    const botId = installBot.json().data.id as string;
    const botToken = `ombot_${botId}.${botSecret}`;

    // Deliver 2 messages via POST /api/v1/bots/fluxer-messages -> auto-creates 1 webhook and reuses it
    for (const msg of ["Resumo matinal #1", "Resumo vespertino #2"]) {
      const sendRes = await app.inject({
        method: "POST",
        url: "/api/v1/bots/fluxer-messages",
        headers: { authorization: `Bearer ${botToken}` },
        payload: { content: msg },
      });
      assert.equal(sendRes.statusCode, 201);
      assert.equal(sendRes.json().data.channelId, privData.channelId);
      assert.equal(sendRes.json().data.authorBot, true);
    }
    assert.equal(webhooks.size, 1, "Managed channel webhook must be created once and reused");
    assert.equal(webhookMessages.length, 2);
    assert.equal(webhookMessages[0].username, "Sentinela Produto");
    assert.equal(webhookMessages[0].content, "Resumo matinal #1");

    // Reject browser cookie + bearer mix (401) and wrong secret (401)
    const cookieMix = await app.inject({
      method: "POST",
      url: "/api/v1/bots/fluxer-messages",
      headers: { authorization: `Bearer ${botToken}`, cookie: bruno.cookie },
      payload: { content: "bloqueado" },
    });
    assert.equal(cookieMix.statusCode, 401);

    const badSecret = await app.inject({
      method: "POST",
      url: "/api/v1/bots/fluxer-messages",
      headers: { authorization: `Bearer ombot_${botId}.${"0".repeat(64)}` },
      payload: { content: "bloqueado" },
    });
    assert.equal(badSecret.statusCode, 401);

    // Update private audience: remove Bruno, add Carla -> Bruno's bot must now be DENIED (403) and Carla gets access!
    const updateAudience = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/rooms/${privData.roomId}/fluxer-audience`,
      headers: { origin: shellOrigin, cookie: ana.cookie, "x-csrf-token": ana.csrf },
      payload: { readerIds: [anaMemberA, carlaMemberA] },
    });
    assert.equal(updateAudience.statusCode, 200);

    const brunoBotAfterRemoval = await app.inject({
      method: "POST",
      url: "/api/v1/bots/fluxer-messages",
      headers: { authorization: `Bearer ${botToken}` },
      payload: { content: "não deveria passar" },
    });
    assert.equal(brunoBotAfterRemoval.statusCode, 403, "Bot owned by member removed from private channel audience must be denied");

    await checkAudience(bruno.cookie, false);
    await checkAudience(carla.cookie, true);

    // Being a reader does not grant control over a former reader's bot.
    const otherRevoke = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/rooms/${privData.roomId}/agent-jobs/bots/${botId}/revoke`,
      headers: { origin: shellOrigin, cookie: carla.cookie, "x-csrf-token": carla.csrf, "idempotency-key": `other-rev-${suffix}` },
      payload: {},
    });
    assert.equal(otherRevoke.statusCode, 404);

    // Revoking a bot blocks delivery immediately (401)
    const revokeBot = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/collaboration/rooms/${privData.roomId}/agent-jobs/bots/${botId}/revoke`,
      headers: { origin: shellOrigin, cookie: bruno.cookie, "x-csrf-token": bruno.csrf, "idempotency-key": `rev-${suffix}` },
      payload: {},
    });
    assert.equal(revokeBot.statusCode, 200);
    const revokedSend = await app.inject({
      method: "POST",
      url: "/api/v1/bots/fluxer-messages",
      headers: { authorization: `Bearer ${botToken}` },
      payload: { content: "revogado" },
    });
    assert.equal(revokedSend.statusCode, 401);

    // 4. Archive circle -> marks Fluxer category as archived without deleting messages
    const archiveCircle = await app.inject({
      method: "POST",
      url: `/api/v1/organizations/${orgA}/structure/${circleId}/archive`,
      headers: {
        origin: shellOrigin,
        cookie: ana.cookie,
        "x-csrf-token": ana.csrf,
        "if-match": `"${circleVersion + 1}"`,
        "idempotency-key": `arc-${suffix}`,
      },
      payload: {},
    });
    assert.equal(archiveCircle.statusCode, 200);
    assert.equal(channels.get(catId)?.name, "Design Core (arquivado)");
  } finally {
    await app.close();
    fakeFluxer.closeAllConnections();
    await new Promise<void>((r) => fakeFluxer.close(() => r()));
    if (prevOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevOrigins;
  }
});
