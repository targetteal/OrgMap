import { referenceHits } from "../../server/modules/collaboration/backlinks.js";
import { isolatedAgentFixture } from "./isolated-agent-fixture.js";
import { spawnSync } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Y from "yjs";

test("backlinks track current Yjs content and preserve board locations across reads", () => {
  const org = randomUUID(), dest = "abcd1234-0000-4000-8000-123456789abc";
  const page = new Y.Doc(), board = new Y.Doc();
  const content = page.getXmlFragment("default");
  const read = (target = dest) =>
    referenceHits(org, "page", Y.encodeStateAsUpdate(page), target);
  assert.deepEqual(read(), []);
  const ref = new Y.XmlElement("roomReference");
  ref.setAttribute("roomId", dest.toUpperCase());
  content.push([ref]);
  assert.deepEqual(read(), [{}]);
  assert.deepEqual(read(dest.toUpperCase()), [{}]);
  assert.deepEqual(read(randomUUID()), []);
  content.delete(0, 1);
  assert.deepEqual(read(), []);
  const cards = board.getMap<Y.Map<string>>("cards");
  const frames = board.getMap<string>("frames");
  const locate = () => referenceHits(org, "board", Y.encodeStateAsUpdate(board), dest);
  assert.deepEqual(locate(), []);
  assert.deepEqual(locate(), []);
  frames.set("f", "Roda");
  cards.set("c", new Y.Map<string>([["pageId", dest.toUpperCase()], ["frameId", "f"]]));
  for (let i = 0; i < 2; i++)
    assert.deepEqual(locate(), [{ cardId: "c", frame: "Roda" }]);
  frames.set("f", "Síntese");
  assert.deepEqual(locate(), [{ cardId: "c", frame: "Síntese" }]);
  cards.delete("c");
  assert.deepEqual(locate(), []);
  page.destroy();
  board.destroy();
});

test("collaboration protects archived conversations and persists shared documents", async (t) => {
  const adminUrl = new URL(
    process.env.MIGRATION_DATABASE_URL ??
      "postgres://orgmap_migrator:orgmap_local_only@127.0.0.1:55432/orgmap",
  );
  const runtimeUrl = new URL(
    process.env.DATABASE_URL ??
      "postgres://orgmap_app:orgmap_app_local_only@127.0.0.1:55432/orgmap",
  );
  for (const url of [adminUrl, runtimeUrl]) {
    assert.equal(url.protocol, "postgres:");
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  }
  const admin = new pg.Pool({ connectionString: adminUrl.href });
  const database = "orgmap_collaboration_" + randomUUID().replaceAll("-", "");
  const migrationUrl = new URL(adminUrl);
  migrationUrl.pathname = runtimeUrl.pathname = "/" + database;
  const previous = process.env.DATABASE_URL;
  let close = async () => {};
  let created = false;
  t.after(async () => {
    try {
      await close();
    } finally {
      try {
        if (created)
          await admin.query('DROP DATABASE "' + database + '" WITH (FORCE)');
      } finally {
        await admin.end();
      }
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });
  await admin.query('CREATE DATABASE "' + database + '"');
  created = true;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MIGRATION_DATABASE_URL: migrationUrl.href,
  };
  delete env.MIGRATION_SCOPE;
  delete env.MIGRATION_MAX_PREFIX;
  const migration = spawnSync(
    process.execPath,
    ["--import", "tsx", "server/src/migrate.ts"],
    { env, encoding: "utf8" },
  );
  assert.equal(migration.status, 0, migration.stderr);
  process.env.DATABASE_URL = runtimeUrl.href;
  const { buildApp } = await import("../../server/src/app.js");
  const { createOrgMapIntegration } =
    await import("../../server/integration/index.js");
  const { pool, transaction } = await import("../../server/src/db.js");
  close = () => pool.end();
  const gateway = isolatedAgentFixture();
  let externalRoom = "";
  let fluxerRoutes = "";
  let remoteChannelRead = async () => true;
  const fluxerGuild = "1123456789012345678";
  const fluxerSubject = "2123456789012345678";
  const requests: {commandId: string; instruction: string}[] = [];
  const blobsDirectory = await mkdtemp(join(tmpdir(), "orgmap-collaboration-files-"));
  t.after(() => rm(blobsDirectory, { recursive: true, force: true }));
  const app = await buildApp(
    [createOrgMapIntegration({
      blobsDirectory,
      collaborationAgents: gateway.directory,
      fluxer: {
        get routes() { return fluxerRoutes; },
        identity: () => ({ subject: fluxerSubject, port: { canReadChannel: () => remoteChannelRead() } }),
      },
      externalBots: (scope) => scope.roomId === externalRoom ? [{
        ...scope,
        id: "bot_escuta",
        label: "Escuta",
        description: "Assistente sintético",
        installationId: "installation-1",
        respond: async (request) => {
          requests.push(request);
          return {commandId: request.commandId, text: "Proposta externa"};
        },
      }] : [],
    })],
    {
      migrationMaxPrefix: 999,
    },
  );
  close = async () => {
    await app.close();
    await pool.end();
  };
  assert.equal(
    (await pool.query("SELECT current_database() AS name")).rows[0].name,
    database,
  );
  assert.equal((await app.inject("/api/ready")).statusCode, 200);

  type Actor = { id: string; cookie: string; csrf: string };
  function call(
    method: "GET" | "POST" | "PATCH",
    path: string,
    actor?: Actor,
    payload?: object,
    headers?: Record<string, string>,
  ) {
    return app.inject({
      method,
      url: "/api/v1" + path,
      payload,
      headers: {
        origin: "http://localhost:5173",
        "idempotency-key": randomUUID(),
        ...(actor ? { cookie: actor.cookie, "x-csrf-token": actor.csrf } : {}),
        ...headers,
      },
    });
  }
  function data(response: Awaited<ReturnType<typeof call>>, status = 200) {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  }
  async function actor(
    displayName: string,
    email = randomUUID() + "@test.example",
  ): Promise<Actor> {
    const r = await call("POST", "/auth/register", undefined, {
      email,
      password: "collaboration-fixture-123",
      displayName,
    });
    const registered = data(r, 201);
    const session = r.cookies.find(
      (cookie) => cookie.name === "orgmap_session",
    );
    assert.ok(session);
    return {
      id: registered.account.id,
      csrf: registered.csrfToken,
      cookie: session.name + "=" + session.value,
    };
  }

  const owner = await actor("Ana");
  const member = await actor("Bruno");
  const unrelated = await actor("Clara");
  const guest = await actor("Dani");
  const organization = data(
    await call("POST", "/organizations", owner, { name: "Oficina" }),
    201,
  );
  const other = data(
    await call("POST", "/organizations", unrelated, {
      name: "Outra organização",
    }),
    201,
  );
  const org = "/organizations/" + organization.organization.id;
  const base = org + "/collaboration";
  const otherBase =
    "/organizations/" + other.organization.id + "/collaboration";
  const add = async (a: Actor, memberType = "MEMBER") =>
    data(
      await call("POST", org + "/members", owner, {
        accountId: a.id,
        memberType,
      }),
      201,
    ).membership.id as string;
  const memberId = await add(member);
  const unrelatedId = await add(unrelated);
  const guestId = await add(guest, "GUEST");
  const ownerId = organization.membership.id;

  await t.test("retired chat operations have no HTTP handler", async () => {
    const target = "/rooms/" + randomUUID();
    for (const path of ["/message-search", "/activity", "/saved-messages", "/channel-sections",
      target + "/history", target + "/messages", target + "/read"]) {
      assert.equal((await call("POST", base + path, owner, {})).statusCode, 404, path);
    }
    for (const path of ["/activity", "/saved-messages", "/channel-sections", target + "/messages"]) {
      assert.equal((await call("GET", base + path, owner)).statusCode, 404, path);
    }
  });

  await t.test("module gates and owner settings", async () => {
    assert.deepEqual(data(await call("GET", base, owner)), {
      enabled: [],
      rooms: [],
    });
    assert.equal((await call("GET", base)).statusCode, 401);
    assert.equal((await call("GET", base, guest)).statusCode, 404);
    assert.equal((await call("GET", otherBase, owner)).statusCode, 404);
    assert.equal(
      (await call("POST", base + "/message-search", owner, { query: "roda" }))
        .statusCode,
      404,
    );
    assert.equal(
      (await call("POST", base + "/page-search", owner, {
        pages: [randomUUID()],
        query: "capítulo",
      })).statusCode,
      403,
    );
    assert.equal(
      (
        await call("POST", base + "/rooms", owner, {
          kind: "channel",
          title: "Geral",
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (await call("POST", base + "/settings", member, { enabled: ["chat"] }))
        .statusCode,
      403,
    );
    assert.equal(
      (await call("POST", base + "/settings", owner, { enabled: ["unknown"] }))
        .statusCode,
      400,
    );
    assert.deepEqual(
      data(
        await call("POST", base + "/settings", owner, {
          enabled: ["boards", "pages", "chat"],
        }),
      ),
      {
        enabled: ["chat", "pages", "boards"],
      },
    );
  });

  async function create(kind: string, title: string, a = owner) {
    return data(await call("POST", base + "/rooms", a, { kind, title }), 201)
      .id as string;
  }
  const organizationId = organization.organization.id;
  function withHistory(orgId: string, authorId: string, work: Parameters<typeof transaction>[0]) {
    return transaction(async (client) => {
      await client.query(
        "SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
        [orgId, authorId],
      );
      return work(client);
    });
  }
  async function historicalRoom(title: string, peer?: string, orgId = organizationId, authorId = ownerId) {
    const roomId = randomUUID();
    const [first, second] = peer ? [authorId, peer].sort() : [null, null];
    await withHistory(orgId, authorId, (client) => client.query(
      "INSERT INTO collaboration_rooms (organization_id,id,kind,title,dm_first,dm_second) VALUES ($1,$2,$3,$4,$5,$6)",
      [orgId, roomId, peer ? "dm" : "channel", title, first, second],
    ));
    return roomId;
  }
  async function historicalMessage(roomId: string, content: string, parentId?: string, orgId = organizationId, authorId = ownerId) {
    const messageId = randomUUID();
    await withHistory(orgId, authorId, (client) => client.query(
      "INSERT INTO collaboration_messages (organization_id,room_id,id,author_id,text,parent_id) VALUES ($1,$2,$3,$4,$5,$6)",
      [orgId, roomId, messageId, authorId, content, parentId ?? null],
    ));
    return messageId;
  }
  const channel = "/rooms/" + (await historicalRoom("Geral"));
  const page = "/rooms/" + (await create("page", "Manual"));
  const board = "/rooms/" + (await create("board", "Oficina"));
  const dmId = await historicalRoom("Bruno", memberId);
  const dm = "/rooms/" + dmId;

  await t.test("fixed Fluxer authorization revalidates the tenant and channel bindings after the remote probe", async () => {
    const path = base + "/fluxer-authorization";
    const mappedRoomId = channel.split("/").at(-1)!;
    fluxerRoutes = JSON.stringify({
      org: organizationId,
      guild: fluxerGuild,
      members: [ownerId],
      channels: { [mappedRoomId]: "3123456789012345678" },
    });
    const authorized = await call("GET", path, owner);
    assert.equal(authorized.headers["cache-control"], "no-store");
    assert.match(String(authorized.headers["server-timing"]), /orgmap-fluxer-probe;dur=/);
    assert.deepEqual(data(authorized), {
      accountId: owner.id,
      memberId: ownerId,
      fluxerViewer: createHash("sha256").update(`orgmap-fluxer-v1:${fluxerGuild}:${fluxerSubject}`).digest("hex"),
    });
    assert.equal((await call("GET", path, member)).statusCode, 403);
    assert.equal((await call("GET", path, guest)).statusCode, 404);
    assert.equal((await call("GET", otherBase + "/fluxer-authorization", owner)).statusCode, 404);
    remoteChannelRead = async () => false;
    assert.equal((await call("GET", path, owner)).statusCode, 403);

    try {
      remoteChannelRead = async () => {
        data(await call("POST", base + "/settings", owner, { plugin: "chat", active: false }));
        return true;
      };
      assert.equal((await call("GET", path, owner)).statusCode, 403);
    } finally {
      fluxerRoutes = "";
      remoteChannelRead = async () => true;
      data(await call("POST", base + "/settings", owner, { plugin: "chat", active: true }));
    }
  });

  await t.test("archived conversation reads retain cursor order and tenant privacy", async () => {
    const root = await historicalMessage(dmId, "Arquivo privado");
    const reply = await historicalMessage(dmId, "Resposta arquivada", root, organizationId, memberId);
    const path = base + dm;
    const detail = data(await call("GET", path, member));
    assert.deepEqual(detail.messages.map((message: { id: string }) => message.id), [root, reply]);
    assert.deepEqual(data(await call("GET", path + "?after=" + root, owner)).messages.map((message: { id: string }) => message.id), [reply]);
    assert.equal(detail.messages[1].parentId, root);
    assert.equal((await call("GET", path + "?after=" + randomUUID(), owner)).statusCode, 404);
    assert.equal((await call("GET", path, unrelated)).statusCode, 404);
    assert.equal((await call("GET", otherBase + dm, owner)).statusCode, 404);
    assert.equal((await call("POST", path + "/messages", owner, { text: "Nova" })).statusCode, 404);
    assert.equal((await call("POST", path + "/messages/" + reply + "/edit", member, { text: "Editada" })).statusCode, 404);
    assert.equal((await call("POST", path + "/messages/" + reply + "/remove", member, {})).statusCode, 404);
  });

  await t.test(
    "each plugin switch preserves concurrent choices and all eight activation states isolate existing content",
    async () => {
      const group = data(
        await call("POST", "/organizations", owner, {
          name: "Ativações independentes",
        }),
        201,
      );
      const tenant = "/organizations/" + group.organization.id;
      data(
        await call("POST", tenant + "/members", owner, { accountId: member.id }),
        201,
      );
      const root = tenant + "/collaboration";
      const setPlugin = (plugin: string, active: boolean, who = owner) =>
        call("POST", root + "/settings", who, { plugin, active });
      const read = async () =>
        data(await call("GET", root + "/plugins", member)).enabled;
      const modules = ["chat", "pages", "boards"];
      for (const payload of [
        { plugin: "boards" },
        { active: true },
        { plugin: "unknown", active: true },
        { plugin: "chat", active: "true" },
        { plugin: "chat", active: true, enabled: [] },
      ]) {
        assert.equal(
          (await call("POST", root + "/settings", owner, payload)).statusCode,
          400,
        );
      }
      assert.equal((await setPlugin("boards", true, member)).statusCode, 403);
      assert.deepEqual(await read(), []);
      const pair = await Promise.all([
        setPlugin("chat", true),
        setPlugin("boards", true),
      ]);
      for (const result of pair) data(result);
      assert.deepEqual(await read(), ["chat", "boards"]);
      data(await setPlugin("chat", true));
      assert.deepEqual(data(await setPlugin("pages", true)).enabled, modules);
      const createRoom = async (kind: string, personal = false) =>
        data(
          await call("POST", root + "/rooms", owner, {
            kind,
            title: "Teste " + kind,
            personal,
          }),
          201,
        ).id as string;
      const channelId = await historicalRoom("Teste channel", undefined, group.organization.id, group.membership.id),
        pageId = await createRoom("page"),
        boardId = await createRoom("board");
      const personal = await createRoom("page", true);
      const privateBoard = await createRoom("board", true);
      const pageDoc = new Y.Doc(),
        boardDoc = new Y.Doc();
      const paragraph = new Y.XmlElement("paragraph");
      pageDoc.getXmlFragment("default").push([paragraph]);
      paragraph.push([new Y.XmlText("Texto preservado")]);
      const reference = new Y.XmlElement("roomReference");
      reference.setAttribute("roomId", channelId);
      pageDoc.getXmlFragment("default").push([reference]);
      const cardId = randomUUID();
      boardDoc.getMap("cards").set(
        cardId,
        new Y.Map<unknown>([
          ["x", 30],
          ["y", 80],
          ["pageId", pageId],
        ]),
      );
      const encode = (doc: Y.Doc) =>
        Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
      await historicalMessage(channelId, "Mensagem preservada", undefined, group.organization.id, group.membership.id);
      const entries = [
        {
          plugin: "chat",
          id: channelId,
          endpoint: "/messages",
          payload: { text: "Mensagem preservada" },
        },
        {
          plugin: "pages",
          id: pageId,
          endpoint: "/updates",
          payload: { update: encode(pageDoc) },
        },
        {
          plugin: "boards",
          id: boardId,
          endpoint: "/updates",
          payload: { update: encode(boardDoc) },
        },
      ].map((x) => ({
        ...x,
        path: root + "/rooms/" + x.id,
        key: { "idempotency-key": randomUUID() },
      }));
      pageDoc.destroy();
      boardDoc.destroy();
      const write = (x: (typeof entries)[number], replay = true) =>
        call(
          "POST",
          x.path + x.endpoint,
          member,
          x.payload,
          replay ? x.key : undefined,
        );
      for (const x of entries) if (x.plugin !== "chat") data(await write(x), 201);
      const baseline = data(await call("GET", base + "/plugins", member));
      // Gray code, starting and ending with all on. Each transition changes a single switch.
      let previous = 7;
      for (const mask of [6, 4, 5, 1, 0, 2, 3, 7]) {
        const changed = modules.findIndex(
          (_, i) => ((mask ^ previous) & (1 << i)) !== 0,
        );
        const active = modules.filter((_, i) => mask & (1 << i));
        assert.deepEqual(
          data(
            await setPlugin(modules[changed], active.includes(modules[changed])),
          ).enabled,
          active,
        );
        previous = mask;
        assert.deepEqual(await read(), active);
        const catalog = data(await call("GET", root, member));
        assert.deepEqual(catalog.enabled, active);
        assert.equal(!!catalog.channelCreation, active.includes("chat"));
        assert.deepEqual(
          catalog.rooms.map((x: { id: string }) => x.id).sort(),
          entries
            .filter((x) => active.includes(x.plugin))
            .map((x) => x.id)
            .sort(),
        );
        for (const [plugin, id] of [
          ["pages", personal],
          ["boards", privateBoard],
        ]) {
          const path = root + "/rooms/" + id;
          assert.equal((await call("GET", path, member)).statusCode, 404);
          assert.equal(
            (await call("GET", path, owner)).statusCode,
            active.includes(plugin) ? 200 : 403,
          );
        }
        for (const x of entries) {
          assert.equal(
            (await call("GET", base + "/rooms/" + x.id, member)).statusCode,
            404,
          );
          const response = await call("GET", x.path, member);
          if (!active.includes(x.plugin)) {
            for (const denied of [
              response,
              ...(x.plugin === "chat" ? [] : [await write(x), await write(x, false)]),
              await call("GET", x.path + "/backlinks", member),
            ]) {
              assert.equal(denied.statusCode, 403, denied.body);
              assert.equal(denied.json().error.code, "MODULE_DISABLED");
            }
            continue;
          }
          if (x.plugin === "chat") assert.equal((await write(x)).statusCode, 404);
          else data(await write(x), 201);
          const detail = data(response);
          if (x.plugin === "chat") {
            assert.deepEqual(
              detail.messages.map((m: { text: string }) => m.text),
              ["Mensagem preservada"],
            );
          } else {
            const recovered = new Y.Doc();
            for (const value of detail.updates)
              Y.applyUpdate(recovered, Buffer.from(value, "base64"));
            if (x.plugin === "pages")
              assert.match(
                recovered.getXmlFragment("default").toString(),
                /Texto preservado/,
              );
            else
              assert.equal(
                recovered
                  .getMap<Y.Map<unknown>>("cards")
                  .get(cardId)
                  ?.get("pageId"),
                pageId,
              );
            recovered.destroy();
          }
          const sources = data(
            await call("GET", x.path + "/backlinks", member),
          ).sources.map((r: { id: string }) => r.id);
          const expected =
            x.plugin === "chat" && active.includes("pages")
              ? [pageId]
              : x.plugin === "pages" && active.includes("boards")
                ? [boardId]
                : [];
          assert.deepEqual(sources, expected);
        }
        assert.deepEqual(
          data(await call("GET", base + "/plugins", member)),
          baseline,
        );
      }
    },
  );

  await t.test(
    "channel creation policy tracks current membership and local O2 roles for Fluxer",
    async () => {
      const orgData = data(
        await call("POST", "/organizations", owner, {
          name: "Política de canais",
        }),
        201,
      );
      const tenant = "/organizations/" + orgData.organization.id;
      const root = orgData.rootCircle.id;
      const localId = data(
        await call("POST", tenant + "/members", owner, { accountId: member.id }),
        201,
      ).membership.id;
      const api = tenant + "/collaboration",
        path = api + "/channel-policy";
      const post = (actor: Actor, body: object, key?: string) =>
        call(
          "POST",
          api + "/rooms",
          actor,
          body,
          key ? { "idempotency-key": key } : undefined,
        );
      const policy = (
        revision: number,
        mode: string,
        members: string[] = [],
        roles: object[] = [],
      ) => call("POST", path, owner, { revision, mode, members, roles });
      const channel = { kind: "channel", title: "escuta" };
      const scopes = async () =>
        data(await call("GET", api, member)).channelCreation;
      assert.equal((await call("GET", path, owner)).statusCode, 403);
      data(
        await call("POST", api + "/settings", owner, {
          enabled: ["chat", "pages", "boards"],
        }),
      );
      assert.deepEqual(await scopes(), { all: true, circles: [] });
      assert.equal((await call("GET", path, member)).statusCode, 403);
      assert.equal(
        (
          await call("POST", path, member, {
            mode: "members",
            revision: 0,
            members: [],
            roles: [],
          })
        ).statusCode,
        403,
      );
      assert.equal(data(await call("GET", path, owner)).rolesEnabled, false);
      assert.equal((await post(member, channel)).statusCode, 403);
      data(await policy(0, "owners"));
      assert.deepEqual(await scopes(), { all: false, circles: [] });
      assert.equal((await post(owner, channel)).statusCode, 403);
      assert.equal((await post(member, { kind: "dm", title: "Conversa direta", peerId: orgData.membership.id })).statusCode, 403);
      data(await post(member, { kind: "page", title: "Página" }), 201);
      data(await post(member, { kind: "board", title: "Mapa" }), 201);
      assert.equal((await policy(0, "members")).statusCode, 409);
      assert.equal((await policy(1, "selected", [memberId])).statusCode, 422);
      assert.equal(
        (
          await policy(
            1,
            "selected",
            [],
            [{ roleId: randomUUID(), circleId: root }],
          )
        ).statusCode,
        422,
      );
      data(await policy(1, "selected", [localId]));
      assert.deepEqual(await scopes(), { all: true, circles: [] });
      assert.equal(
        JSON.stringify(
          data(await call("GET", api, member)).channelCreation,
        ).includes(localId),
        false,
      );
      const installed = await call(
        "POST",
        tenant + "/governance-model/install",
        owner,
        { packageId: "targetteal.o2" },
      );
      data(installed, installed.statusCode === 201 ? 201 : 200);
      const child = data(
        await call("POST", tenant + "/circles", owner, {
          mode: "DIRECT",
          parentCircleId: root,
          name: "Acolhimento",
        }),
        201,
      ).circle;
      const role = data(
        await call("POST", tenant + "/roles", owner, {
          mode: "DIRECT",
          circleId: child.id,
          name: "Articulação",
        }),
        201,
      ).role;
      const grant = { roleId: role.id, circleId: child.id };
      assert.equal(
        (await policy(2, "selected", [], [{ ...grant, circleId: root }]))
          .statusCode,
        422,
      );
      data(await policy(2, "selected", [], [grant]));
      assert.deepEqual(await scopes(), { all: false, circles: [] });
      const local = { ...channel, circleId: child.id };
      assert.equal((await post(member, local)).statusCode, 403);
      const assignment = await call(
        "POST",
        tenant + "/governance-model/roles/" + role.id + "/occupancies",
        owner,
        { memberId: localId, startsAt: "2026-01-01T00:00:00Z" },
      );
      const value = data(assignment, assignment.statusCode === 201 ? 201 : 200);
      const occupancy = value.occupancy ?? value;
      assert.deepEqual(await scopes(), { all: false, circles: [child.id] });
      assert.equal((await post(member, channel)).statusCode, 403);
      assert.equal(
        (await post(member, { ...channel, circleId: root })).statusCode,
        403,
      );
      assert.equal((await post(member, local)).statusCode, 403);
      data(
        await call(
          "POST",
          tenant +
            "/governance-model/occupancies/" +
            (occupancy.source ?? "OCCUPANCY") +
            "/" +
            occupancy.id +
            "/end",
          owner,
          {},
          { "if-match": '"' + occupancy.version + '"' },
        ),
      );
      assert.deepEqual(await scopes(), { all: false, circles: [] });
      assert.equal((await post(member, local)).statusCode, 403);
      data(await policy(3, "members"));
      assert.deepEqual(await scopes(), { all: true, circles: [] });
    },
  );

  await t.test(
    "private layouts are scoped by member, page, collection and saved table view",
    async () => {
      const target = base + "/rooms/" + (await create("page", "Programação"));
      const cid = randomUUID(),
        fid = randomUUID(),
        view = randomUUID();
      const doc = new Y.Doc();
      const node = new Y.XmlElement("knowledgeCollection");
      node.setAttribute("id", cid);
      doc.getXmlFragment("default").insert(0, [node]);
      const fields = new Y.Map();
      fields.set(
        fid,
        new Y.Map<unknown>(
          Object.entries({ label: "Horas", rank: 0, spec: { kind: "number" } }),
        ),
      );
      doc
        .getMap("collections")
        .set(
          cid,
          new Y.Map<unknown>(
            Object.entries({ title: "Agenda", fields, rows: new Y.Map() }),
          ),
        );
      doc.getMap("collectionViews").set(
        view,
        new Y.Map<unknown>(
          Object.entries({
            name: "Plano",
            collectionId: cid,
            layout: "table",
            status: "",
            sort: "rank",
          }),
        ),
      );
      data(
        await call("POST", target + "/updates", owner, {
          update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
        }),
        201,
      );
      doc.destroy();
      const path = target + "/tables/" + cid + "/default/preferences";
      const otherView = path.replace("default", view);
      const initial = data(await call("GET", target, member));
      const read = async (route = path, who = member) =>
        data(await call("GET", route, who));
      const empty = { widths: {}, calculations: {}, version: 0 };
      assert.deepEqual(await read(), empty);
      const key = { "idempotency-key": randomUUID() };
      const width = { kind: "width", column: "name", value: 360 };
      const first = data(await call("POST", path, member, width, key));
      assert.equal(first.version, 1);
      assert.deepEqual(await read(path, owner), empty);
      assert.deepEqual(await read(otherView), empty);
      const second = data(
        await call("POST", path, member, {
          kind: "calculation",
          column: fid,
          value: "sum",
        }),
      );
      assert.deepEqual(second, {
        widths: { name: 360 },
        calculations: { [fid]: "sum" },
        version: 2,
      });
      data(await call("POST", path, member, width, key));
      assert.deepEqual(await read(), second);
      assert.deepEqual(data(await call("GET", target, member)), initial);
      assert.equal((await call("GET", path, guest)).statusCode, 404);
      assert.equal(
        (await call("POST", path, member, { ...width, value: 9000 }))
          .statusCode,
        400,
      );
      assert.equal(
        (await call("POST", path, member, { ...width, column: "__proto__" }))
          .statusCode,
        404,
      );
      assert.equal(
        (await call("POST", path, member, { ...width, memberId: ownerId }))
          .statusCode,
        400,
      );
      assert.equal(
        (
          await call(
            "POST",
            path.replace("default", randomUUID()),
            member,
            width,
          )
        ).statusCode,
        404,
      );
      assert.equal(
        (await call("POST", path.replace(cid, randomUUID()), member, width))
          .statusCode,
        404,
      );
      assert.equal(
        (
          await call("POST", path, member, {
            kind: "calculation",
            column: fid,
            value: "unknown",
          })
        ).statusCode,
        400,
      );
      data(await call("POST", otherView, member, { ...width, value: 250 }));
      assert.deepEqual((await read(otherView)).widths, { name: 250 });
      data(await call("POST", path, member, { ...width, value: null }));
      assert.deepEqual(await read(), { ...second, widths: {}, version: 3 });
      data(await call("POST", target + "/archive", owner, { archived: true }));
      assert.equal((await call("GET", path, member)).statusCode, 404);
      assert.equal(
        (await call("POST", path, member, width, key)).statusCode,
        404,
      );
      data(await call("POST", target + "/archive", owner, { archived: false }));
      assert.deepEqual(await read(), { ...second, widths: {}, version: 3 });
    },
  );

  await t.test(
    "a recovered update cannot be sent as another member even in a shared room",
    async () => {
      const doc = new Y.Doc();
      const p = new Y.XmlElement("paragraph");
      doc.getXmlFragment("default").insert(0, [p]);
      p.insert(0, [new Y.XmlText("Rascunho de outra pessoa")]);
      const update = Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
      doc.destroy();
      const before = data(await call("GET", base + page, owner));
      const result = await call("POST", base + page + "/updates", owner, {
        update,
        memberId: unrelatedId,
      });
      assert.equal(result.statusCode, 403);
      assert.deepEqual(data(await call("GET", base + page, owner)), before);
    },
  );

  await t.test(
    "workshop rounds serialize ballots, hide interim counts and freeze the selected area",
    async () => {
      const root = base + "/rooms/" + (await create("board", "Rodadas"));
      const path = root + "/rounds",
        area = randomUUID(),
        cards = [randomUUID(), randomUUID(), randomUUID()];
      const doc = new Y.Doc();
      doc.getMap("frames").set(area, "Propostas");
      cards.forEach((card, i) => {
        const note = new Y.Map();
        doc.getMap("cards").set(card, note);
        note.set("x", 100 + i * 220);
        note.set("y", 200);
        if (i < 2) note.set("frameId", area);
        note.set("body", new Y.Text("Ideia " + i));
      });
      const save = async () =>
        data(
          await call("POST", root + "/updates", owner, {
            update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
          }),
          201,
        );
      await save();
      const input = { title: "Prioridades", area, limit: 1, minutes: 0 };
      const get = async (actor: Actor) =>
        data(await call("GET", path, actor)).rounds[0];
      assert.equal(
        (await call("GET", base + channel + "/rounds", member)).statusCode,
        422,
      );
      assert.equal(
        (await call("POST", path, owner, { ...input, limit: 3 })).statusCode,
        422,
      );
      const key = { "idempotency-key": randomUUID() };
      const { id } = data(await call("POST", path, owner, input, key), 201);
      assert.equal(data(await call("POST", path, owner, input, key), 201).id, id);
      assert.equal((await call("POST", path, member, input)).statusCode, 409);
      doc.getMap("cards").delete(cards[0]);
      await save();
      doc.destroy();
      const vote = (actor: Actor, cardId: string, selected = true) =>
        call("POST", path + "/" + id + "/vote", actor, { cardId, selected });
      assert.equal((await vote(owner, cards[2])).statusCode, 400);
      const attempts = await Promise.all(
        cards.slice(0, 2).map((card) => vote(member, card)),
      );
      assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 409]);
      const choice = cards[attempts.findIndex((r) => r.statusCode === 200)];
      data(await vote(member, choice));
      assert.deepEqual((await get(member)).mine, [choice]);
      data(await vote(member, choice, false));
      assert.deepEqual((await get(member)).mine, []);
      data(await vote(member, cards[0]));
      assert.deepEqual(data(await call("GET", path + "/pulse", owner)), {
        latest: { id, closed: false, mine: [], canClose: true },
      });
      assert.deepEqual(data(await call("GET", path + "/pulse", member)), {
        latest: { id, closed: false, mine: [cards[0]], canClose: false },
      });
      const view = await get(owner);
      assert.deepEqual(view.mine, []);
      assert.deepEqual(
        view.items,
        cards.slice(0, 2).map((id, i) => ({ id, body: "Ideia " + i })),
      );
      assert.equal(view.canClose, true);
      assert.equal((await get(member)).canClose, false);
      data(await vote(owner, cards[0]));
      const close = path + "/" + id + "/close";
      assert.equal((await call("POST", close, member, {})).statusCode, 403);
      data(await call("POST", close, owner, {}));
      assert.equal((await vote(member, cards[0], false)).statusCode, 409);
      assert.deepEqual(
        (await get(member)).items.map((i: { count: number }) => i.count),
        [2, 0],
      );
      const timed = data(
        await call("POST", path, member, { ...input, minutes: 1 }),
        201,
      );
      const db = new pg.Client({ connectionString: migrationUrl.href });
      await db.connect();
      try {
        await db.query(
          "UPDATE collaboration_workshop_rounds SET ends_at=clock_timestamp()-interval '1 second' WHERE id=$1",
          [timed.id],
        );
      } finally {
        await db.end();
      }
      assert.equal((await get(owner)).closed, true);
      assert.equal(
        (
          await call("POST", path + "/" + timed.id + "/vote", member, {
            selected: true,
            cardId: cards[1],
          })
        ).statusCode,
        409,
      );
      data(await call("POST", path, owner, input), 201);
      assert.equal(data(await call("GET", path, member)).rounds.length, 3);
    },
  );

  await t.test(
    "Fluxer channel bot shares are revocable and do not expose secrets",
    async () => {
      const path =
        base +
        "/rooms/" +
        (await historicalRoom("Escuta em equipe")) +
        "/agent-jobs";
      const secret = randomBytes(32).toString("hex");
      const secretHash = createHash("sha256").update(secret).digest("hex");
      const { id } = data(
        await call("POST", path + "/bots", owner, {
          label: "Curadoria",
          secretHash,
        }),
        201,
      );
      const bots = path + "/bots/" + id,
        agentId = "bot_" + id;
      const auth = { authorization: "Bearer ombot_" + id + "." + secret };
      const keys = { "idempotency-key": randomUUID() };
      const read = async (actor: Actor) => data(await call("GET", path, actor));
      assert.equal(
        (await call("POST", bots + "/share", member, {})).statusCode,
        404,
      );
      const shared = data(await call("POST", bots + "/share", owner, {}, keys));
      const bot = (await read(member)).agents.at(-1);
      assert.equal(bot.channelGrant.id, shared.id);
      assert.equal(bot.channelGrant.canWithdraw, false);
      assert.equal(bot.installationId, undefined);
      assert.equal(bot.id, agentId);
      assert.ok(!JSON.stringify(bot).includes(secretHash));
      assert.equal(
        (await call("POST", bots + "/unshare", member, { grantId: shared.id }))
          .statusCode,
        404,
      );
      assert.equal((await call("POST", path, owner, { agentId, instruction: "Pedido" })).statusCode, 422);
      for (const action of ["advance", "cancel", "apply"])
        assert.equal((await call("POST", path + "/" + randomUUID() + "/" + action, owner, {})).statusCode, 422);
      assert.equal((await call("GET", "/bots/requests", undefined, undefined, auth)).statusCode, 204);
      data(await call("POST", bots + "/unshare", owner, { grantId: shared.id }));
      assert.equal(
        (await call("POST", bots + "/share", owner, {}, keys)).statusCode,
        404,
      );
      const again = data(await call("POST", bots + "/share", owner, {}));
      assert.notEqual(again.id, shared.id);
      assert.equal(
        (await call("POST", bots + "/unshare", owner, { grantId: shared.id }))
          .statusCode,
        404,
      );
      assert.equal((await read(member)).jobs.length, 0);
      data(await call("POST", bots + "/revoke", owner, {}));
      assert.ok(
        !(await read(member)).agents.some(
          (a: { id: string }) => a.id === agentId,
        ),
      );
      const personal = data(
        await call("POST", path + "/bots", member, {
          label: "Oficinas",
          secretHash,
        }),
        201,
      );
      const personalPath = path + "/bots/" + personal.id;
      const permission = data(
        await call("POST", personalPath + "/share", member, {}),
      );
      const managed = (await read(owner)).agents.find(
        (a: { id: string }) => a.id === "bot_" + personal.id,
      );
      assert.equal(managed.channelGrant.canWithdraw, true);
      assert.equal(managed.installationId, undefined);
      assert.equal(
        (await call("POST", personalPath + "/revoke", owner, {})).statusCode,
        404,
      );
      data(
        await call("POST", personalPath + "/unshare", owner, {
          grantId: permission.id,
        }),
      );
      assert.equal(
        (await read(member)).agents.at(-1).installationId,
        personal.id,
      );
      data(await call("POST", personalPath + "/revoke", member, {}));
      const pageBots =
        base +
        "/rooms/" +
        (await create("page", "Acesso pessoal")) +
        "/agent-jobs/bots";
      const privateBot = data(
        await call("POST", pageBots, member, { label: "Oficinas", secretHash }),
        201,
      );
      assert.equal(
        (
          await call(
            "POST",
            pageBots + "/" + privateBot.id + "/share",
            member,
            {},
          )
        ).statusCode,
        422,
      );
    },
  );

  await t.test(
    "personal bot credentials only deliver explicit work for one member and one room",
    async () => {
      const route = base + "/rooms/" + (await create("page", "Bot pessoal"));
      const jobs = route + "/agent-jobs";
      const bots = jobs + "/bots";
      const secret = randomBytes(32).toString("hex");
      const secretHash = createHash("sha256").update(secret).digest("hex");
      const install = { label: "Lupa", secretHash };
      const key = { "idempotency-key": randomUUID() };
      const created = data(await call("POST", bots, owner, install, key), 201);
      assert.deepEqual(Object.keys(created), ["id"]);
      assert.deepEqual(
        data(await call("POST", bots, owner, install, key), 201),
        created,
      );
      const auth = { authorization: "Bearer ombot_" + created.id + "." + secret };
      const endpoint = "/bots/requests";
      const input = {
        agentId: "bot_" + created.id,
        instruction: "Somente este trecho",
      };
      const own = await call("GET", jobs, owner);
      const profiles = data(await call("GET", jobs + "/agents", owner));
      assert.deepEqual(profiles, data(own).agents);
      assert.ok(!JSON.stringify(profiles).includes(secretHash));
      const otherProfiles = data(await call("GET", jobs + "/agents", member));
      assert.ok(!JSON.stringify(otherProfiles).includes(created.id));
      assert.ok(!own.body.includes(secretHash));
      assert.equal(data(own).agents.at(-1).installationId, created.id);
      assert.equal((await call("POST", jobs, member, input)).statusCode, 403);
      assert.equal(
        (
          await call(
            "POST",
            base +
              "/rooms/" +
              (await create("page", "Outro destino")) +
              "/agent-jobs",
            owner,
            input,
          )
        ).statusCode,
        403,
      );
      const revoke = bots + "/" + created.id + "/revoke";
      assert.equal((await call("POST", revoke, member, {})).statusCode, 404);
      const entry =
        jobs + "/" + data(await call("POST", jobs, owner, input), 201).id;
      const pending = Promise.resolve(
        call("POST", entry + "/advance", owner, {}),
      );
      const poll = async () => {
        for (let i = 0; i < 100; i++) {
          const result = await call("GET", endpoint, undefined, undefined, auth);
          if (result.statusCode !== 204) return result;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw Error("no bot request");
      };
      assert.equal(
        (
          await call("GET", endpoint, undefined, undefined, {
            authorization: auth.authorization.slice(0, -64) + "0".repeat(64),
          })
        ).statusCode,
        204,
      );
      const work = await poll();
      assert.equal(work.statusCode, 200);
      assert.deepEqual(work.json(), {
        commandId: entry.split("/").pop(),
        instruction: input.instruction,
      });
      assert.equal(
        (await call("GET", endpoint, undefined, undefined, auth)).statusCode,
        204,
      );
      const output = { commandId: work.json().commandId, text: "Uma proposta" };
      assert.equal(
        (
          await call(
            "POST",
            endpoint,
            undefined,
            { ...output, commandId: randomUUID() },
            auth,
          )
        ).statusCode,
        404,
      );
      assert.equal(
        (await call("POST", endpoint, undefined, output, auth)).statusCode,
        204,
      );
      data(await pending);
      assert.equal(
        (await call("POST", endpoint, undefined, output, auth)).statusCode,
        404,
      );
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].proposal,
        output.text,
      );
      assert.equal(data(await call("GET", route, member)).messages.length, 0);
      const next =
        jobs + "/" + data(await call("POST", jobs, owner, input), 201).id;
      const waiting = Promise.resolve(call("POST", next + "/advance", owner, {}));
      const delivered = await poll();
      assert.equal(delivered.statusCode, 200);
      data(await call("POST", revoke, owner, {}));
      assert.equal((await waiting).statusCode, 409);
      assert.equal(
        (
          await call(
            "POST",
            endpoint,
            undefined,
            { ...output, commandId: delivered.json().commandId },
            auth,
          )
        ).statusCode,
        404,
      );
      assert.equal(data(await call("GET", route, member)).messages.length, 0);
      assert.equal(
        (await call("POST", entry + "/apply", owner, {})).statusCode,
        403,
      );
      assert.equal((await call("POST", jobs, owner, input)).statusCode, 403);
      assert.equal(
        (await call("POST", bots, owner, install, key)).statusCode,
        404,
      );
    },
  );

  await t.test(
    "external bots coexist with native agents, receive only the explicit request and lose access on revocation",
    async () => {
      externalRoom = await create("page", "Conector de escuta");
      const route = base + "/rooms/" + externalRoom;
      const jobs = route + "/agent-jobs";
      const input = {
        agentId: "bot_escuta",
        instruction: "Sugira uma pergunta",
      };
      assert.deepEqual(
        data(await call("GET", jobs, owner)).agents.map(
          (a: { provider: string }) => a.provider,
        ),
        ["local", "org-agents", "external"],
      );
      const submit = async () =>
        jobs + "/" + data(await call("POST", jobs, owner, input), 201).id;
      const first = await submit();
      data(await call("POST", first + "/advance", owner, {}));
      assert.equal(requests.length, 1);
      assert.deepEqual(Object.keys(requests[0]).sort(), [
        "commandId",
        "instruction",
      ]);
      assert.equal(requests[0].instruction, input.instruction);
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].proposal,
        "Proposta externa",
      );
      assert.deepEqual(data(await call("GET", route, member)).updates, []);
      data(await call("POST", first + "/apply", owner, {}));
      const reviewed = new Y.Doc();
      Y.applyUpdate(reviewed, Buffer.from(data(await call("GET", route, member)).updates[0], "base64"));
      assert.match(reviewed.getXmlFragment("default").toString(), /Proposta externa/);
      reviewed.destroy();
      const second = await submit();
      externalRoom = "";
      assert.equal(
        (await call("POST", second + "/advance", owner, {})).statusCode,
        403,
      );
      assert.equal(requests.length, 1);
    },
  );

  await t.test(
    "reviewed jobs keep the tenant lock out of transport and consume proposals once",
    async () => {
      const route = base + "/rooms/" + (await create("page", "Facilitação"));
      const jobs = route + "/agent-jobs";
      const instruction = "Separe as perguntas sobre escuta";
      const input = { agentId: "oa_facilita", instruction };
      const createKey = { "idempotency-key": randomUUID() };
      const result = data(
        await call("POST", jobs, owner, input, createKey),
        201,
      );
      assert.deepEqual(Object.keys(result), ["id"]);
      assert.deepEqual(
        data(await call("POST", jobs, owner, input, createKey), 201),
        result,
      );
      const entry = jobs + "/" + result.id;
      assert.equal(
        (await call("GET", base + dm + "/agent-jobs", owner)).statusCode,
        422,
      );
      assert.equal(
        (await call("GET", base + board + "/agent-jobs", owner)).statusCode,
        422,
      );
      assert.equal(
        (
          await call("POST", jobs, owner, {
            ...input,
            host: "https://invalid.test",
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (await call("POST", entry + "/advance", member, {})).statusCode,
        404,
      );
      assert.deepEqual(data(await call("GET", jobs, member)).jobs, []);
      data(
        await call("POST", entry + "/advance", owner, { onlyPending: true }),
      );
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].status,
        "queued",
      );
      assert.deepEqual(gateway.sent, []);
      const first = call("POST", entry + "/advance", owner, {}).then((r) => r);
      await Promise.race([
        gateway.ready,
        new Promise((_, reject) =>
          setTimeout(
            () => reject(Error("gateway was not reached")),
            5000,
          ).unref(),
        ),
      ]);
      try {
        const concurrent = data(
          await call("POST", entry + "/advance", owner, {}),
        );
        assert.deepEqual(concurrent, result);
        assert.equal(
          data(await call("GET", jobs, owner)).jobs[0].status,
          "running",
        );
        assert.deepEqual(data(await call("GET", route, member)).updates, []);
      } finally {
        gateway.release();
      }
      assert.deepEqual(data(await first), result);
      const pending = data(await call("GET", jobs, owner)).jobs[0];
      assert.equal(pending.status, "pending");
      assert.equal("remote_cursor" in pending, false);
      assert.equal("cursor" in pending, false);
      assert.equal(
        (
          await call("POST", entry + "/advance", owner, {
            onlyPending: true,
            cursor: {},
          })
        ).statusCode,
        400,
      );
      data(
        await call("POST", entry + "/advance", owner, { onlyPending: true }),
      );
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].status,
        "uncertain",
      );
      data(
        await call("POST", entry + "/advance", owner, { onlyPending: true }),
      );
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].status,
        "uncertain",
      );
      data(await call("POST", entry + "/advance", owner, {}));
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].status,
        "pending",
      );
      data(
        await call("POST", entry + "/advance", owner, { onlyPending: true }),
      );
      assert.deepEqual(gateway.sent, [instruction]);
      assert.equal(
        data(await call("GET", jobs, owner)).jobs[0].proposal,
        "Perguntas da oficina",
      );
      const approvals = await Promise.all(
        [owner, owner].map((a) => call("POST", entry + "/apply", a, {})),
      );
      assert.deepEqual(approvals.map((r) => r.statusCode).sort(), [200, 409]);
      const document = base + "/rooms/" + (await create("page", "Escuta"));
      const pageJobs = document + "/agent-jobs";
      const task = data(await call("POST", pageJobs, owner, input), 201);
      const command = pageJobs + "/" + task.id;
      data(await call("POST", command + "/advance", owner, {}));
      data(await call("POST", command + "/advance", owner, { onlyPending: true }));
      assert.equal(data(await call("GET", pageJobs, owner)).jobs[0].proposal, "Perguntas da oficina");
      const reviewed = { reviewedText: "Perguntas do círculo\nQuem facilita?" };
      const applyKey = { "idempotency-key": randomUUID() };
      for (const invalid of [" ", null, "a".repeat(6001), "x\n".repeat(121)])
        assert.equal((await call("POST", command + "/apply", owner, { reviewedText: invalid })).statusCode, 400);
      assert.equal((await call("POST", command + "/apply", member, reviewed)).statusCode, 404);
      assert.equal(data(await call("GET", document, owner)).updates.length, 0);
      for (let i = 0; i < 2; i++)
        data(await call("POST", command + "/apply", owner, reviewed, applyKey));
      const reviewedDoc = new Y.Doc();
      for (const update of data(await call("GET", document, member)).updates)
        Y.applyUpdate(reviewedDoc, Buffer.from(update, "base64"));
      assert.equal(reviewedDoc.getXmlFragment("default").toString(), "<paragraph>Perguntas do círculo</paragraph><paragraph>Quem facilita?</paragraph>");
      reviewedDoc.destroy();
      const another = data(await call("POST", jobs, owner, input), 201);
      gateway.rotate();
      assert.equal(
        (await call("POST", jobs + "/" + another.id + "/advance", owner, {}))
          .statusCode,
        403,
      );
      assert.equal(
        (await call("POST", jobs, owner, input, createKey)).statusCode,
        403,
      );
      gateway.revoke();
      assert.deepEqual(data(await call("GET", jobs, owner)).jobs, []);
      assert.deepEqual(gateway.sent, [instruction, instruction]);
    },
  );

  await t.test("page assistants suggest text without writing to archived conversations", async () => {
    const path = base + "/rooms/" + (await create("page", "Síntese"));
    const doc = new Y.Doc();
    const paragraph = new Y.XmlElement("paragraph");
    doc.getXmlFragment("default").push([paragraph]);
    paragraph.push([new Y.XmlText("Quem facilita a oficina?")]);
    data(await call("POST", path + "/updates", owner, {
      update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    }), 201);
    doc.destroy();
    const before = data(await call("GET", path, member));
    const suggestion = data(await call("POST", path + "/assistants", member, {
      assistantId: "pauta",
    }));
    assert.equal(suggestion.kind, "suggestion");
    assert.equal(suggestion.revision, before.revision);
    assert.match(suggestion.text, /Quem facilita a oficina/);
    assert.deepEqual(data(await call("GET", path, member)), before);
    const history = data(await call("GET", base + channel, member));
    assert.equal((await call("POST", base + channel + "/assistants", member, {
      assistantId: "pauta",
    })).statusCode, 422);
    assert.deepEqual(data(await call("GET", base + channel, member)), history);
  });

  await t.test(
    "a reviewed checklist becomes native tasks and a stale proposal cannot overwrite a page",
    async () => {
      const route = base + "/rooms/" + (await create("page", "Plano de ação"));
      const jobs = route + "/agent-jobs";
      const add = async () => {
        const item = data(
          await call("POST", jobs, member, {
            agentId: "checklist",
            instruction: "Ouvir a equipe; Ouvir a equipe; Definir a data",
          }),
          201,
        );
        const url = jobs + "/" + item.id;
        data(await call("POST", url + "/advance", member, {}));
        return url;
      };
      const first = await add(),
        second = await add();
      assert.equal(
        data(await call("GET", jobs, member)).jobs[0].proposal,
        "☐ Ouvir a equipe\n☐ Definir a data",
      );
      assert.equal(
        (await call("POST", first + "/apply", owner, {})).statusCode,
        404,
      );
      assert.equal((await call("POST", first + "/apply", member, { reviewedText: "☐" })).statusCode, 400);
      data(await call("POST", first + "/apply", member, { reviewedText: "Ouvir o círculo\nMarcar o retorno" }));
      assert.equal(
        (await call("POST", second + "/apply", member, {})).statusCode,
        409,
      );
      const doc = new Y.Doc();
      for (const u of data(await call("GET", route, owner)).updates)
        Y.applyUpdate(doc, Buffer.from(u, "base64"));
      const tasks = doc.getXmlFragment("default").get(0);
      assert.ok(tasks instanceof Y.XmlElement);
      assert.equal(tasks.nodeName, "taskList");
      assert.equal(tasks.length, 2);
      assert.match(tasks.toString(), /Ouvir o círculo/);
      doc.destroy();
      const cancelled = await add();
      data(await call("POST", cancelled + "/cancel", member, {}));
      assert.equal(
        (await call("POST", cancelled + "/apply", member, {})).statusCode,
        409,
      );
    },
  );

  await t.test(
    "presentation authority survives raw updates and stale commands",
    async () => {
      const path = base + board + "/presentation";
      const command = (
        who: Actor,
        action: string,
        sessionId?: string,
        extra = {},
      ) => call("POST", path, who, { action, sessionId, ...extra });
      const replica = new Y.Doc();
      const apply = (result: Awaited<ReturnType<typeof call>>) => {
        Y.applyUpdate(replica, Buffer.from(data(result).update, "base64"));
        return replica.getMap("workshop").get("sessionId") as string;
      };
      const session = apply(await command(owner, "start"));
      assert.ok(session);
      assert.equal((await command(member, "start")).statusCode, 409);
      assert.equal((await command(member, "stop", session)).statusCode, 403);
      const forged = new Y.Doc();
      Y.applyUpdate(forged, Y.encodeStateAsUpdate(replica));
      forged.getMap("workshop").set("presenterId", memberId);
      const update = Buffer.from(
        Y.encodeStateAsUpdate(forged, Y.encodeStateVector(replica)),
      ).toString("base64");
      assert.equal(
        (await call("POST", base + board + "/updates", member, { update }))
          .statusCode,
        403,
      );
      const offer = () => command(owner, "transfer", session, { memberId });
      const invitation = () => ({
        inviteId: replica.getMap("workshop").get("inviteId"),
      });
      assert.equal(apply(await offer()), session);
      const prior = invitation();
      assert.ok(prior.inviteId);
      assert.equal(
        (await command(unrelated, "accept", session, prior)).statusCode,
        403,
      );
      assert.equal((await command(member, "stop", session)).statusCode, 403);
      assert.equal((await offer()).statusCode, 409);
      assert.equal(
        apply(await command(member, "decline", session, prior)),
        session,
      );
      apply(await offer());
      assert.equal(
        (await command(member, "accept", session, prior)).statusCode,
        409,
      );
      apply(await command(owner, "cancel", session, invitation()));
      apply(await offer());
      const next = apply(
        await command(member, "accept", session, invitation()),
      );
      assert.equal(invitation().inviteId, undefined);
      assert.notEqual(next, session);
      assert.equal((await command(owner, "stop", session)).statusCode, 409);
      assert.equal((await command(unrelated, "recover", next)).statusCode, 403);
      const recovered = apply(await command(owner, "recover", next));
      assert.equal((await command(member, "stop", next)).statusCode, 409);
      apply(await command(owner, "stop", recovered));
      assert.equal(replica.getMap("workshop").get("presenting"), false);
      forged.destroy();
      replica.destroy();
    },
  );

  await t.test(
    "concurrent Yjs updates survive, invalid editor and board content is rejected",
    async () => {
      const blank = data(await call("GET", base + page, owner));
      assert.match(blank.revision, /^[0-9a-f]{64}$/);
      assert.deepEqual(blank.updates, []);
      function updatePage(tag: string, words: string) {
        const doc = new Y.Doc();
        const block = new Y.XmlElement(tag);
        const wordsNode = new Y.XmlText();
        wordsNode.insert(0, words, { bold: {} });
        block.insert(0, [wordsNode]);
        doc.getXmlFragment("default").insert(0, [block]);
        const update = Buffer.from(Y.encodeStateAsUpdate(doc)).toString(
          "base64",
        );
        doc.destroy();
        return { update };
      }
      const invalid = await call(
        "POST",
        base + page + "/updates",
        owner,
        updatePage("script", "Elemento desconhecido"),
      );
      assert.equal(invalid.statusCode, 400, invalid.body);
      const malformed = await call("POST", base + page + "/updates", owner, {
        update: "AAE=",
      });
      assert.equal(malformed.statusCode, 400, malformed.body);
      const responses = await Promise.all([
        call(
          "POST",
          base + page + "/updates",
          owner,
          updatePage("paragraph", "Ana"),
        ),
        call(
          "POST",
          base + page + "/updates",
          unrelated,
          updatePage("paragraph", "Clara"),
        ),
      ]);
      for (const response of responses) data(response, 201);
      const reference = new Y.Doc();
      const node = new Y.XmlElement<{ roomId: string }>("roomReference");
      node.setAttribute("roomId", channel.split("/").at(-1)!);
      reference.getXmlFragment("default").push([node]);
      const positions = reference.getMap(
        "__tiptap_position_migrations:root:default",
      );
      const client = reference.clientID;
      positions.set(client + ":2", {
        version: 1,
        client,
        clock: 2,
        seen: [[client, 2]],
        transfers: [
          {
            source: { client, clock: 0, length: 1, boundary: "start" },
            target: { client, clock: 0, type: null, tname: "default" },
          },
        ],
      });
      data(
        await call("POST", base + page + "/updates", owner, {
          update: Buffer.from(Y.encodeStateAsUpdate(reference)).toString(
            "base64",
          ),
        }),
        201,
      );
      positions.set(client + ":3", {
        version: 1,
        client,
        clock: 3,
        seen: [[client, 3]],
        transfers: [
          {
            source: { client, clock: 0, length: 1 },
            target: { client, clock: 0, type: null, tname: "untrusted" },
          },
        ],
      });
      const invalidPositions = await call(
        "POST",
        base + page + "/updates",
        owner,
        {
          update: Buffer.from(Y.encodeStateAsUpdate(reference)).toString(
            "base64",
          ),
        },
      );
      assert.equal(invalidPositions.statusCode, 400, invalidPositions.body);
      reference.destroy();
      const restoredPage = new Y.Doc();
      const latestPage = data(
        await call("GET", base + page + "?known=" + blank.revision, owner),
      );
      assert.notEqual(latestPage.revision, blank.revision);
      assert.deepEqual(
        data(
          await call(
            "GET",
            base + page + "?known=" + latestPage.revision,
            owner,
          ),
        ),
        {
          updates: [],
          messages: [],
          revision: latestPage.revision,
          protectionRevision: 0,
        },
      );
      for (const snapshot of latestPage.updates)
        Y.applyUpdate(restoredPage, Buffer.from(snapshot, "base64"));
      const children = restoredPage.getXmlFragment("default").toArray();
      assert.deepEqual(children.map((node) => node.toString()).sort(), [
        "<paragraph><bold>Ana</bold></paragraph>",
        "<paragraph><bold>Clara</bold></paragraph>",
        '<roomreference roomId="' +
          channel.split("/").at(-1) +
          '"></roomreference>',
      ]);
      restoredPage.destroy();

      const source = new Y.Doc();
      const cardId = randomUUID();
      const card = new Y.Map();
      card.set("x", 32);
      card.set("y", 32);
      card.set("body", "Nota");
      card.set("color", "rose");
      const linkedId = randomUUID();
      card.set("to", linkedId);
      const cards = source.getMap("cards");
      cards.set(cardId, card);
      const linked = new Y.Map();
      linked.set("x", 90);
      linked.set("y", 100);
      linked.set("body", new Y.Text("Texto compartilhado"));
      cards.set(linkedId, linked);
      const edgeId = randomUUID();
      const missingId = randomUUID();
      const edges = source.getMap("edges");
      edges.set(edgeId, { from: cardId, to: missingId });
      data(
        await call("POST", base + board + "/updates", unrelated, {
          update: Buffer.from(Y.encodeStateAsUpdate(source)).toString("base64"),
        }),
        201,
      );
      edges.set(edgeId, { from: cardId, to: linkedId, label: "campo extra" });
      const invalidEdge = await call(
        "POST",
        base + board + "/updates",
        unrelated,
        {
          update: Buffer.from(Y.encodeStateAsUpdate(source)).toString("base64"),
        },
      );
      assert.equal(invalidEdge.statusCode, 400, invalidEdge.body);
      edges.set(edgeId, { from: cardId, to: cardId.toUpperCase() });
      const selfEdge = await call(
        "POST",
        base + board + "/updates",
        unrelated,
        {
          update: Buffer.from(Y.encodeStateAsUpdate(source)).toString("base64"),
        },
      );
      assert.equal(selfEdge.statusCode, 400, selfEdge.body);
      card.set("x", -100);
      edges.set(edgeId, { from: cardId, to: linkedId });
      assert.equal(
        (
          await call("POST", base + board + "/updates", unrelated, {
            update: Buffer.from(Y.encodeStateAsUpdate(source)).toString(
              "base64",
            ),
          })
        ).statusCode,
        400,
      );
      const restoredBoard = new Y.Doc();
      for (const snapshot of data(await call("GET", base + board, owner))
        .updates)
        Y.applyUpdate(restoredBoard, Buffer.from(snapshot, "base64"));
      const restored = restoredBoard.getMap<Y.Map<unknown>>("cards");
      assert.ok(restored.get(linkedId)?.get("body") instanceof Y.Text);
      assert.deepEqual(restored.toJSON(), {
        [cardId]: { x: 32, y: 32, body: "Nota", color: "rose", to: linkedId },
        [linkedId]: { x: 90, y: 100, body: "Texto compartilhado" },
      });
      assert.deepEqual(restoredBoard.getMap("edges").toJSON(), {
        [edgeId]: { from: cardId, to: missingId },
      });
      source.destroy();
      restoredBoard.destroy();
    },
  );

  await t.test(
    "only an active owner can rename, archive, and restore public rooms",
    async () => {
      const rooms = [
        {
          path: page,
          name: "Manual de consulta",
          content: "updates",
          payload: { update: "AAA=" },
        },
        {
          path: board,
          name: "Quadro de trabalho",
          content: "updates",
          payload: { update: "AAA=" },
        },
      ];

      for (const { path, name, content, payload } of rooms) {
        const id = path.split("/").at(-1);
        const current = data(await call("GET", base + path, owner));
        assert.ok(current[content].length > 0);
        assert.equal(
          (
            await call("POST", base + path + "/rename", unrelated, {
              title: "Intruso",
              expectedTitle: "Desatualizado",
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (
            await call("POST", base + path + "/archive", unrelated, {
              archived: true,
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (
            await call("POST", otherBase + path + "/rename", unrelated, {
              title: "Outra organização",
            })
          ).statusCode,
          404,
        );
        assert.equal(
          (
            await call("POST", base + path + "/archive", owner, {
              archived: "true",
            })
          ).statusCode,
          400,
        );

        assert.deepEqual(
          data(
            await call("POST", base + path + "/rename", owner, { title: name }),
          ),
          { id },
        );
        const rename = (title: string, expectedTitle: unknown) =>
          call("POST", base + path + "/rename", owner, { title, expectedTitle });
        assert.equal((await rename("Inválido", null)).statusCode, 400);
        const attempts = await Promise.all([
          rename("Primeira versão", name),
          rename("Segunda versão", name),
        ]);
        assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 409]);
        const conflict = attempts.find((r) => r.statusCode === 409)!;
        assert.equal(conflict.json().error.code, "VERSION_CONFLICT");
        const winner =
          attempts[0].statusCode === 200 ? "Primeira versão" : "Segunda versão";
        assert.deepEqual(data(await rename(name, winner)), { id });
        const responsiveKey = { "idempotency-key": randomUUID() };
        assert.deepEqual(
          data(
            await call(
              "POST",
              base + path + "/archive",
              owner,
              { archived: true },
              responsiveKey,
            ),
          ),
          { id },
        );
        assert.deepEqual(
          data(
            await call(
              "POST",
              base + path + "/archive",
              owner,
              { archived: true },
              responsiveKey,
            ),
          ),
          { id },
        );

        const ownerCatalog = data(await call("GET", base, owner));
        assert.equal(
          ownerCatalog.rooms.some((room: { id: string }) => room.id === id),
          false,
        );
        assert.equal(
          ownerCatalog.archived.find((room: { id: string }) => room.id === id)
            ?.title,
          name,
        );
        const memberCatalog = data(await call("GET", base, unrelated));
        assert.equal(
          memberCatalog.rooms.some((room: { id: string }) => room.id === id),
          false,
        );
        assert.equal(memberCatalog.archived, undefined);
        assert.equal(
          (await call("GET", base + path, unrelated)).statusCode,
          404,
        );
        assert.equal((await call("GET", base + path, owner)).statusCode, 404);
        assert.equal(
          (await call("POST", base + path + "/" + content, owner, payload))
            .statusCode,
          404,
        );
        assert.equal(
          (
            await call("POST", base + path + "/rename", owner, {
              title: "Outro nome",
            })
          ).statusCode,
          404,
        );
        await transaction(async (client) => {
          await client.query(
            "SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
            [organization.organization.id, unrelatedId],
          );
          assert.equal(
            (
              await client.query(
                "SELECT id FROM collaboration_rooms WHERE id=$1",
                [id],
              )
            ).rowCount,
            0,
          );
        });
        assert.deepEqual(
          data(
            await call("POST", base + path + "/archive", owner, {
              archived: false,
            }),
          ),
          { id },
        );
        const restored = data(await call("GET", base + path, unrelated));
        assert.deepEqual(restored, current);
        assert.equal(
          data(await call("GET", base, unrelated)).rooms.find(
            (room: { id: string }) => room.id === id,
          )?.title,
          name,
        );
      }

      assert.equal(
        (
          await call("POST", base + dm + "/rename", owner, {
            title: "Outro nome privado",
          })
        ).statusCode,
        422,
      );
      assert.equal(
        (await call("POST", base + dm + "/archive", owner, { archived: true }))
          .statusCode,
        422,
      );
      assert.equal((await call("GET", base + dm, owner)).statusCode, 200);
      await assert.rejects(
        transaction(async (client) => {
          await client.query(
            "SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
            [organization.organization.id, unrelatedId],
          );
          await client.query(
            "UPDATE collaboration_rooms SET title='Não autorizado' WHERE id=$1",
            [page.split("/").at(-1)],
          );
        }),
        { code: "42501", message: "COLLABORATION_ROOM_MANAGEMENT_DENIED" },
      );
    },
  );

  await t.test(
    "personal rooms stay private and public context preserves tree invariants",
    async (t) => {
      const createRoom = async (a: Actor, input: object) =>
        data(await call("POST", base + "/rooms", a, input), 201).id as string;
      const patchContext = (
        id: string,
        a: Actor,
        parentId: string | null,
        circleId: string | null = null,
      ) =>
        call("POST", base + "/rooms/" + id + "/context", a, {
          parentId,
          circleId,
        });
      const catalog = async (a: Actor) => data(await call("GET", base, a));
      assert.deepEqual(data(await call("GET", base + "/plugins", unrelated)), {
        enabled: ["chat", "pages", "boards"],
      });
      const circleId = organization.rootCircle.id;
      const foreignCircleId = other.rootCircle.id;

      const privatePage = await createRoom(unrelated, {
        kind: "page",
        title: "Notas privadas",
        personal: true,
      });
      const privateBoard = await createRoom(unrelated, {
        kind: "board",
        title: "Quadro privado",
        personal: true,
      });
      const address = await app.listen({ host: "127.0.0.1", port: 0 });
      await t.test(
        "viewport sharing requires live board access and sends only transient room-scoped coordinates",
        async () => {
          const path = base + board;
          const endpoint = path + "/viewport";
          const first = { x: 0, y: 1800, width: 1, height: 1800 };
          const last = { x: 2410, y: 0, width: 2410, height: 1 };
          const send = (value: object) => call("POST", endpoint, unrelated, value);
          for (const invalid of [
            {}, { stopped: false }, { ...first, stopped: true },
            { ...first, member: ownerId }, { ...first, x: 2411 },
            { ...first, y: -1 }, { ...first, width: 0 }, { ...first, height: 1801 },
            { ...first, x: 0.1 }, { ...first, width: "1" },
          ]) assert.equal((await send(invalid)).statusCode, 400);
          assert.deepEqual(data(await call("POST", endpoint, member, first)), { accepted: false });
          assert.equal((await call("POST", endpoint, unrelated, first, { "x-csrf-token": "invalid" })).statusCode, 403);
          assert.equal((await call("POST", base + page + "/viewport", unrelated, first)).statusCode, 422);
          const privatePath = base + "/rooms/" + privateBoard;
          assert.equal((await call("POST", privatePath + "/viewport", owner, first)).statusCode, 404);
          const initial = data(await call("GET", path, owner));
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 9000);
          async function subscribe(room: string, actor: Actor) {
            const response = await fetch(address + "/api/v1" + room + "/live", {
              headers: {
                cookie: actor.cookie,
                origin: "http://localhost:5173",
                connection: "close",
              },
              signal: controller.signal,
            });
            assert.equal(response.status, 200);
            const reader = response.body!.getReader();
            let buffer = "";
            async function next() {
              for (;;) {
                const boundary = buffer.indexOf("\n\n");
                if (boundary >= 0) {
                  const event = buffer.slice(0, boundary);
                  buffer = buffer.slice(boundary + 2);
                  if (event.startsWith("retry:")) continue;
                  return event;
                }
                const chunk = await reader.read();
                assert.ok(!chunk.done);
                buffer += new TextDecoder().decode(chunk.value);
              }
            }
            return { next, close: () => reader.cancel() };
          }
          try {
            const receiver = await subscribe(path, owner);
            assert.match(await receiver.next(), /^data: /);
            const isolated = await subscribe(privatePath, unrelated);
            assert.match(await isolated.next(), /^data: /);
            assert.deepEqual(data(await send(first)), { accepted: false });
            const sender = await subscribe(path, unrelated);
            assert.match(await sender.next(), /^data: /);
            assert.match(await receiver.next(), /"online":2/);
            const view = (value: object) =>
              "event: views\ndata: " + JSON.stringify([{ member: unrelatedId, ...value }]);
            assert.deepEqual(data(await send(first)), { accepted: true });
            assert.equal(await receiver.next(), view(first));
            assert.deepEqual(data(await send(last)), { accepted: true });
            assert.equal(await receiver.next(), view(last));
            assert.deepEqual(data(await send({ stopped: true })), { accepted: true });
            assert.equal(await receiver.next(), view({ stopped: true }));
            const draft = new Y.Doc();
            const encodeDrawing = () => Buffer.from(Y.encodeStateAsUpdate(draft)).toString("base64");
            const elements = draft.getMap("elements");
            elements.set("test-note", {
              id: "test-note", type: "sticky", x: 2, y: 2, w: 100, h: 100,
              z: 1, rotation: 0, color: "yellow", text: "Prova do desenho",
            });
            const drawing = path + "/drawing";
            const start = { revision: "0", update: encodeDrawing(), sourceRevision: initial.revision };
            const idempotency = { "idempotency-key": randomUUID() };
            assert.equal(data(await call("POST", drawing, owner, start, idempotency), 201).revision, "1");
            const hint = "event: drawing\ndata: {}";
            assert.equal(await receiver.next(), hint);
            assert.equal(await sender.next(), hint);
            const committed = data(await call("GET", drawing + "?since=0", unrelated));
            assert.equal(committed.revision, "1");
            assert.equal(committed.snapshot, start.update);
            assert.equal((await call("GET", drawing, guest)).statusCode, 404);
            assert.equal((await call("GET", privatePath + "/drawing", member)).statusCode, 404);
            assert.equal(data(await call("POST", drawing, owner, start, idempotency), 201).revision, "1");
            assert.equal((await call("POST", drawing, owner, start)).statusCode, 409);

            // Ordered catalog events establish that replays and conflicts emit
            // no hint, and that the sibling room receives no drawing event.
            data(await call("POST", privatePath + "/rename", unrelated, { title: "Quadro privado renomeado" }));
            data(await call("POST", path + "/rename", owner, { title: "Quadro de trabalho renomeado" }));
            assert.equal(await isolated.next(), "event: catalog\ndata: {}");
            assert.equal(await sender.next(), "event: catalog\ndata: {}");
            assert.equal(await receiver.next(), "event: catalog\ndata: {}");
            const state = Y.encodeStateVector(draft);
            elements.delete("test-note");
            const remove = Buffer.from(Y.encodeStateAsUpdate(draft, state)).toString("base64");
            draft.destroy();
            assert.equal(data(await call("POST", drawing, owner, { revision: "1", update: remove }), 201).revision, "2");
            assert.equal(await receiver.next(), hint);
            assert.equal(await sender.next(), hint);
            const restored = await call("POST", drawing + "/history/1/restore", owner, { revision: "2" });
            assert.equal(data(restored, 201).revision, "3");
            assert.equal(await receiver.next(), hint);
            assert.equal(await sender.next(), hint);
            await sender.close();
            assert.match(await receiver.next(), /"online":1/);
            assert.deepEqual(data(await send(first)), { accepted: false });
            assert.deepEqual(data(await call("GET", path, owner)), initial);
          } finally {
            clearTimeout(timeout);
            controller.abort();
            app.server.closeAllConnections();
          }
        },
      );
      await t.test(
        "board preview events carry only requested identifiers after authorization",
        async () => {
          const url = (room: string) =>
            base + "/rooms/" + room + "/live?watch=" + privatePage;
          assert.equal(
            (await call("GET", url(privateBoard), owner)).statusCode,
            404,
          );
          assert.equal(
            (await call("GET", url(privatePage), unrelated)).statusCode,
            400,
          );
          assert.equal(
            (await call("GET", url(privateBoard) + ",invalid", unrelated))
              .statusCode,
            400,
          );
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 7000);
          try {
            const response = await fetch(
              address + "/api/v1" + url(privateBoard),
              {
                headers: {
                  cookie: unrelated.cookie,
                  connection: "close",
                  origin: "http://localhost:5173",
                },
                signal: controller.signal,
              },
            );
            assert.equal(response.status, 200);
            const reader = response.body!.getReader();
            let buffer = "";
            async function preview(type = "previews") {
              while (true) {
                const frame = buffer.indexOf("\n\n");
                if (frame >= 0) {
                  const event = buffer.slice(0, frame);
                  buffer = buffer.slice(frame + 2);
                  if (event.startsWith("event: " + type + "\n")) return event;
                  continue;
                }
                const next = await reader.read();
                assert.ok(!next.done);
                buffer += new TextDecoder().decode(next.value);
              }
            }
            const expected =
              "event: previews\ndata: " + JSON.stringify([privatePage]);
            assert.equal(await preview(), expected);
            const state = new Y.Doc();
            const element = new Y.XmlElement("paragraph");
            state.getXmlFragment("default").insert(0, [element]);
            element.insert(0, [new Y.XmlText("trecho exclusivo do documento")]);
            data(
              await call(
                "POST",
                base + "/rooms/" + privatePage + "/updates",
                unrelated,
                {
                  update: Buffer.from(Y.encodeStateAsUpdate(state)).toString(
                    "base64",
                  ),
                },
              ),
              201,
            );
            state.destroy();
            assert.equal(await preview(), expected);
            const rename = (title: string, expectedTitle: string) =>
              call("POST", base + "/rooms/" + privateBoard + "/rename", unrelated, {
                title,
                expectedTitle,
              });
            data(await rename("Novo quadro privado", "Quadro privado renomeado"));
            assert.equal(await preview("catalog"), "event: catalog\ndata: {}");
            data(await rename("Quadro privado", "Novo quadro privado"));
            assert.equal(await preview("catalog"), "event: catalog\ndata: {}");
            const archive = (archived: boolean) =>
              call("POST", base + "/rooms/" + privateBoard + "/archive", unrelated, {
                archived,
              });
            data(await archive(true));
            // The next wake rechecks room access and closes this subscription.
            while (!(await reader.read()).done) {
              // Drain any frames queued before the archive.
            }
            data(await archive(false));
            await reader.cancel();
          } finally {
            clearTimeout(timeout);
            controller.abort();
            app.server.closeAllConnections();
          }
        },
      );
      await t.test(
        "preview batches limit access, content, and revision responses",
        async () => {
          const route = base + "/page-previews";
          const batch = (actor: Actor, pages: object[]) =>
            call("POST", route, actor, { pages });
          const input = [
            { id: privatePage },
            { id: privateBoard },
            { id: randomUUID() },
          ];
          assert.deepEqual(data(await batch(owner, input)), {
            items: [],
            deferred: [],
          });
          const result = data(await batch(unrelated, input));
          assert.equal(result.items.length, 1);
          const [item] = result.items;
          assert.equal(item.id, privatePage);
          assert.match(item.revision, /^[a-f0-9]{64}$/);
          assert.deepEqual(item.preview, {
            state: "ready",
            text: "trecho exclusivo do documento",
          });
          assert.deepEqual(Object.keys(item).sort(), [
            "id",
            "preview",
            "revision",
          ]);
          assert.deepEqual(
            data(
              await batch(unrelated, [
                { id: privatePage, known: item.revision },
              ]),
            ),
            {
              items: [{ id: privatePage, revision: item.revision }],
              deferred: [],
            },
          );
          for (const invalid of [
            [],
            [input[0], input[0]],
            [{ id: privatePage, known: "wrong" }],
            Array.from({ length: 25 }, () => ({ id: randomUUID() })),
          ]) {
            assert.equal((await batch(unrelated, invalid)).statusCode, 400);
          }
        },
      );
      await t.test(
        "page search returns body matches only for active pages visible in the current organization",
        async () => {
          const route = base + "/page-search";
          const query = "marcador de busca";
          const search = (
            actor: Actor | undefined,
            pages: string[],
            term = query,
          ) => call("POST", route, actor, { pages, query: term });
          async function writePage(
            namespace: string,
            pageId: string,
            actor: Actor,
            content: string,
          ) {
            const doc = new Y.Doc();
            try {
              const paragraph = new Y.XmlElement("paragraph");
              doc.getXmlFragment("default").push([paragraph]);
              paragraph.push([new Y.XmlText(content)]);
              data(
                await call(
                  "POST",
                  namespace + "/rooms/" + pageId + "/updates",
                  actor,
                  {
                    update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString(
                      "base64",
                    ),
                  },
                ),
                201,
              );
            } finally {
              doc.destroy();
            }
          }

          const createPage = (actor: Actor, title: string, personal = false) =>
            createRoom(actor, { kind: "page", title, personal });
          const publicPage = await createPage(owner, "Anotações públicas");
          const personal = await createPage(unrelated, "Anotações pessoais", true);
          const archived = await createPage(owner, "Anotações arquivadas");
          const titleOnly = await createPage(owner, query);

          await writePage(
            base,
            publicPage,
            owner,
            "A pauta pública contém o " + query + ".",
          );
          await writePage(
            base,
            personal,
            unrelated,
            "As notas privadas contêm o " + query + ".",
          );
          await writePage(
            base,
            archived,
            owner,
            "A página arquivada contém o " + query + ".",
          );
          data(
            await call("POST", base + "/rooms/" + archived + "/archive", owner, {
              archived: true,
            }),
          );

          const initialPlugins = data(
            await call("GET", otherBase + "/plugins", unrelated),
          ).enabled;
          data(
            await call("POST", otherBase + "/settings", unrelated, {
              enabled: ["pages"],
            }),
          );
          try {
            const foreign = data(
              await call("POST", otherBase + "/rooms", unrelated, {
                kind: "page",
                title: "Outro local",
              }),
              201,
            ).id as string;
            await writePage(
              otherBase,
              foreign,
              unrelated,
              "A outra organização contém o " + query + ".",
            );

            const requested = [
              publicPage,
              personal,
              archived,
              titleOnly,
              privateBoard,
              foreign,
              randomUUID(),
            ];
            const publicResult = data(
              await search(owner, requested, "  " + query + "  "),
            );
            assert.deepEqual(
              publicResult.items.map((item: { id: string }) => item.id),
              [publicPage],
            );
            assert.deepEqual(publicResult.deferred, []);
            assert.match(publicResult.items[0].excerpt, /marcador de busca/i);
            assert.deepEqual(Object.keys(publicResult.items[0]).sort(), [
              "excerpt",
              "id",
            ]);

            const personalResult = data(await search(unrelated, requested));
            assert.deepEqual(
              personalResult.items.map((item: { id: string }) => item.id).sort(),
              [publicPage, personal].sort(),
            );
            assert.deepEqual(personalResult.deferred, []);
            assert.deepEqual(
              data(await search(unrelated, requested, "nenhum resultado trouxe")),
              {
                items: [],
                deferred: [],
              },
            );
            assert.equal((await search(undefined, requested)).statusCode, 401);
            assert.equal((await search(guest, requested)).statusCode, 404);

            for (const invalid of [
              { pages: [], query },
              { pages: [publicPage, publicPage.toUpperCase()], query },
              { pages: ["invalid"], query },
              { pages: Array.from({ length: 25 }, () => randomUUID()), query },
              { pages: [publicPage], query: " a " },
              { pages: [publicPage], query: "x".repeat(161) },
              { pages: [publicPage], query, extra: true },
            ]) {
              assert.equal(
                (await call("POST", route, unrelated, invalid)).statusCode,
                400,
              );
            }
          } finally {
            data(
              await call("POST", base + "/rooms/" + archived + "/archive", owner, {
                archived: false,
              }),
            );
            data(
              await call("POST", otherBase + "/settings", unrelated, {
                enabled: initialPlugins,
              }),
            );
          }
        },
      );
      await t.test(
        "vote reports recheck counts, preserve privacy and replay once",
        async () => {
          const root = base + "/rooms/" + privateBoard;
          const doc = new Y.Doc(), noteId = randomUUID(), area = randomUUID();
          doc.getMap("frames").set(area, "Hipóteses");
          const note = new Y.Map();
          doc.getMap("cards").set(noteId, note);
          note.set("x", 100);
          note.set("y", 700);
          note.set("frameId", area);
          note.set("body", new Y.Text("Rodízio de duplas"));
          for (let i=0;i<2;i++)
            doc.getMap("votes").set(randomUUID(), { cardId: noteId, memberId: unrelatedId });
          data(await call("POST", root+"/updates", unrelated, {
            update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
          }), 201);
          doc.destroy();
          const path = root + "/page-from-votes";
          const item = { id:noteId, body:"Rodízio de duplas", count:1 };
          const report = { area, label:"Hipóteses", total:1, items:[item] };
          const request = { title:"Prioridades", x:440, y:700, report };
          assert.equal((await call("POST",path,owner,request)).statusCode,404);
          for (const change of [{count:2},{body:"Outro texto"}]) {
            assert.equal((await call("POST",path,unrelated,{
              ...request, report:{...report,items:[{...item,...change}]},
            })).statusCode,409);
          }
          const key = { "idempotency-key": randomUUID() };
          const result = data(await call("POST",path,unrelated,request,key),201);
          assert.deepEqual(data(await call("POST",path,unrelated,request,key),201),result);
          const route = base + "/rooms/" + result.id;
          assert.equal((await call("GET",route,owner)).statusCode,404);
          const page = new Y.Doc();
          for (const update of data(await call("GET",route,unrelated)).updates)
            Y.applyUpdate(page,Buffer.from(update,"base64"));
          const text = page.getXmlFragment("default").toString();
          assert.ok(text.includes("Hipóteses") && text.includes("Rodízio de duplas") && text.includes("<paragraph>1</paragraph>") && text.includes("<table>"));
          assert.ok(text.includes(noteId) && !text.includes(unrelatedId));
          page.destroy();
        },
      );
      await t.test(
        "notes create a private linked page once and reject stale text",
        async () => {
          const root = base + "/rooms/" + privateBoard;
          const source = new Y.Doc();
          const noteId = randomUUID();
          const note = new Y.Map();
          source.getMap("cards").set(noteId, note);
          note.set("x", 0);
          note.set("y", 0);
          note.set("body", new Y.Text("Registro pessoal"));
          data(
            await call("POST", root + "/updates", unrelated, {
              update: Buffer.from(Y.encodeStateAsUpdate(source)).toString(
                "base64",
              ),
            }),
            201,
          );
          const path = root + "/page-from-notes";
          const input = {
            title: "Reflexão",
            x: 300,
            y: 0,
            notes: [{ id: noteId, body: "Registro pessoal" }],
          };
          assert.equal(
            (await call("POST", path, owner, input)).statusCode,
            404,
          );
          assert.equal(
            (await call("POST", path, unrelated, { ...input, personal: false }))
              .statusCode,
            400,
          );
          const before = data(await call("GET", base, unrelated)).rooms.length;
          assert.equal(
            (
              await call("POST", path, unrelated, {
                ...input,
                notes: [{ id: noteId, body: "Versão antiga" }],
              })
            ).statusCode,
            409,
          );
          assert.equal(
            data(await call("GET", base, unrelated)).rooms.length,
            before,
          );
          const key = { "idempotency-key": randomUUID() };
          const result = data(
            await call("POST", path, unrelated, input, key),
            201,
          );
          assert.deepEqual(
            data(await call("POST", path, unrelated, input, key), 201),
            result,
          );
          assert.equal(
            data(await call("GET", base, unrelated)).rooms.length,
            before + 1,
          );
          const pagePath = base + "/rooms/" + result.id;
          assert.equal((await call("GET", pagePath, owner)).statusCode, 404);
          const pageDoc = new Y.Doc();
          for (const u of data(await call("GET", pagePath, unrelated)).updates)
            Y.applyUpdate(pageDoc, Buffer.from(u, "base64"));
          const reference = pageDoc.getXmlFragment("default").get(0);
          assert.ok(reference instanceof Y.XmlElement);
          assert.equal(reference.getAttribute("cardId"), noteId);
          assert.ok(
            pageDoc.getXmlFragment("default").toString().includes(privateBoard),
          );
          assert.ok(
            pageDoc
              .getXmlFragment("default")
              .toString()
              .includes("Registro pessoal"),
          );
          Y.applyUpdate(source, Buffer.from(result.update, "base64"));
          assert.equal(source.getMap("cards").size, 2);
          assert.equal(String(note.get("body")), "Registro pessoal");
          const endpoint = root + "/linked-page";
          const link = {
            title: "Próxima pergunta",
            from: result.cardId,
            x: 590,
            y: 0,
          };
          assert.equal(
            (await call("POST", endpoint, owner, link)).statusCode,
            404,
          );
          assert.equal(
            (
              await call("POST", endpoint, unrelated, {
                ...link,
                from: randomUUID(),
              })
            ).statusCode,
            409,
          );
          assert.equal(
            (await call("POST", endpoint, unrelated, { ...link, x: 305 }))
              .statusCode,
            409,
          );
          assert.equal(
            (
              await call("POST", endpoint, unrelated, {
                ...link,
                personal: false,
              })
            ).statusCode,
            400,
          );
          assert.equal(
            data(await call("GET", base, unrelated)).rooms.length,
            before + 1,
          );
          const linkKey = { "idempotency-key": randomUUID() };
          const linked = data(
            await call("POST", endpoint, unrelated, link, linkKey),
            201,
          );
          assert.deepEqual(
            data(await call("POST", endpoint, unrelated, link, linkKey), 201),
            linked,
          );
          assert.equal(
            data(await call("GET", base, unrelated)).rooms.length,
            before + 2,
          );
          Y.applyUpdate(source, Buffer.from(linked.update, "base64"));
          assert.deepEqual(
            [...source.getMap("edges").values()],
            [{ from: result.cardId, to: linked.cardId }],
          );
          const linkedPath = base + "/rooms/" + linked.id;
          assert.equal((await call("GET", linkedPath, owner)).statusCode, 404);
          const linkedPage = new Y.Doc();
          for (const u of data(await call("GET", linkedPath, unrelated))
            .updates)
            Y.applyUpdate(linkedPage, Buffer.from(u, "base64"));
          const linkedRoot = linkedPage.getXmlFragment("default");
          const origin = linkedRoot.get(0);
          assert.ok(origin instanceof Y.XmlElement);
          assert.equal(origin.getAttribute("cardId"), result.cardId);
          assert.doesNotMatch(linkedRoot.toString(), /Registro pessoal/);
          linkedPage.destroy();
          pageDoc.destroy();
          source.destroy();
        },
      );
      const privateChild = await createRoom(unrelated, {
        kind: "page",
        title: "Subpágina privada",
        personal: true,
        parentId: privatePage,
      });
      assert.equal(
        (await call("GET", base + "/rooms/" + privatePage, owner)).statusCode,
        404,
      );
      assert.equal(
        (await call("GET", base + "/rooms/" + privateBoard, owner)).statusCode,
        404,
      );
      assert.equal(
        (
          await call(
            "POST",
            base + "/rooms/" + privatePage + "/rename",
            owner,
            { title: "Tentativa do owner", expectedTitle: "Outro título" },
          )
        ).statusCode,
        404,
      );
      assert.equal(
        (
          await call(
            "POST",
            base + "/rooms/" + privatePage + "/archive",
            owner,
            { archived: true },
          )
        ).statusCode,
        404,
      );
      assert.equal(
        (await patchContext(privateChild, owner, null)).statusCode,
        404,
      );
      assert.equal(
        (await catalog(owner)).rooms.some(
          (room: { personal: boolean }) => room.personal,
        ),
        false,
      );
      await transaction(async (client) => {
        await client.query(
          "SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
          [organization.organization.id, ownerId],
        );
        assert.equal(
          (
            await client.query(
              "SELECT id FROM collaboration_rooms WHERE id=$1",
              [privatePage],
            )
          ).rowCount,
          0,
        );
      });

      const privatePath = "/rooms/" + privatePage;
      assert.equal(
        (await call("GET", base + privatePath + "/agent-jobs", unrelated))
          .statusCode,
        422,
      );
      data(
        await call("POST", base + privatePath + "/updates", unrelated, {
          update: "AAA=",
        }),
        201,
      );
      const links = async (who: Actor) =>
        data(await call("GET", base + channel + "/backlinks", who)).sources.map(
          (source: { id: string }) => source.id,
        );
      const referenceDoc = new Y.Doc();
      const referenceNode = new Y.XmlElement("roomReference");
      referenceNode.setAttribute("roomId", channel.slice("/rooms/".length));
      referenceDoc.getXmlFragment("default").push([referenceNode]);
      data(
        await call("POST", base + privatePath + "/updates", unrelated, {
          update: Buffer.from(Y.encodeStateAsUpdate(referenceDoc)).toString(
            "base64",
          ),
        }),
        201,
      );
      referenceDoc.destroy();
      assert.ok((await links(unrelated)).includes(privatePage));
      assert.ok(!(await links(owner)).includes(privatePage));
      await t.test("channel references resolve only active, authorized pages and board occurrences", async () => {
        const path = base + channel + "/backlinks?viaPage=";
        const note = await createRoom(unrelated, {
          kind: "page", title: "Nota da conversa", personal: true,
          channelLink: "/channels/" + channel.slice(7),
        });
        const list = async (reader: Actor) => {
          const found: string[] = [];
          let cursor = "";
          do {
            const result = data(await call("GET", base + channel + "/backlinks" + cursor, reader));
            found.push(...result.sources.map((r: { id: string }) => r.id));
            cursor = result.after ? "?after=" + result.after : "";
          } while (cursor);
          return found;
        };
        assert.ok((await list(unrelated)).includes(note));
        assert.ok(!(await list(owner)).includes(note));
        const boardId = await createRoom(unrelated, {
          kind: "board", title: "Ocorrências pessoais", personal: true,
        });
        const doc = new Y.Doc(), card = randomUUID();
        const cards = doc.getMap<Y.Map<unknown>>("cards");
        cards.set(card, new Y.Map<unknown>([["x", 20], ["y", 30], ["pageId", note]]));
        data(await call("POST", base + "/rooms/" + boardId + "/updates", unrelated, {
          update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
        }), 201);
        doc.destroy();
        const via = path + note;
        const result = data(await call("GET", via, unrelated));
        assert.deepEqual(result.sources.find((r: { id: string }) => r.id === boardId), {
          id: boardId, title: "Ocorrências pessoais", kind: "board", personal: true,
          hits: [{ cardId: card }],
        });
        for (const url of [via, via + "&after=" + boardId]) {
          const denied = await call("GET", url, owner);
          assert.equal(denied.statusCode, 404);
          assert.ok(!denied.body.includes(boardId));
        }
        assert.equal((await call("GET", path + privateChild, unrelated)).statusCode, 404);
        assert.equal((await call("GET", via + "&connections=1", unrelated)).statusCode, 400);
        data(await call("POST", base + "/rooms/" + note + "/archive", unrelated, { archived: true }));
        assert.equal((await call("GET", via + "&after=" + boardId, unrelated)).statusCode, 404);
        data(await call("POST", base + "/rooms/" + note + "/archive", unrelated, { archived: false }));
      });
      const graphPath = "/backlinks?connections=1";
      const graph = data(await call("GET", base + privatePath + graphPath, unrelated));
      assert.equal(graph.center.personal, true);
      assert.deepEqual(graph.outgoing.map((r: { id: string }) => r.id), [channel.slice(7)]);
      assert.equal((await call("GET", base + privatePath + graphPath, owner)).statusCode, 404);
      const source = await create("page", "Mapa de referências");
      const graphDoc = new Y.Doc();
      for (const target of [privatePage, source, dmId, channel.slice(7), channel.slice(7)]) {
        const ref = new Y.XmlElement("roomReference");
        ref.setAttribute("roomId", target);
        graphDoc.getXmlFragment("default").push([ref]);
      }
      const sourcePath = base + "/rooms/" + source;
      data(await call("POST", sourcePath + "/updates", owner, {
        update: Buffer.from(Y.encodeStateAsUpdate(graphDoc)).toString("base64"),
      }), 201);
      graphDoc.destroy();
      const visible = async (actor: Actor) =>
        data(await call("GET", sourcePath + graphPath, actor)).outgoing.map((r: { id: string }) => r.id);
      assert.deepEqual(await visible(owner), [channel.slice(7)]);
      assert.deepEqual(new Set(await visible(unrelated)), new Set([privatePage, channel.slice(7)]));
      assert.equal((await call("GET", base + dm + graphPath, owner)).statusCode, 422);
      assert.equal(
        (await call("GET", base + dm + "/backlinks", owner)).statusCode,
        422,
      );
      const snapshot = async (actor: Actor, known?: string) =>
        data(
          await call(
            "GET",
            sourcePath + graphPath + (known ? "&known=" + known : ""),
            actor,
          ),
        );
      const ownRevision = (await snapshot(owner)).revision;
      const otherRevision = (await snapshot(unrelated)).revision;
      assert.match(ownRevision, /^[0-9a-f]{64}$/);
      assert.deepEqual(await snapshot(owner, ownRevision), {
        revision: ownRevision,
        unchanged: true,
      });
      assert.equal(
        (await call("GET", sourcePath + graphPath + "&known=bad", owner))
          .statusCode,
        400,
      );
      const privateBefore = data(
        await call("GET", base + privatePath, unrelated),
      );
      data(
        await call("POST", base + privatePath + "/rename", unrelated, {
          title: "Caderno pessoal",
        }),
      );
      data(
        await call("POST", base + privatePath + "/archive", unrelated, {
          archived: true,
        }),
      );
      assert.equal(
        (await call("GET", base + privatePath, unrelated)).statusCode,
        404,
      );
      assert.equal(
        (await catalog(unrelated)).archived[0].title,
        "Caderno pessoal",
      );
      assert.deepEqual(await snapshot(owner, ownRevision), {
        revision: ownRevision,
        unchanged: true,
      });
      const removed = await snapshot(unrelated, otherRevision);
      assert.notEqual(removed.revision, otherRevision);
      assert.deepEqual(
        removed.outgoing.map((r: { id: string }) => r.id),
        [channel.slice(7)],
      );
      assert.equal(
        (
          await call(
            "GET",
            base + privatePath + graphPath + "&known=" + graph.revision,
            unrelated,
          )
        ).statusCode,
        404,
      );
      const newSource = await create("page", "Nova referência remota");
      const freshDoc = new Y.Doc();
      const newLink = new Y.XmlElement("roomReference");
      newLink.setAttribute("roomId", source);
      freshDoc.getXmlFragment("default").push([newLink]);
      data(
        await call("POST", base + "/rooms/" + newSource + "/updates", owner, {
          update: Buffer.from(Y.encodeStateAsUpdate(freshDoc)).toString(
            "base64",
          ),
        }),
        201,
      );
      freshDoc.destroy();
      const updated = await snapshot(owner, ownRevision);
      assert.notEqual(updated.revision, ownRevision);
      let batch = updated;
      while (!batch.sources.some((r: { id: string }) => r.id === newSource)) {
        assert.ok(batch.after, "missing new citation");
        batch = data(
          await call(
            "GET",
            sourcePath + "/backlinks?after=" + encodeURIComponent(batch.after),
            owner,
          ),
        );
      }
      assert.ok(!(await links(unrelated)).includes(privatePage));
      assert.equal((await catalog(owner)).archived, undefined);
      assert.equal(
        (await catalog(unrelated)).rooms.find(
          (room: { id: string }) => room.id === privateChild,
        ).parentId,
        privatePage,
      );
      data(
        await call("POST", base + privatePath + "/archive", unrelated, {
          archived: false,
        }),
      );
      assert.deepEqual(
        data(await call("GET", base + privatePath, unrelated)),
        privateBefore,
      );

      const publicParent = await createRoom(owner, {
        kind: "page",
        title: "Pesquisa",
      });
      const publicChild = await createRoom(unrelated, {
        kind: "page",
        title: "Campo",
        parentId: publicParent,
        circleId,
      });
      const publicPage = await createRoom(owner, {
        kind: "page",
        title: "Notas da organização",
        circleId,
      });
      const publicSubpage = await createRoom(owner, {
        kind: "page",
        title: "Subpágina da organização",
        parentId: publicPage,
      });
      const publicBoard = await createRoom(owner, {
        kind: "board",
        title: "Quadro de campo",
        circleId,
      });
      const child = (await catalog(owner)).rooms.find(
        (room: { id: string }) => room.id === publicChild,
      );
      assert.equal(child.kind, "page");
      assert.equal(child.title, "Campo");
      assert.equal(child.personal, false);
      assert.equal(child.parentId, publicParent);
      assert.equal(child.circleId, circleId);
      assert.equal(
        (await catalog(unrelated)).rooms.find(
          (room: { id: string }) => room.id === publicSubpage,
        ).parentId,
        publicPage,
      );
      assert.equal(
        (await catalog(unrelated)).rooms.find(
          (room: { id: string }) => room.id === publicBoard,
        ).circleId,
        circleId,
      );
      assert.equal(
        (await patchContext(publicChild, unrelated, null)).statusCode,
        403,
      );
      assert.equal(
        (await patchContext(publicChild, owner, publicBoard)).statusCode,
        422,
      );
      assert.equal(
        (await patchContext(publicParent, owner, publicParent)).statusCode,
        422,
      );
      assert.equal(
        (await patchContext(publicParent, owner, publicChild)).statusCode,
        422,
      );
      assert.equal(
        (await patchContext(privateChild, unrelated, publicPage)).statusCode,
        422,
      );
      assert.equal(
        (await patchContext(privateChild, unrelated, null, circleId))
          .statusCode,
        422,
      );
      assert.equal(
        (await patchContext(publicBoard, owner, null, foreignCircleId))
          .statusCode,
        404,
      );
      assert.equal(
        (await patchContext(publicSubpage, owner, privatePage)).statusCode,
        422,
      );
      assert.equal(
        (
          await call("POST", base + "/rooms", unrelated, {
            kind: "channel",
            title: "Incompatível",
            personal: true,
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await call("POST", base + "/rooms", unrelated, {
            kind: "board",
            title: "Vínculo invisível",
            circleId: foreignCircleId,
          })
        ).statusCode,
        404,
      );

      data(await patchContext(publicChild, owner, null, circleId));
      data(await patchContext(privateChild, unrelated, null));
      const [a, b] = await Promise.all([
        patchContext(publicChild, owner, publicParent, circleId),
        patchContext(publicParent, owner, publicChild),
      ]);
      assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 422]);
    },
  );

  await t.test("page copies, revision retention and locks respect the original scope", async () => {
    const privateId = data(await call("POST",base+"/rooms",owner,{kind:"page",title:"Caderno",personal:true}),201).id;
    const path = base+"/rooms/"+privateId;
    const doc = new Y.Doc();
    const update = () => ({update:Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64")});
    for(let i=0;i<11;i++){
      doc.getXmlFragment("default").push([new Y.XmlElement("paragraph")]);
      data(await call("POST",path+"/updates",owner,update()),201);
    }
    assert.equal((await call("GET",path+"/versions",unrelated)).statusCode,404);
    assert.equal((await call("POST",path+"/copy",unrelated,{})).statusCode,404);
    const history=data(await call("GET",path+"/versions",owner));
    assert.equal(history.versions.length,8);
    assert.equal(history.versions[0].version,"10");
    assert(!JSON.stringify(history).includes("source"));
    assert.equal((await call("POST",path+"/copy",owner,{version:"1"})).statusCode,409);
    const copy=data(await call("POST",path+"/copy",owner,{version:"10"}));
    const target=base+"/rooms/"+copy.id;
    assert.equal((await call("GET",target,unrelated)).statusCode,404);
    const restored=new Y.Doc();
    Y.applyUpdate(restored,Buffer.from(data(await call("GET",target,owner)).updates[0],"base64"));
    assert.equal(restored.getXmlFragment("default").length,10);
    data(await call("POST",path+"/lock",owner,{locked:true}));
    assert.equal((await call("POST",path+"/updates",owner,update())).statusCode,403);
    data(await call("POST",path+"/lock",owner,{locked:false}));
    data(await call("POST",path+"/updates",owner,update()),201);
    assert.equal((await call("POST",base+"/rooms/"+(await create("page","Trava compartilhada"))+"/lock",unrelated,{locked:true})).statusCode,403);
    assert.equal((await call("POST",base+"/rooms/"+(await create("board","Quadro de teste"))+"/copy",owner,{})).statusCode,422);
    for(const room of [path,target]) data(await call("POST",room+"/archive",owner,{archived:true}));
  });

  await t.test(
    "only the authenticated participant can change a board vote, even when its card is absent",
    async () => {
      const path = "/rooms/" + (await create("board", "Votação da oficina"));
      const cardId = randomUUID();
      const voteId = randomUUID();
      const send = (a: Actor, doc: Y.Doc) =>
        call("POST", base + path + "/updates", a, {
          update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
        });
      const open = async (a: Actor) => {
        const doc = new Y.Doc();
        const { updates } = data(await call("GET", base + path, a));
        for (const update of updates)
          Y.applyUpdate(doc, Buffer.from(update, "base64"));
        return doc;
      };
      const placeCard = (doc: Y.Doc) => {
        const card = new Y.Map();
        card.set("x", 20);
        card.set("y", 20);
        card.set("body", "Decisão");
        doc.getMap("cards").set(cardId, card);
      };

      const ownerBoard = await open(owner);
      placeCard(ownerBoard);
      ownerBoard.getMap("votes").set(voteId, { cardId, memberId: ownerId });
      data(await send(owner, ownerBoard), 201);
      ownerBoard.destroy();

      const forged = await open(unrelated);
      forged.getMap("votes").set(randomUUID(), { cardId, memberId: ownerId });
      assert.equal((await send(unrelated, forged)).statusCode, 403);
      forged.destroy();
      const reassigned = await open(unrelated);
      reassigned.getMap("votes").set(voteId, { cardId, memberId: unrelatedId });
      assert.equal((await send(unrelated, reassigned)).statusCode, 403);
      reassigned.destroy();
      const erased = await open(unrelated);
      erased.getMap("votes").delete(voteId);
      assert.equal((await send(unrelated, erased)).statusCode, 403);
      erased.destroy();

      const withoutCard = await open(unrelated);
      withoutCard.getMap("cards").delete(cardId);
      data(await send(unrelated, withoutCard), 201);
      withoutCard.destroy();
      const restored = await open(unrelated);
      assert.equal(restored.getMap("cards").has(cardId), false);
      assert.deepEqual(restored.getMap("votes").get(voteId), {
        cardId,
        memberId: ownerId,
      });
      placeCard(restored);
      const otherVoteId = randomUUID();
      restored
        .getMap("votes")
        .set(otherVoteId, { cardId, memberId: unrelatedId });
      data(await send(unrelated, restored), 201);
      restored.destroy();
      const ownerCannotRemoveOther = await open(owner);
      ownerCannotRemoveOther.getMap("votes").delete(otherVoteId);
      assert.equal((await send(owner, ownerCannotRemoveOther)).statusCode, 403);
      ownerCannotRemoveOther.destroy();
    },
  );

  await t.test(
    "channel excerpts preserve order, privacy and atomicity across retries",
    async () => {
      const ch = base + "/rooms/" + (await historicalRoom("Fontes"));
      const privateRoom = await historicalRoom("Clara", unrelatedId);
      const roomId = ch.split("/").at(-1)!;
      const root = await historicalMessage(roomId, "Pergunta efêmera");
      const reply = await historicalMessage(roomId, "Resposta efêmera", root);
      const otherRoot = await historicalMessage(roomId, "Discussão separada");
      const endpoint = ch + "/message-page";
      const input = {
        messages: [reply, root],
        title: "Seleção",
        personal: true,
      };
      const key = { "idempotency-key": randomUUID() };
      const capture = async () =>
        data(await call("POST", endpoint, owner, input, key), 201);
      const saved = await capture();
      assert.equal(saved.added, 2);
      assert.deepEqual(await capture(), saved);
      const personal = base + "/rooms/" + saved.id;
      assert.equal((await call("GET", personal, unrelated)).statusCode, 404);
      const append = { messages: input.messages, pageId: saved.id };
      assert.equal(
        (await call("POST", endpoint, unrelated, append)).statusCode,
        404,
      );
      assert.equal(
        (
          await call(
            "POST",
            base + "/rooms/" + privateRoom + "/message-page",
            owner,
            input,
          )
        ).statusCode,
        422,
      );
      assert.equal(
        (await call("POST", endpoint, owner, { ...input, ...append }))
          .statusCode,
        400,
      );
      assert.equal(
        (
          await call("POST", endpoint, owner, {
            ...input,
            messages: [otherRoot, reply],
          })
        ).statusCode,
        422,
      );
      const pageId = await create("page", "Fontes da discussão");
      const added = await Promise.all(
        [owner, unrelated].map(
          async (a) =>
            data(await call("POST", endpoint, a, { ...append, pageId }), 201)
              .added,
        ),
      );
      assert.deepEqual(added.sort(), [0, 2]);
      const shared = base + "/rooms/" + pageId;
      const detail = data(await call("GET", shared, unrelated));
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, Buffer.from(detail.updates[0], "base64"));
        const fragment = doc.getXmlFragment("default");
        assert.deepEqual(
          fragment
            .toArray()
            .flatMap((n) =>
              n instanceof Y.XmlElement && n.nodeName === "roomReference"
                ? [n.getAttribute("messageId")]
                : [],
            ),
          [root, reply],
        );
        assert.doesNotMatch(fragment.toString(), /efêmera/);
      } finally {
        doc.destroy();
      }
      await withHistory(organizationId, ownerId, (client) => client.query(
        "UPDATE collaboration_messages SET removed_at=clock_timestamp(), text='' WHERE organization_id=$1 AND room_id=$2 AND id=$3",
        [organizationId, roomId, reply],
      ));
      const count = () =>
        call("GET", base, owner).then((r) => data(r).rooms.length);
      const before = await count();
      assert.equal(
        (await call("POST", endpoint, owner, input)).statusCode,
        409,
      );
      assert.equal(await count(), before);
      for (const dest of [shared, personal])
        data(await call("POST", dest + "/archive", owner, { archived: true }));
    },
  );

  await t.test("record pages lazily merge bodies and retain live ancestry and access checks", async () => {
    const tenant = data(await call("POST", "/organizations", owner, {
      name: "Páginas de registros",
    }), 201);
    const root = "/organizations/" + tenant.organization.id;
    const namespace = root + "/collaboration";
    const peer = await actor("Editora de registros");
    const membership = data(await call("POST", root + "/members", owner, {
      accountId: peer.id,
    }), 201).membership.id;
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    const room = data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title: "Oficinas",
    }), 201).id as string;
    const pageRoute = namespace + "/rooms/" + room;
    const encode = (doc: Y.Doc) => Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
    const addCollection = (doc: Y.Doc, legacy = false) => {
      const makeId = () => legacy ? randomUUID().toUpperCase() : randomUUID();
      const collectionId = makeId(), rowId = makeId();
      const node = new Y.XmlElement("knowledgeCollection");
      node.setAttribute("id", collectionId);
      doc.getXmlFragment("default").push([node]);
      const rows = new Y.Map();
      rows.set(rowId, new Y.Map<unknown>(Object.entries({ name: "Oficina", status: "todo", rank: 0 })));
      doc.getMap("collections").set(collectionId, new Y.Map<unknown>(Object.entries({
        title: "Programação", fields: new Y.Map(), rows,
      })));
      return { collectionId, rowId, node, rows, path: collectionId + "." + rowId };
    };
    const parent = new Y.Doc();
    const record = addCollection(parent);
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    const route = pageRoute + "/records/" + record.path;
    const stored = async () => transaction(async (client) => {
      await client.query("SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
        [tenant.organization.id, tenant.membership.id]);
      return (await client.query("SELECT path FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2", [tenant.organization.id, room])).rows;
    });
    const blank = data(await call("GET", route, owner));
    assert.deepEqual(blank.updates, []);
    assert.match(blank.revision, /^[0-9a-f]{64}$/);
    assert.deepEqual(await stored(), []);
    assert.deepEqual(data(await call("GET", route + "?revision=" + blank.revision, peer)), blank);
    assert.deepEqual(await stored(), []);
    const paragraph = (text: string) => {
      const doc = new Y.Doc(), node = new Y.XmlElement("paragraph");
      node.push([new Y.XmlText(text)]);
      doc.getXmlFragment("default").push([node]);
      const update = encode(doc);
      doc.destroy();
      return update;
    };
    const first = paragraph("Primeira pauta"), second = paragraph("Segunda pauta");
    const key = { "idempotency-key": randomUUID() };
    const written = await Promise.all([
      call("POST", route + "/updates", owner, { update: first }, key),
      call("POST", route + "/updates", peer, { update: second }),
    ]);
    for (const response of written) assert.deepEqual(data(response), { ok: true });
    assert.deepEqual(await stored(), [{ path: record.path.replaceAll(".", "/") }]);
    const latest = data(await call("GET", route, peer));
    assert.notEqual(latest.revision, blank.revision);
    const body = new Y.Doc();
    for (const update of latest.updates) Y.applyUpdate(body, Buffer.from(update, "base64"));
    assert.match(body.getXmlFragment("default").toString(), /Primeira pauta/);
    assert.match(body.getXmlFragment("default").toString(), /Segunda pauta/);
    assert.deepEqual(data(await call("GET", route + "?revision=" + latest.revision, owner)), {
      updates: [], revision: latest.revision,
    });
    assert.deepEqual(data(await call("POST", route + "/updates", owner, { update: first }, key)), { ok: true });
    assert.equal(data(await call("GET", route, owner)).revision, latest.revision);
    for (const update of ["not-base64", "AAE=", paragraph("Valid paragraph").slice(0, 5)]) {
      assert.equal((await call("POST", route + "/updates", owner, { update })).statusCode, 400);
    }
    const forbidden = new Y.Doc(), script = new Y.XmlElement("script");
    script.push([new Y.XmlText("invalid record content")]);
    forbidden.getXmlFragment("default").push([script]);
    assert.equal((await call("POST", route + "/updates", owner, { update: encode(forbidden) })).statusCode, 400);
    forbidden.destroy();
    assert.equal(data(await call("GET", route, owner)).revision, latest.revision);
    for (const path of [record.collectionId, record.path.toUpperCase(), record.path + ".bad", Array(9).fill(record.path).join(".")]) {
      assert.equal((await call("GET", pageRoute + "/records/" + path, owner)).statusCode, 400);
    }
    assert.equal((await call("GET", route + "?revision=invalid", owner)).statusCode, 400);
    const missing = pageRoute + "/records/" + record.collectionId + "." + randomUUID();
    assert.equal((await call("GET", missing, owner)).statusCode, 404);
    assert.equal((await call("GET", missing + "?preview=cover", owner)).statusCode, 404);
    const styling = new Y.Doc();
    const cover = "data:image/jpeg;base64,/9j/2Q==";
    const styles = styling.getMap("pageStyle");
    styles.set("cover", cover);
    styles.set("position", "35");
    styles.set("icon", "📘");
    styles.set("font", "serif");
    styles.set("width", "wide");
    assert.deepEqual(data(await call("POST", route + "/updates", owner, { update: encode(styling) })), { ok: true });
    styling.destroy();
    const image = await call("GET", route + "?preview=cover", peer);
    assert.equal(image.headers["cache-control"], "no-store");
    assert.deepEqual(data(image), { cover, position: "35", icon: "📘" });
    assert.deepEqual(data(await call("GET", pageRoute + "/page-cover", owner)), {});
    assert.equal((await call("GET", route + "?preview=cover", unrelated)).statusCode, 404);
    const studioHistory = data(await call("GET", route + "/versions", peer));
    assert.ok(Number(studioHistory.edits) >= 2);
    assert.ok(studioHistory.versions.length > 0);
    const old = data(await call("GET", route + "/versions/" + studioHistory.versions[0].version, peer));
    assert.match(old.text, /pauta/);
    assert.equal((await call("POST", route + "/lock", peer, { locked: true })).statusCode, 403);
    assert.deepEqual(data(await call("POST", route + "/lock", owner, { locked: true })), { locked: true });
    assert.equal(data(await call("GET", route, peer)).locked, true);
    assert.equal((await call("POST", route + "/updates", peer, { update: paragraph("Bloqueada") })).statusCode, 403);
    assert.equal(data(await call("GET", pageRoute, owner)).locked, undefined);
    assert.deepEqual(data(await call("POST", route + "/lock", owner, { locked: false })), { locked: false });
    assert.equal(data(await call("GET", route, peer)).locked, undefined);
    const copiedRecord = data(await call("POST", route + "/copy", peer, {}));
    const copyRoute = namespace + "/rooms/" + copiedRecord.id;
    assert.deepEqual(data(await call("GET", copyRoute + "/page-cover", peer)), { cover, position: "35", icon: "📘" });
    assert.deepEqual(data(await call("GET", copyRoute + "/page-cover?part=icon", peer)), { icon: "📘" });
    assert.equal((await call("GET", copyRoute + "/page-cover?part=icon", unrelated)).statusCode, 404);

    assert.equal((await call("POST", missing + "/updates", owner, { update: first })).statusCode, 404);

    const trashAndRestore = async (
      doc: Y.Doc,
      containingRoute: string,
      entry: ReturnType<typeof addCollection>,
      recordRoute: string,
      replayKey: Record<string, string>,
    ) => {
      const before = data(await call("GET", recordRoute, owner));
      const row = entry.rows.get(entry.rowId) as Y.Map<unknown>;
      row.set("trashed", true);
      data(await call("POST", containingRoute + "/updates", owner, { update: encode(doc) }), containingRoute === pageRoute ? 201 : 200);
      assert.equal((await call("GET", recordRoute, owner)).statusCode, 404);
      assert.equal((await call("GET", recordRoute + "?revision=" + before.revision, peer)).statusCode, 404);
      assert.equal((await call("POST", recordRoute + "/updates", owner, { update: paragraph("Não deve entrar na lixeira") })).statusCode, 404);
      assert.equal((await call("POST", recordRoute + "/updates", owner, { update: first }, replayKey)).statusCode, 404);
      row.delete("trashed");
      data(await call("POST", containingRoute + "/updates", owner, { update: encode(doc) }), containingRoute === pageRoute ? 201 : 200);
      assert.deepEqual(data(await call("GET", recordRoute, owner)), before);
    };
    const rejectIdentityReplacement = async (
      doc: Y.Doc,
      containingRoute: string,
      entry: ReturnType<typeof addCollection>,
    ) => {
      for (const replacement of ["row", "uppercase alias", "rows map", "collection"]) {
        const candidate = new Y.Doc();
        Y.applyUpdate(candidate, Y.encodeStateAsUpdate(doc));
        const collections = candidate.getMap("collections");
        const collection = collections.get(entry.collectionId) as Y.Map<unknown>;
        const rows = collection.get("rows") as Y.Map<unknown>;
        const newRow = new Y.Map<unknown>(Object.entries({ name: "Outra identidade", status: "todo", rank: 0 }));
        if (replacement === "row" || replacement === "uppercase alias") {
          rows.delete(entry.rowId);
          rows.set(replacement === "uppercase alias" ? entry.rowId.toUpperCase() : entry.rowId, newRow);
        } else {
          const newRows = new Y.Map<unknown>();
          newRows.set(entry.rowId, newRow);
          if (replacement === "rows map") collection.set("rows", newRows);
          else collections.set(entry.collectionId, new Y.Map<unknown>(Object.entries({
            title: "Outra coleção", fields: new Y.Map(), rows: newRows,
          })));
        }
        const denied = await call("POST", containingRoute + "/updates", owner, { update: encode(candidate) });
        assert.equal(denied.statusCode, 400, replacement + ": " + denied.body);
        assert.equal(denied.json().error.code, "INVALID_REQUEST", replacement);
        candidate.destroy();
      }
    };
    const searchRoute = namespace + "/record-search";
    const search = async (who = owner, pages = [room], query = "pauta", cursor?: string) => {
      const response = await call("POST", searchRoute, who, { pages, query, ...(cursor ? { cursor } : {}) });
      assert.equal(response.headers["cache-control"], "no-store");
      return data(response);
    };
    const firstHit = (await search()).items;
    assert.equal(firstHit.length, 1);
    assert.deepEqual({ ...firstHit[0], excerpt: undefined }, { id: room, path: record.path, name: "Oficina", collection: "Programação", excerpt: undefined });
    assert.match(firstHit[0].excerpt, /pauta/);
    for (const input of [
      { pages: [], query: "pauta" }, { pages: [room, room.toUpperCase()], query: "pauta" },
      { pages: Array.from({ length: 25 }, () => randomUUID()), query: "pauta" },
      { pages: [room], query: "x" }, { pages: [room], query: "pauta", cursor: "bad" },
    ]) assert.equal((await call("POST", searchRoute, owner, input)).statusCode, 400);
    await trashAndRestore(parent, pageRoute, record, route, key);

    const nested = addCollection(body);
    data(await call("POST", route + "/updates", owner, { update: encode(body) }));
    const nestedRoute = route + "." + nested.path;
    assert.deepEqual(data(await call("GET", nestedRoute, peer)).updates, []);
    data(await call("POST", nestedRoute + "/updates", peer, { update: paragraph("Pauta interna") }));
    const nestedRevision = data(await call("GET", nestedRoute, owner)).revision;
    assert.equal((await search(owner, [room], "interna")).items[0].path, record.path + "." + nested.path);
    const parentRow = record.rows.get(record.rowId) as Y.Map<unknown>;
    parentRow.set("trashed", true);
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    assert.deepEqual((await search()).items, []);
    parentRow.delete("trashed");
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    assert.equal((await search(owner, [room], "interna")).items.length, 1);
    let deepestRoute = nestedRoute;
    for (let depth = 3; depth <= 8; depth++) {
      const doc = new Y.Doc();
      for (const update of data(await call("GET", deepestRoute, owner)).updates)
        Y.applyUpdate(doc, Buffer.from(update, "base64"));
      const child = addCollection(doc);
      data(await call("POST", deepestRoute + "/updates", owner, { update: encode(doc) }));
      deepestRoute += "." + child.path;
      assert.deepEqual(data(await call("GET", deepestRoute, owner)).updates, []);
      doc.destroy();
    }
    data(await call("POST", deepestRoute + "/updates", owner, { update: paragraph("Oitavo nível") }));
    const deepestRevision = data(await call("GET", deepestRoute, owner)).revision;
    const nestedKey = { "idempotency-key": randomUUID() };
    data(await call("POST", nestedRoute + "/updates", owner, { update: first }, nestedKey));
    await trashAndRestore(body, route, nested, nestedRoute, nestedKey);
    await rejectIdentityReplacement(body, route, nested);
    nested.rows.delete(nested.rowId);
    data(await call("POST", route + "/updates", owner, { update: encode(body) }));
    await rejectIdentityReplacement(body, route, nested);
    assert.equal((await call("GET", nestedRoute, owner)).statusCode, 404);
    assert.equal((await call("POST", nestedRoute + "/updates", owner, { update: first }, nestedKey)).statusCode, 404);
    const freshNestedId = randomUUID();
    nested.rows.set(freshNestedId, new Y.Map<unknown>(Object.entries({ name: "Nova oficina interna", status: "todo", rank: 1 })));
    data(await call("POST", route + "/updates", owner, { update: encode(body) }));
    const freshNestedRoute = route + "." + nested.collectionId + "." + freshNestedId;
    assert.deepEqual(data(await call("GET", freshNestedRoute, owner)).updates, []);
    data(await call("POST", freshNestedRoute + "/updates", owner, { update: second }));

    body.getXmlFragment("default").delete(body.getXmlFragment("default").length - 1, 1);
    data(await call("POST", route + "/updates", owner, { update: encode(body) }));
    assert.equal((await call("GET", freshNestedRoute, peer)).statusCode, 404);
    assert.equal((await call("GET", nestedRoute + "?revision=" + nestedRevision, peer)).statusCode, 404);
    assert.equal((await call("GET", deepestRoute + "?revision=" + deepestRevision, owner)).statusCode, 404);
    assert.equal((await call("POST", nestedRoute + "/updates", peer, { update: first })).statusCode, 404);

    assert.equal((await search(owner, [room], "interna")).items.length, 0);
    const personalId = data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title: "Oficina pessoal", personal: true,
    }), 201).id;
    const privatePage = namespace + "/rooms/" + personalId;
    const privateDoc = new Y.Doc(), privateRecord = addCollection(privateDoc);
    data(await call("POST", privatePage + "/updates", owner, { update: encode(privateDoc) }), 201);
    const privateRoute = privatePage + "/records/" + privateRecord.path;
    const legacy = addCollection(privateDoc, true);
    data(await call("POST", privatePage + "/updates", owner, { update: encode(privateDoc) }), 201);
    const legacyRoute = privatePage + "/records/" + legacy.path.toLowerCase();
    data(await call("POST", legacyRoute + "/updates", owner, { update: second }));
    const legacyBody = data(await call("GET", legacyRoute, owner));
    assert.equal(legacyBody.updates.length, 1);
    legacy.rows.set(legacy.rowId.toLowerCase(), new Y.Map<unknown>(Object.entries({ name: "Duplicata", status: "todo", rank: 1 })));
    const duplicateAlias = await call("POST", privatePage + "/updates", owner, { update: encode(privateDoc) });
    assert.equal(duplicateAlias.statusCode, 400, duplicateAlias.body);
    assert.equal(duplicateAlias.json().error.code, "INVALID_REQUEST");
    assert.deepEqual(data(await call("GET", legacyRoute, owner)), legacyBody);
    data(await call("POST", privateRoute + "/updates", owner, { update: first }));
    assert.equal((await search(owner, [personalId])).items.length, 2);
    assert.deepEqual((await search(peer, [personalId])).items, []);
    const otherPlugins = data(await call("GET", otherBase + "/plugins", unrelated)).enabled;
    data(await call("POST", otherBase + "/settings", unrelated, { plugin: "pages", active: true }));
    assert.deepEqual(data(await call("POST", otherBase + "/record-search", unrelated, { pages: [room, personalId], query: "pauta" })).items, []);
    data(await call("POST", otherBase + "/settings", unrelated, { enabled: otherPlugins }));
    // More record bodies than one response, traversed without duplicate hits.
    const extra = Array.from({ length: 26 }, () => randomUUID());
    for (const [rank, rowId] of extra.entries()) record.rows.set(rowId, new Y.Map<unknown>(Object.entries({ name: "Entrada " + rank, status: "todo", rank: rank + 1 })));
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    for (const rowId of extra) data(await call("POST", pageRoute + "/records/" + record.collectionId + "." + rowId + "/updates", owner, { update: paragraph("Paginação dos registros") }));
    let batch = await search(owner, [room], "paginação");
    assert.ok(batch.cursor);
    assert.ok(batch.items.length <= 24);
    assert.equal((await call("POST", searchRoute, owner, { pages: [room], query: "outra", cursor: batch.cursor })).statusCode, 400);
    assert.equal((await call("POST", searchRoute, peer, { pages: [room], query: "paginação", cursor: batch.cursor })).statusCode, 400);
    const hits = [...batch.items];
    for (let count = 0; batch.cursor; count++) {
      assert.ok(count < 10);
      batch = await search(owner, [room], "paginação", batch.cursor);
      hits.push(...batch.items);
    }
    assert.equal(hits.length, 26);
    assert.equal(new Set(hits.map(hit => hit.path)).size, 26);
    data(await call("POST", pageRoute + "/archive", owner, { archived: true }));
    assert.deepEqual((await search()).items, []);
    data(await call("POST", pageRoute + "/archive", owner, { archived: false }));
    for (const inaccessible of [privateRoute, otherBase + "/rooms/" + room + "/records/" + record.path]) {
      const who = inaccessible === privateRoute ? peer : unrelated;
      assert.equal((await call("GET", inaccessible, who)).statusCode, 404);
      assert.equal((await call("POST", inaccessible + "/updates", who, { update: first })).statusCode, 404);
    }
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: false }));
    assert.equal((await call("POST", searchRoute, owner, { pages: [room], query: "pauta" })).statusCode, 403);
    assert.equal((await call("GET", route, owner)).statusCode, 403);
    assert.equal((await call("POST", route + "/updates", owner, { update: first }, key)).statusCode, 403);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    const independent = addCollection(parent);
    const channel = randomUUID();
    const definitions = (parent.getMap("collections").get(independent.collectionId) as Y.Map<Y.Map<unknown>>).get("fields")!;
    definitions.set(channel, new Y.Map<unknown>(Object.entries({ label: "Canal", rank: 1, spec: {kind:"select",options:["Blog"]} })));
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    const sourceRecord = pageRoute + "/records/" + independent.path;
    const legacyDoc = new Y.Doc();
    Y.applyUpdate(legacyDoc, Buffer.from(first, "base64"));
    const child = addCollection(legacyDoc);
    legacyDoc.getMap("pageStyle").set("cover", cover);
    data(await call("POST", sourceRecord + "/updates", owner, { update: encode(legacyDoc) }));
    data(await call("POST", sourceRecord + "/updates", owner, { update: second }));
    data(await call("POST", sourceRecord + "." + child.path + "/updates", peer, { update: first }));
    assert.equal((await call("POST", sourceRecord + "/materialize", unrelated, {})).statusCode, 404);
    const [promoted, concurrent] = await Promise.all([
      call("POST", sourceRecord + "/materialize", owner, {}),
      call("POST", sourceRecord + "/materialize", peer, {}),
    ]);
    const pageId = data(promoted).id;
    assert.notEqual(pageId, room);
    assert.equal(data(concurrent).id, pageId);
    const native = namespace + "/rooms/" + pageId;
    const propertyLayout = new Y.Doc();
    const layout = JSON.stringify({ order: ["period", "status"], hidden: ["period"] });
    propertyLayout.getMap("pageStyle").set("itemProperties", layout);
    data(await call("POST", native + "/updates", peer, { update: encode(propertyLayout) }), 201);
    const pageWithLayout = new Y.Doc();
    for (const update of data(await call("GET", native, owner)).updates)
      Y.applyUpdate(pageWithLayout, Buffer.from(update, "base64"));
    assert.equal(pageWithLayout.getMap("pageStyle").get("itemProperties"), layout);
    propertyLayout.getMap("pageStyle").set("itemProperties", '{"order":["status","status"],"hidden":[]}');
    assert.equal((await call("POST", native + "/updates", peer, { update: encode(propertyLayout) })).statusCode, 400);
    propertyLayout.destroy();
    pageWithLayout.destroy();
    assert.deepEqual(data(await call("GET", native + "/base-item-origin", peer)), {
      roomId: room, collectionId: independent.collectionId, path: independent.path,
    });
    assert.equal((await call("GET", native + "/base-item-origin", unrelated)).statusCode, 404);
    const fields = sourceRecord + "/fields";
    const sourceRow = (await call("GET", fields + "?pageId=" + pageId, peer)).json().data;
    assert.equal(sourceRow.rowId, independent.rowId);
    assert.equal(sourceRow.source.rows[0].status, "todo");
    assert.equal((await call("GET", fields + "?pageId=" + copiedRecord.id, peer)).statusCode, 404);
    assert.equal((await call("POST", fields, unrelated, { pageId, field: "status", expected: "todo", value: "done" })).statusCode, 404);
    assert.equal((await call("POST", fields, peer, { pageId, field: "name", expected: "Oficina", value: "Não alterar o título" })).statusCode, 400);
    assert.deepEqual(data(await call("POST", fields, peer, { pageId, field: "status", expected: "todo", value: "doing" })), { ok: true });
    assert.equal((await call("POST", fields, peer, { pageId, field: "status", expected: "todo", value: "done" })).statusCode, 409);
    assert.equal(data(await call("GET", fields + "?pageId=" + pageId, peer)).source.rows[0].status, "doing");
    const property = sourceRecord + "/property";
    const before = sourceRow.source.fields[0];
    const change = {before, spec:{kind:"select",options:["Blog","Podcast"]},apply:{index:1,expected:""}};
    assert.equal((await call("POST",property,unrelated,{pageId,edit:change})).statusCode,404);
    assert.equal((await call("POST",property,owner,{pageId:copiedRecord.id,edit:change})).statusCode,404);
    const edited = data(await call("POST",property,peer,{pageId,edit:change})).source;
    assert.equal(edited.rows[0].cells[channel],"1");
    assert.match(data(await call("POST",property,peer,{pageId,edit:change})).error,/mudou/);
    const edit = {before:edited.fields[0],spec:{kind:"number"}};
    assert.match(data(await call("POST",property,owner,{pageId,edit})).error,/incompatíveis/);
    const saved = data(await call("GET",fields+"?pageId="+pageId,owner)).source;
    assert.equal(saved.rows[0].cells[channel],"1");
    assert.deepEqual(saved.fields[0].spec.options,["Blog","Podcast"]);
    const relation = {kind:"relation",collectionId:"v1:"+personalId+":"+privateRecord.collectionId,multiple:true};
    const schema = data(await call("POST",property,owner,{pageId,edit:{create:{label:"Referência",spec:relation}}})).source;
    const linkedField=schema.fields.find((f:{label:string})=>f.label==="Referência");
    const linkEdit={before:linkedField,link:{name:"Vínculo de teste",expected:""}};
    assert.equal((await call("POST",property,peer,{pageId,edit:linkEdit})).statusCode,404);
    const linkedResult=data(await call("POST",property,owner,{pageId,edit:linkEdit})).source;
    const targetId=linkedResult.rows[0].cells[linkedField.id];
    const verification=new Y.Doc();
    for(const update of data(await call("GET",privatePage,owner)).updates)Y.applyUpdate(verification,Buffer.from(update,"base64"));
    const destinationRows=(verification.getMap("collections").get(privateRecord.collectionId) as Y.Map<Y.Map<Y.Map<unknown>>>).get("rows")!;
    assert.equal(destinationRows.size,2);
    assert.equal(destinationRows.get(targetId)?.get("name"),"Vínculo de teste");
    verification.destroy();
    const reverse=sourceRecord+"/reverse-link";
    const unlink={field:linkedField.id,roomId:personalId,path:privateRecord.collectionId+"."+targetId,expected:targetId,add:false};
    assert.equal((await call("POST",reverse,owner,unlink)).statusCode,409);
    data(await call("POST",property,owner,{pageId,edit:{before:linkedField,presentation:{reciprocal:"Pautas"}}}));
    assert.equal((await call("POST",reverse,peer,unlink)).statusCode,404);
    assert.equal((await call("POST",reverse,owner,{...unlink,expected:""})).statusCode,409);
    assert.deepEqual(data(await call("POST",reverse,owner,unlink)),{value:""});
    assert.deepEqual(data(await call("POST",reverse,owner,{...unlink,expected:"",add:true})),{value:targetId});
    assert.equal(data(await call("GET",fields+"?pageId="+pageId,owner)).source.rows[0].cells[linkedField.id],targetId);
    const statusChoice = sourceRecord + "/status-choice";
    const proposal = { pageId, label: "Aguardando aprovação", phase: "doing", expected: "doing" };
    assert.equal((await call("POST", statusChoice, unrelated, proposal)).statusCode, 404);
    assert.equal((await call("POST", statusChoice, owner, { ...proposal, pageId: copiedRecord.id })).statusCode, 404);
    const choice = data(await call("POST", statusChoice, peer, proposal));
    assert.equal(choice.label, "Aguardando aprovação");
    assert.equal(choice.phase, "doing");
    assert.equal((await call("POST", statusChoice, owner, { ...proposal, label: "Outra opção" })).statusCode, 409);
    assert.deepEqual(data(await call("POST", statusChoice, owner, { ...proposal, label: "aguardando aprovação" })), choice);
    const configured = data(await call("GET", fields + "?pageId=" + pageId, owner)).source;
    assert.deepEqual(configured.statusOptions, [choice]);
    assert.equal(configured.rows[0].status, "doing");
    assert.equal(configured.rows[0].stage, choice.id);
    const automation = namespace + "/automations";
    const automationRow = randomUUID();
    independent.rows.set(automationRow, new Y.Map<unknown>(Object.entries({ name: "Registro da regra", status: "todo", rank: 1 })));
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    data(await call("POST", pageRoute + "/records/" + independent.collectionId + "." + automationRow + "/status-choice", owner, {
      choice: choice.id, expected: "todo",
    }));
    const source = { scope: "database", pageId: room, databaseId: independent.collectionId, recordId: automationRow };
    const properties = data(await call("GET", automation + "/properties?" + new URLSearchParams(source), owner)).properties;
    assert.ok(properties.find((property: { id: string }) => property.id === "recordStage").options
      .some((option: { value: string; label: string }) => option.value === choice.id && option.label === choice.label));
    const preview = data(await call("POST", automation + "/preview", owner, {
      ...source, event: "record.updated", payloadFields: ["recordStatus", "recordStage"],
    }));
    assert.deepEqual(preview.payload.data, { recordStatus: "doing", recordStage: choice.id });
    assert.equal(data(await call("POST", statusChoice, owner, { pageId, choice: "doing", expected: choice.id })).id, "doing");
    assert.deepEqual(data(await call("GET", native + "/page-cover", peer)), { cover });
    assert.ok(data(await call("GET", native + "/versions", peer)).versions.length > 0);
    assert.ok(data(await call("GET", native + "/records/" + child.path, peer)).updates.length > 0);
    assert.equal((await call("GET", sourceRecord, owner)).statusCode, 404);
    assert.equal((await call("POST", sourceRecord + "/updates", owner, { update: first })).statusCode, 404);
    data(await call("POST", native + "/rename", owner, { title: "Pauta independente" }));
    data(await call("POST", native + "/context", owner, { parentId: null, circleId: null }));
    assert.equal(data(await call("POST", sourceRecord + "/materialize", peer, {})).id, pageId);
    const nativeParent = new Y.Doc();
    Y.applyUpdate(nativeParent, Buffer.from(data(await call("GET", pageRoute, owner)).updates[0], "base64"));
    const linkedRow = nativeParent.getMap("collections").get(independent.collectionId) as Y.Map<Y.Map<Y.Map<unknown>>>;
    assert.equal(linkedRow.get("rows")?.get(independent.rowId)?.get("pageId"), pageId);
    assert.equal(linkedRow.get("rows")?.get(independent.rowId)?.get("status"), "doing");
    nativeParent.destroy();
    legacyDoc.destroy();

    const revokedKey = { "idempotency-key": randomUUID() };
    data(await call("POST", route + "/updates", peer, { update: second }, revokedKey));
    data(await call("PATCH", root + "/members/" + membership, owner, { status: "SUSPENDED" }, { "if-match": '\"1\"' }));
    assert.equal((await call("POST", searchRoute, peer, { pages: [room], query: "pauta" })).statusCode, 404);
    assert.equal((await call("GET", route, peer)).statusCode, 404);
    assert.equal((await call("POST", route + "/updates", peer, { update: second }, revokedKey)).statusCode, 404);
    await rejectIdentityReplacement(parent, pageRoute, record);
    record.rows.delete(record.rowId);
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    await rejectIdentityReplacement(parent, pageRoute, record);
    const freshId = randomUUID();
    record.rows.set(freshId, new Y.Map<unknown>(Object.entries({ name: "Nova oficina", status: "todo", rank: 1 })));
    data(await call("POST", pageRoute + "/updates", owner, { update: encode(parent) }), 201);
    const freshRoute = pageRoute + "/records/" + record.collectionId + "." + freshId;
    assert.deepEqual(data(await call("GET", freshRoute, owner)).updates, []);
    data(await call("POST", freshRoute + "/updates", owner, { update: second }));
    assert.equal((await call("GET", route, owner)).statusCode, 404);
    assert.equal((await call("POST", route + "/updates", owner, { update: first }, key)).statusCode, 404);
    parent.destroy(); body.destroy(); privateDoc.destroy();
  });

  await t.test("collection duplication copies live record trees atomically with independent bodies and scoped access", async () => {
    const tenant = data(await call("POST", "/organizations", owner, { name: "Duplicação de acervo" }), 201);
    const root = "/organizations/" + tenant.organization.id;
    const namespace = root + "/collaboration";
    const peer = await actor("Editora de cópias");
    const membership = data(await call("POST", root + "/members", owner, { accountId: peer.id }), 201).membership.id;
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    const roomId = data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title: "Acervo independente",
    }), 201).id;
    const page = namespace + "/rooms/" + roomId;
    const command = page + "/duplicate-collection";
    const docs: Y.Doc[] = [];
    const fresh = () => { const doc = new Y.Doc(); docs.push(doc); return doc; };
    t.after(() => { for (const doc of docs) doc.destroy(); });
    const encode = (doc: Y.Doc) => Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
    const read = async (route: string) => {
      const doc = fresh();
      for (const update of data(await call("GET", route, owner)).updates)
        Y.applyUpdate(doc, Buffer.from(update, "base64"));
      return doc;
    };
    const write = async (route: string, doc: Y.Doc) =>
      data(await call("POST", route + "/updates", owner, { update: encode(doc) }), route.includes("/records/") ? 200 : 201);
    const paragraph = (doc: Y.Doc, text: string) => {
      const node = new Y.XmlElement("paragraph");
      node.push([new Y.XmlText(text)]);
      doc.getXmlFragment("default").push([node]);
    };
    const addCollection = (doc: Y.Doc, title: string) => {
      const id = randomUUID(), row = randomUUID();
      const rows = new Y.Map<Y.Map<unknown>>();
      rows.set(row, new Y.Map<unknown>(Object.entries({ name: title + " registro", status: "todo", rank: 0 })));
      const fields = new Y.Map<Y.Map<unknown>>();
      const node = new Y.XmlElement("knowledgeCollection");
      node.setAttribute("id", id);
      doc.getXmlFragment("default").push([node]);
      doc.getMap("collections").set(id, new Y.Map<unknown>(Object.entries({ title, rows, fields })));
      return { id, row, rows, fields, node, path: id + "." + row };
    };
    const recordRoute = (path: string) => page + "/records/" + path;
    const stored = async () => transaction(async (client) => {
      await client.query("SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
        [tenant.organization.id, tenant.membership.id]);
      return (await client.query("SELECT path,encode(snapshot,'hex') AS snapshot FROM collaboration_record_pages WHERE organization_id=$1 AND room_id=$2 ORDER BY path",
        [tenant.organization.id, roomId])).rows;
    });
    const source = fresh();
    const entry = addCollection(source, "Agenda");
    const external = addCollection(source, "Equipes");
    const selfField = randomUUID(), rollupField = randomUUID(), externalField = randomUUID();
    for (const [id, label, spec] of [
      [selfField, "Relacionados", { kind: "relation", collectionId: entry.id }],
      [rollupField, "Contagem", { kind: "rollup", collectionId: entry.id, relationId: selfField, operation: "count" }],
      [externalField, "Equipe", { kind: "relation", collectionId: external.id }],
    ] as const) {
      entry.fields.set(id, new Y.Map<unknown>(Object.entries({ label, rank: entry.fields.size, spec })));
    }
    entry.rows.get(entry.row)!.set(selfField, entry.row);
    entry.rows.get(entry.row)!.set(externalField, external.row);
    const trash = randomUUID(), empty = randomUUID();
    entry.rows.set(trash, new Y.Map<unknown>(Object.entries({ name: "Na lixeira", status: "todo", rank: 1 })));
    entry.rows.set(empty, new Y.Map<unknown>(Object.entries({ name: "Sem corpo", status: "todo", rank: 2 })));
    const viewId = randomUUID();
    source.getMap("collectionViews").set(viewId, new Y.Map<unknown>(Object.entries({
      name: "Plano", collectionId: entry.id, layout: "table", status: "", sort: "rank",
    })));
    await write(page, source);
    const originalRoute = recordRoute(entry.path);
    const body = fresh(); paragraph(body, "Pauta original");
    const nested = addCollection(body, "Etapas");
    const detached = addCollection(body, "Desanexada");
    await write(originalRoute, body);
    const nestedRoute = originalRoute + "." + nested.path;
    const leaf = fresh(); paragraph(leaf, "Detalhe original"); await write(nestedRoute, leaf);
    const discarded = fresh(); paragraph(discarded, "Não copiar corpo excluído");
    await write(originalRoute + "." + detached.path, discarded);
    await write(recordRoute(entry.id + "." + trash), discarded);
    entry.rows.get(trash)!.set("trashed", true);
    body.getXmlFragment("default").delete(body.getXmlFragment("default").length - 1, 1);
    await write(page, source); await write(originalRoute, body);
    const beforeStored = await stored();
    assert.equal(beforeStored.length, 4);
    const key = { "idempotency-key": randomUUID() };
    const result = data(await call("POST", command, peer, { collectionId: entry.id }, key));
    assert.match(result.id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
    assert.notEqual(result.id, entry.id);
    assert.equal(result.records, 2);
    const afterStored = await stored();
    assert.equal(afterStored.length, beforeStored.length + 2);
    for (const original of beforeStored)
      assert.deepEqual(afterStored.find((row) => row.path === original.path), original);
    assert.deepEqual(data(await call("POST", command, peer, { collectionId: entry.id }, key)), result);
    assert.deepEqual(await stored(), afterStored);
    const copiedPage = await read(page);
    assert.equal(copiedPage.getMap("collections").size, 3);
    const copied = copiedPage.getMap<Y.Map<unknown>>("collections").get(result.id)!;
    assert.equal(copied.get("title"), "Cópia de Agenda");
    const copiedRows = copied.get("rows") as Y.Map<Y.Map<unknown>>;
    assert.deepEqual([...copiedRows.keys()].sort(), [entry.row, empty].sort());
    assert.equal(copiedRows.get(entry.row)!.get(selfField), entry.row);
    assert.equal(copiedRows.get(entry.row)!.get(externalField), external.row);
    const copiedFields = copied.get("fields") as Y.Map<Y.Map<unknown>>;
    assert.deepEqual([...copiedFields.keys()].sort(), [selfField, rollupField, externalField].sort());
    assert.deepEqual(copiedFields.get(selfField)!.get("spec"), { kind: "relation", collectionId: result.id });
    assert.deepEqual(copiedFields.get(rollupField)!.get("spec"), {
      kind: "rollup", collectionId: result.id, relationId: selfField, operation: "count",
    });
    assert.deepEqual(copiedFields.get(externalField)!.get("spec"), { kind: "relation", collectionId: external.id });
    const blocks = copiedPage.getXmlFragment("default").toArray() as Y.XmlElement[];
    assert.deepEqual(blocks.map((node) => node.getAttribute("id")), [entry.id, result.id, external.id]);
    const copiedViews = [...copiedPage.getMap<Y.Map<unknown>>("collectionViews")]
      .filter(([, view]) => view.get("collectionId") === result.id);
    assert.equal(copiedViews.length, 1);
    assert.notEqual(copiedViews[0][0], viewId);
    assert.deepEqual(copiedViews[0][1].toJSON(), {
      name: "Plano", collectionId: result.id, layout: "table", status: "", sort: "rank",
    });
    const copyRoute = recordRoute(result.id + "." + entry.row);
    const copiedBody = await read(copyRoute);
    assert.match(copiedBody.getXmlFragment("default").toString(), /Pauta original/);
    const nestedNode = copiedBody.getXmlFragment("default").toArray()
      .find((node): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === "knowledgeCollection")!;
    const copiedNestedId = nestedNode.getAttribute("id")!;
    const copyNestedRoute = copyRoute + "." + copiedNestedId + "." + nested.row;
    const copiedLeaf = await read(copyNestedRoute);
    assert.match(copiedLeaf.getXmlFragment("default").toString(), /Detalhe original/);
    assert.deepEqual(data(await call("GET", recordRoute(result.id + "." + empty), owner)).updates, []);
    assert.equal((await call("GET", recordRoute(result.id + "." + trash), owner)).statusCode, 404);
    assert.equal((await call("GET", copyRoute + "." + detached.path, owner)).statusCode, 404);
    // Mutate both versions at both levels using the actual copied Yjs states.
    paragraph(body, "Só na origem"); await write(originalRoute, body);
    paragraph(leaf, "Só no detalhe da origem"); await write(nestedRoute, leaf);
    paragraph(copiedBody, "Só na cópia"); await write(copyRoute, copiedBody);
    paragraph(copiedLeaf, "Só no detalhe da cópia"); await write(copyNestedRoute, copiedLeaf);
    for (const [route, includes, excludes] of [
      [originalRoute, "Só na origem", "Só na cópia"],
      [copyRoute, "Só na cópia", "Só na origem"],
      [nestedRoute, "Só no detalhe da origem", "Só no detalhe da cópia"],
      [copyNestedRoute, "Só no detalhe da cópia", "Só no detalhe da origem"],
    ]) {
      const text = (await read(route)).getXmlFragment("default").toString();
      assert.ok(text.includes(includes), route);
      assert.ok(!text.includes(excludes), route);
    }
    const nestedKey = { "idempotency-key": randomUUID() };
    const nestedPayload = { collectionId: nested.id, parentPath: entry.path };
    const nestedResult = data(await call("POST", command, owner, nestedPayload, nestedKey));
    assert.notEqual(nestedResult.id, nested.id);
    assert.equal(nestedResult.records, 1);
    const nestedCopyRoute = originalRoute + "." + nestedResult.id + "." + nested.row;
    assert.match((await read(nestedCopyRoute)).getXmlFragment("default").toString(), /Detalhe original/);
    assert.deepEqual(data(await call("POST", command, owner, nestedPayload, nestedKey)), nestedResult);

    const privateId = data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title: "Acervo pessoal", personal: true,
    }), 201).id;
    const privatePage = namespace + "/rooms/" + privateId;
    const privateDoc = fresh(), privateEntry = addCollection(privateDoc, "Pessoal");
    await write(privatePage, privateDoc);
    const privateCommand = privatePage + "/duplicate-collection";
    const privateKey = { "idempotency-key": randomUUID() };
    const privateResult = data(await call("POST", privateCommand, owner, { collectionId: privateEntry.id }, privateKey));
    assert.equal(privateResult.records, 0);
    assert.equal((await call("POST", privateCommand, peer, { collectionId: privateEntry.id }, privateKey)).statusCode, 404);
    assert.equal((await call("POST", command, unrelated, { collectionId: entry.id })).statusCode, 404);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: false }));
    assert.equal((await call("POST", command, peer, { collectionId: entry.id }, key)).statusCode, 403);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    data(await call("PATCH", root + "/members/" + membership, owner, { status: "SUSPENDED" }, { "if-match": '\"1\"' }));
    assert.equal((await call("POST", command, peer, { collectionId: entry.id }, key)).statusCode, 404);

    // Capacity rejection must not persist a block, saved view, or copied body.
    const full = await read(page);
    while (full.getMap("collections").size < 12) addCollection(full, "Limite");
    await write(page, full);
    const pageBefore = data(await call("GET", page, owner));
    const recordsBefore = await stored();
    assert.equal((await call("POST", command, owner, { collectionId: entry.id })).statusCode, 422);
    assert.deepEqual(data(await call("GET", page, owner)), pageBefore);
    assert.deepEqual(await stored(), recordsBefore);
    // A replay cannot bypass the current live ancestry of a nested source.
    const removed = await read(page);
    const rows = removed.getMap<Y.Map<unknown>>("collections").get(entry.id)!.get("rows") as Y.Map<Y.Map<unknown>>;
    rows.get(entry.row)!.set("trashed", true);
    await write(page, removed);
    assert.equal((await call("POST", command, owner, nestedPayload, nestedKey)).statusCode, 404);
  });

  await t.test("record properties keep stable numbers and move attachment access with protected records", async () => {
    const { collectionStore, writeCollection, childMap } = await import("../../packages/content/collection-data.js");
    const tenant = data(await call("POST", "/organizations", owner, { name: "Propriedades de teste" }), 201);
    const org = "/organizations/" + tenant.organization.id;
    const namespace = org + "/collaboration";
    const platform = org + "/platform";
    data(await call("POST", org + "/members", owner, { accountId: member.id }), 201);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    const { id: roomId } = data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title: "Base fictícia",
    }), 201);
    const room = namespace + "/rooms/" + roomId;
    const collectionId = randomUUID(), first = randomUUID(), second = randomUUID(), third = randomUUID();
    const fileField = randomUUID();
    const doc = new Y.Doc();
    t.after(() => doc.destroy());
    const block = new Y.XmlElement("knowledgeCollection");
    block.setAttribute("id", collectionId);
    doc.getXmlFragment("default").push([block]);
    const entries = [first, second].map((id, rank) => ({
      id, rank, name: "Item " + rank, status: "todo" as const, cells: {},
    }));
    writeCollection(doc, collectionId, {
      title: "Base fictícia",
      fields: [{ id: fileField, rank: 0, label: "Arquivos", spec: { kind: "files" } }],
      rows: entries,
    });
    const write = async (actor: Actor) => data(await call("POST", room + "/updates", actor, {
      update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    }), 201);
    const props = room + "/record-properties/" + collectionId;
    const properties = async () =>
      new Map<string, { sequence: string; assetId: string; createdAt: string; createdBy: string; editedBy: string }>(
        data(await call("GET", props, member)).records.map((row: { recordId: string }) => [row.recordId, row]),
      );
    await write(owner);
    const initial = await properties();
    assert.equal(initial.get(first)?.sequence, "1");
    assert.equal(initial.get(second)?.sequence, "2");
    assert.ok(initial.get(first)?.createdAt);

    const items = childMap(collectionStore(doc).get(collectionId), "rows")!;
    items.get(first)!.set("name", "Alterado pela segunda pessoa");
    items.delete(second);
    items.set(third, new Y.Map<unknown>([["name", "Novo item"], ["status", "todo"], ["rank", 5]]));
    await write(member);
    const updated = await properties();
    assert.equal(updated.get(first)?.createdBy, initial.get(first)?.createdBy);
    assert.notEqual(updated.get(first)?.editedBy, initial.get(first)?.editedBy);
    assert.equal(updated.get(first)?.sequence, "1");
    assert.equal(updated.get(third)?.sequence, "3");
    assert.equal(updated.has(second), false);

    const attachment = platform + "/resources/collection-record/" + updated.get(first)!.assetId;
    const content = Buffer.from("Arquivo fictício de teste.").toString("base64");
    const fileResponse = await call("POST", attachment + "/uploads", owner, {
      name: "roteiro.txt", mime: "text/plain", base64: content,
    });
    const file = data(fileResponse, 201);
    const download = platform + "/files/" + file.id + "/download";
    assert.equal((await call("GET", download, member)).statusCode, 404);
    items.get(first)!.set(fileField, file.id);
    await write(owner);
    assert.equal(data(await call("GET", download, member)).base64, content);
    items.get(first)!.delete(fileField);
    await write(owner);
    assert.equal((await call("GET", download, member)).statusCode, 404);
    items.get(first)!.set(fileField, file.id);
    await write(owner);
    const { revision } = data(await call("GET", room, owner));
    const moved = data(await call("POST", room + "/protect-record", owner, {
      collectionId, rowId: first, confirmedAudience: "personal", expectedRevision: revision,
    }));
    assert.equal(data(await call("GET", download, owner)).base64, content);
    assert.ok([403, 404].includes((await call("GET", download, member)).statusCode));
    const privateProps = namespace + "/rooms/" + moved.id + "/record-properties/" + collectionId;
    assert.equal(data(await call("GET", privateProps, owner)).records[0].sequence, "1");
    assert.equal((await call("GET", privateProps, member)).statusCode, 404);
  });

  await t.test("database buttons execute only their saved active automation for a live record", async () => {
    const { writeCollection, childMap, collectionStore } = await import("../../packages/content/collection-data.js");
    const tenant = data(await call("POST", "/organizations", owner, { name: "Botões de teste" }), 201);
    const org = "/organizations/" + tenant.organization.id;
    const namespace = org + "/collaboration";
    data(await call("POST", org + "/members", owner, { accountId: member.id }), 201);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    const { id: roomId } = data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title: "Base dos botões",
    }), 201);
    const collectionId = randomUUID(), rowId = randomUUID(), fieldId = randomUUID();
    const room = namespace + "/rooms/" + roomId;
    const doc = new Y.Doc();
    t.after(() => doc.destroy());
    const block = new Y.XmlElement("knowledgeCollection");
    block.setAttribute("id", collectionId);
    doc.getXmlFragment("default").push([block]);
    const rows = [{ id: rowId, name: "Pauta", rank: 0, status: "todo" as const, cells: {} }];
    const write = () => call("POST", room + "/updates", owner, {
      update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    });
    writeCollection(doc, collectionId, { title: "Pautas", fields: [], rows });
    data(await write(), 201);
    const create = async (name: string) => {
      const response = await call("POST", namespace + "/automations", owner, {
        action: "create", name, rule: {
          scope: "database", event: "button.clicked", action: "history", roomId, targetId: collectionId,
        },
      });
      assert.ok(response.statusCode === 200 || response.statusCode === 201, response.body);
      return response.json().data.rule;
    };
    const rule = await create("Registrar revisão");
    const other = await create("Outra automação");
    childMap(collectionStore(doc).get(collectionId), "fields")!.set(fieldId, new Y.Map<unknown>([
      ["label", "Registrar"], ["rank", 0], ["spec", { kind: "button", action: "automation", automationId: rule.groupId }],
    ]));
    data(await write(), 201);
    const choices = room + "/collections/" + collectionId + "/button-automations";
    assert.equal(data(await call("GET", choices, member)).items.length, 2);
    const run = choices + "/run", key = randomUUID();
    const payload = { rowId, fieldId, automationId: rule.groupId };
    assert.equal((await call("POST", run, member, { ...payload, automationId: other.groupId })).statusCode, 404);
    assert.equal((await call("POST", run, member, { ...payload, rowId: randomUUID() })).statusCode, 404);
    for (const _ of [0, 1]) {
      const result = data(await call("POST", run, member, payload, { "idempotency-key": key }));
      assert.deepEqual(result.statuses, ["recorded"]);
    }
    const history = data(await call("GET", namespace + "/automations", owner)).runs;
    assert.equal(history.length, 1);
    assert.equal(history[0].event, "button.clicked");
    assert.equal(history[0].groupId, rule.groupId);
    const destinationId = randomUUID();
    const destinationRoom = data(
      await call("POST", namespace + "/rooms", owner, {
        kind: "page",
        title: "Arquivo de revisões",
      }),
      201,
    ).id;
    const archive = new Y.Doc();
    const destBlock = new Y.XmlElement("knowledgeCollection");
    destBlock.setAttribute("id", destinationId);
    archive.getXmlFragment("default").push([destBlock]);
    writeCollection(archive, destinationId, {
      title: "Revisões",
      fields: [],
      rows: [],
    });
    data(
      await call(
        "POST",
        namespace + "/rooms/" + destinationRoom + "/updates",
        owner,
        {
          update: Buffer.from(Y.encodeStateAsUpdate(archive)).toString(
            "base64",
          ),
        },
      ),
      201,
    );
    t.after(() => archive.destroy());
    const sequenceId = randomUUID(),
      failedId = randomUUID();
    const expected = {
      kind: "button",
      action: "sequence",
      caption: "Revisar",
      icon: "check",
      steps: [
        {
          action: "variable",
          name: "$titulo",
          expression: '[name] + " · revisão"',
        },
        { action: "set", fieldId: "status", expression: '"Concluído"' },
        { action: "create", collectionId, expression: "[$titulo]" },
        {
          action: "create",
          collectionId: "v1:" + destinationRoom + ":" + destinationId,
          expression: "[$titulo]",
        },
        { action: "notify", memberId: tenant.membership.id },
        { action: "automation", automationId: rule.groupId },
        { action: "open" },
      ],
    };
    const invalid = {
      ...expected,
      steps: [
        ...expected.steps.slice(0, -1),
        { action: "set", fieldId: "period", expression: '"inválido"' },
      ],
    };
    const buttons = childMap(collectionStore(doc).get(collectionId), "fields")!;
    for (const [key, spec] of [
      [sequenceId, expected],
      [failedId, invalid],
    ] as const)
      buttons.set(
        key,
        new Y.Map<unknown>(Object.entries({ label: "Revisar", rank: 1, spec })),
      );
    data(await write(), 201);
    const route = choices + "/sequence",
      seqKey = randomUUID(),
      sequence = { rowId, fieldId: sequenceId, expected };
    assert.equal(
      (
        await call("POST", route, member, {
          ...sequence,
          expected: { ...expected, steps: [{ action: "open" }] },
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await call("POST", route, member, {
          ...sequence,
          fieldId: failedId,
          expected: invalid,
        })
      ).statusCode,
      422,
    );
    assert.equal(
      data(await call("GET", namespace + "/automations", owner)).runs.length,
      1,
    );
    for (const _ of [0, 1])
      assert.deepEqual(
        data(
          await call("POST", route, member, sequence, {
            "idempotency-key": seqKey,
          }),
        ).statuses,
        ["recorded"],
      );
    const restored = new Y.Doc();
    try {
      for (const update of data(await call("GET", room, member)).updates)
        Y.applyUpdate(restored, Buffer.from(update, "base64"));
      const items = childMap(
        collectionStore(restored).get(collectionId),
        "rows",
      )!;
      assert.equal(items.size, 2);
      assert.equal(items.get(rowId)?.get("status"), "done");
      assert.ok(
        [...items.values()].some(
          (item) => item.get("name") === "Pauta · revisão",
        ),
      );
      for (const update of data(
        await call("GET", namespace + "/rooms/" + destinationRoom, member),
      ).updates)
        Y.applyUpdate(archive, Buffer.from(update, "base64"));
      const archived = childMap(
        collectionStore(archive).get(destinationId),
        "rows",
      )!;
      assert.equal(archived.size, 1);
      assert.equal([...archived.values()][0].get("name"), "Pauta · revisão");
    } finally {
      restored.destroy();
    }
    assert.equal(
      data(await call("GET", namespace + "/automations", owner)).runs.length,
      2,
    );
    data(await call("POST", namespace + "/automations", owner, { action: "pause", ruleId: rule.id }));
    assert.equal((await call("POST", run, member, payload, { "idempotency-key": key })).statusCode, 404);
    assert.equal((await call("POST",route,member,sequence,{"idempotency-key":seqKey})).statusCode,404);
  });

  await t.test("relation directory projects only visible live collections and rechecks access before revision reuse", async () => {
    const { writeCollection, childMap, collectionStore } = await import("../../packages/content/collection-data.js");
    const tenant = data(await call("POST", "/organizations", owner, { name: "Diretório de relações" }), 201);
    const root = "/organizations/" + tenant.organization.id;
    const namespace = root + "/collaboration";
    data(await call("POST", root + "/members", owner, { accountId: member.id }), 201);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: true }));
    const createPage = async (title: string, personal = false) => data(await call("POST", namespace + "/rooms", owner, {
      kind: "page", title, personal,
    }), 201).id as string;
    const shared = await createPage("Compartilhada");
    const personal = await createPage("Pessoal", true);
    const archived = await createPage("Arquivada");
    const collectionId = randomUUID(), detachedId = randomUUID(), rowId = randomUUID(), trashedId = randomUUID();
    const numberId = randomUUID(), relationId = randomUUID(), textId = randomUUID();
    const doc = new Y.Doc();
    t.after(() => doc.destroy());
    const block = new Y.XmlElement("knowledgeCollection");
    block.setAttribute("id", collectionId);
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.push([new Y.XmlText("Corpo privado fora da projeção")]);
    doc.getXmlFragment("default").push([paragraph, block]);
    const source = {
      title: "Entregas",
      fields: [
        { id: numberId, label: "Custo", rank: 0, spec: { kind: "number" as const } },
        { id: relationId, label: "Relacionado", rank: 1, spec: { kind: "relation" as const } },
        { id: textId, label: "Anotação", rank: 2 },
      ],
      rows: [
        { id: rowId, name: "Entrega visível", status: "done" as const, rank: 3,
          cells: { [numberId]: "12", [relationId]: rowId, [textId]: "Texto que não deve ser transmitido" } },
        { id: trashedId, name: "Registro descartado", status: "todo" as const, rank: 4, cells: {} },
      ],
    };
    writeCollection(doc, collectionId, source);
    writeCollection(doc, detachedId, { title: "Coleção desanexada", fields: [], rows: [] });
    childMap(collectionStore(doc).get(collectionId), "rows")!.get(trashedId)!.set("trashed", true);
    const write = async (pageId: string) => data(await call("POST", namespace + "/rooms/" + pageId + "/updates", owner, {
      update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    }), 201);
    for (const pageId of [shared, personal, archived]) await write(pageId);
    data(await call("POST", namespace + "/rooms/" + archived + "/archive", owner, { archived: true }));
    const pageIds = [shared, personal, archived, randomUUID()].join(",");
    const route = namespace + "/relation-directory?pageIds=" + pageIds;
    const response = await call("GET", route, member);
    assert.equal(response.headers["cache-control"], "no-store");
    const result = data(response);
    assert.match(result.revision, /^[a-f0-9]{64}$/);
    assert.deepEqual(result.deferred, []);
    assert.deepEqual(result.pages, [{ id: shared, collections: [{ id: collectionId, data: {
      title: source.title, fields: source.fields.slice(0, 2), rows: [{
        id: rowId, name: source.rows[0].name, status: "done", rank: 3,
        cells: { [numberId]: "12", [relationId]: rowId },
      }],
    } }] }]);
    const lookupFields = data(await call("GET", route + "&lookup=fields", member));
    const readLookup = (result: typeof lookupFields) => result.pages[0].collections[0].data;
    assert.deepEqual(readLookup(lookupFields).fields, source.fields);
    assert.equal(readLookup(lookupFields).rows[0].cells[textId], undefined);
    const lookup = data(await call("GET", route + "&lookup=" + textId, member));
    assert.notEqual(lookup.revision, lookupFields.revision);
    assert.deepEqual(lookup.pages.map((page: { id: string }) => page.id), [shared]);
    assert.equal(readLookup(lookup).rows[0].cells[textId], "Texto que não deve ser transmitido");
    assert.equal((await call("GET", route + "&lookup=invalid", member)).statusCode, 400);
    const personalResult = data(await call("GET", route, owner));
    assert.deepEqual(personalResult.pages.map((page: { id: string }) => page.id).sort(), [shared, personal].sort());
    assert.notEqual(personalResult.revision, result.revision);
    assert.deepEqual(data(await call("GET", route + "&revision=" + result.revision, member)), { revision: result.revision });
    childMap(collectionStore(doc).get(collectionId), "rows")!.get(rowId)!.set(numberId, "18");
    await write(shared);
    const changed = data(await call("GET", route + "&revision=" + result.revision, member));
    assert.notEqual(changed.revision, result.revision);
    assert.equal(changed.pages[0].collections[0].data.rows[0].cells[numberId], "18");
    data(await call("POST", namespace + "/rooms/" + shared + "/archive", owner, { archived: true }));
    const removed = data(await call("GET", route + "&revision=" + changed.revision, member));
    assert.notEqual(removed.revision, changed.revision);
    assert.deepEqual(removed.pages, []);
    const removedLookup = data(await call("GET", route + "&lookup=" + textId + "&revision=" + lookup.revision, member));
    assert.deepEqual(removedLookup.pages, []);
    assert.equal((await call("GET", route, unrelated)).statusCode, 404);
    for (const query of ["", "invalid", shared + "," + shared, Array(25).fill(shared).join(",")])
      assert.equal((await call("GET", namespace + "/relation-directory?pageIds=" + query, owner)).statusCode, 400);
    assert.equal((await call("GET", route + "&revision=invalid", owner)).statusCode, 400);
    data(await call("POST", namespace + "/settings", owner, { plugin: "pages", active: false }));
    assert.equal((await call("GET", route, owner)).statusCode, 403);
  });

});
