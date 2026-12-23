import { syncSiteTree } from "../../server/modules/collaboration/site-tree.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import * as Y from "yjs";
import { writeCollection } from "../../packages/content/collection-data.js";
import pg from "pg";
import {
  baseSnapshot,
  defaultSiteSettings,
} from "../../packages/content/base-site.js";
import {
  registerBaseSites,
  registerPublicBaseSites,
  reviewedSnapshot,
} from "../../server/modules/collaboration/base-sites.js";
import type { ModuleRuntime } from "../../server/src/runtime.js";
import { Failure } from "../../server/src/core.js";

test("uma página contendo apenas uma base pode ser revista sem expor IDs privados", () => {
  const doc = new Y.Doc();
  try {
    const id = randomUUID(),
      rowId = randomUUID();
    writeCollection(doc, id, {
      title: "Edição de dezembro",
      fields: [],
      rows: [
        {
          id: rowId,
          name: "Fechar newsletter",
          status: "doing",
          rank: 0,
          cells: {},
        },
      ],
    });
    const base = new Y.XmlElement("knowledgeCollection");
    base.setAttribute("id", id);
    doc.getXmlFragment("default").push([base]);
    const view = baseSnapshot(doc, "Oficina");
    const verified = reviewedSnapshot(
      Buffer.from(Y.encodeStateAsUpdate(doc)),
      "Oficina",
      view,
    );
    assert.equal(verified.blocks[0]?.kind, "table");
    const json = JSON.stringify(verified);
    assert.match(json, /Fechar newsletter/);
    assert.equal(json.includes(rowId) || json.includes(id), false);
  } finally {
    doc.destroy();
  }
});

function fixture() {
  const doc = new Y.Doc();
  const block = new Y.XmlElement("paragraph");
  doc.getXmlFragment("default").push([block]);
  block.push([new Y.XmlText("Uma pauta <script>")]);
  doc.getMap("private").set("private", "Segredo");
  const snapshot = baseSnapshot(doc, "Edição");
  const bytes = Buffer.from(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return { snapshot, bytes };
}

test("publicação exige a projeção exata do documento que foi revisado", () => {
  const { snapshot, bytes } = fixture();
  assert.deepEqual(reviewedSnapshot(bytes, "Edição", snapshot), snapshot);
  assert.throws(
    () => reviewedSnapshot(bytes, "Alteração", snapshot),
    /PREVIEW_REVISION_CONFLICT/,
  );
  assert.throws(
    () =>
      reviewedSnapshot(bytes, "Edição", {
        ...snapshot,
        extra: "não autorizado",
      }),
    /PREVIEW_REVISION_CONFLICT/,
  );
});

test("publicação, incorporação e cópia de modelo têm autorizações separadas", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const token = "a".repeat(43);
  const settings = { ...defaultSiteSettings };
  const { snapshot } = fixture();
  app.setErrorHandler((e, _r, reply) =>
    reply.code(e instanceof Failure ? e.status : 500).send({}),
  );
  registerPublicBaseSites(app, async (key) =>
    key === token ? { snapshot, settings } : null,
  );
  const path = "/public/bases/" + token;
  const data = "/api/v1" + path;
  const response = await app.inject(path);
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /Uma pauta &lt;script&gt;/);
  assert.doesNotMatch(response.body, /Segredo|Duplicar como modelo/);
  assert.match(
    String(response.headers["content-security-policy"]),
    /frame-ancestors 'none'/,
  );
  assert.equal(response.headers["x-robots-tag"], "noindex, nofollow");
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal((await app.inject(path + "/embed")).statusCode, 404);
  assert.equal((await app.inject(data)).statusCode, 404);
  assert.equal((await app.inject(path + "x")).statusCode, 404);
  settings.embed = settings.template = settings.index = true;
  const enabled = await app.inject(path);
  assert.match(enabled.body, /Duplicar como modelo/);
  assert.match(
    String(enabled.headers["content-security-policy"]),
    /frame-ancestors 'none'/,
  );
  assert.equal(enabled.headers["x-robots-tag"], undefined);
  const embed = await app.inject(path + "/embed");
  assert.equal(embed.statusCode, 200);
  assert.match(
    String(embed.headers["content-security-policy"]),
    /frame-ancestors \*/,
  );
  assert.equal(embed.headers["x-robots-tag"], "noindex, nofollow");
  assert.deepEqual((await app.inject(data)).json(), {
    data: { snapshot, settings },
  });
});

const disposable = process.env.ORGMAP_BASE_SITES_TEST_DATABASE_URL;
test(
  "PostgreSQL isolado · RLS, rotação, revogação e arquivamento",
  { skip: !disposable },
  async (t) => {
    const url = new URL(disposable!);
    assert.equal(url.hostname, "127.0.0.1");
    const c = new pg.Client({ connectionString: disposable });
    await c.connect();
    t.after(async () => {
      await c.query("ROLLBACK");
      await c.end();
    });
    await c.query("BEGIN");
    const org = randomUUID(),
      room = randomUUID(),
      owner = randomUUID(),
      member = randomUUID();
    await c.query(
      "INSERT INTO organizations(id,name,locale,time_zone) VALUES($1,'Site de teste','pt-BR','UTC')",
      [org],
    );
    for (const id of [owner, member]) {
      const account = randomUUID();
      await c.query(
        "INSERT INTO accounts(id,email,display_name,password_hash) VALUES($1,$2,'Teste','fixture')",
        [account, account + "@example.invalid"],
      );
      await c.query(
        "INSERT INTO members(organization_id,id,account_id,org_role) VALUES($1,$2,$3,$4)",
        [org, id, account, id === owner ? "OWNER" : "MEMBER"],
      );
    }
    const { snapshot, bytes } = fixture();
    await c.query(
      "INSERT INTO collaboration_settings(organization_id,enabled) VALUES($1,ARRAY['pages'])",
      [org],
    );
    await c.query(
      "INSERT INTO collaboration_rooms(organization_id,id,kind,title,snapshot) VALUES($1,$2,'page','Edição',$3)",
      [org, room, bytes],
    );
    await c.query("SET LOCAL ROLE orgmap_app");
    const login = async (id: string, organization = org) =>
      c.query(
        "SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
        [organization, id],
      );
    await login(owner);
    let role = "OWNER";
    const core = {
      tenant: async (
        _r: unknown,
        _guard: unknown,
        fn: (arg: unknown) => Promise<unknown>,
      ) => fn({ org: { id: org }, member: { org_role: role }, c }),
      changed: async () => {},
    } as unknown as ModuleRuntime;
    const app = Fastify();
    t.after(() => app.close());
    app.setErrorHandler((e, _r, reply) =>
      reply
        .code(e instanceof Failure ? e.status : 500)
        .send({ error: String(e) }),
    );
    registerBaseSites(
      app,
      core,
      "/collaboration",
      (mode) => ({ mode }),
      async () => ({ kind: "page", personal: false }),
    );
    const urlPath = "/collaboration/rooms/" + room + "/site";
    const publish = async (version: number, rotate = false) => {
      const response = await app.inject({
        method: "POST",
        url: urlPath,
        payload: {
          treeRevision: (await app.inject(urlPath)).json().tree.revision,
          snapshot,
          settings: defaultSiteSettings,
          version,
          rotate,
        },
      });
      assert.equal(response.statusCode, 200, response.body);
      return response.json().site;
    };
    const read = async (token: string) =>
      (
        await c.query("SELECT collaboration_read_base_site($1) AS site", [
          token,
        ])
      ).rows[0].site;
    const first = await publish(0);
    assert.equal(first.version, 1);
    assert.deepEqual((await read(first.token)).snapshot, snapshot);
    assert.equal(
      (await app.inject("/collaboration/sites")).json().items.length,
      1,
    );
    const stale = await app.inject({
      method: "POST",
      url: urlPath,
      payload: {
        snapshot,
        settings: defaultSiteSettings,
        version: 0,
        rotate: true,
      },
    });
    assert.equal(stale.statusCode, 409);
    assert.equal((await app.inject(urlPath)).json().policy.canManage, true);
    await login(member);
    role = "MEMBER";
    const state = async (url = urlPath) => (await app.inject(url)).json();
    assert.equal((await state()).allowed, true);
    assert.equal((await state()).policy.canManage, false);
    const setPolicy = async (
      url: string,
      version: number,
      blocked: boolean,
      descendants: boolean,
    ) =>
      app.inject({
        method: "POST",
        url: url + "/policy",
        payload: { version, blocked, descendants },
      });
    assert.equal((await setPolicy(urlPath, 0, true, true)).statusCode, 403);
    await c.query("SAVEPOINT member_policy");
    await assert.rejects(
      c.query("UPDATE collaboration_rooms SET site_blocked=true WHERE id=$1", [
        room,
      ]),
      /SITE_POLICY_DENIED/,
    );
    await c.query("ROLLBACK TO member_policy");
    assert.equal(
      (await c.query("SELECT * FROM collaboration_base_sites")).rowCount,
      1,
    );
    role = "OWNER";
    await login(owner, randomUUID());
    assert.equal(
      (await c.query("SELECT * FROM collaboration_base_sites")).rowCount,
      0,
    );
    await login(owner);
    await login(member);
    role = "MEMBER";
    const second = await publish(1);
    assert.equal(second.token, first.token);
    const third = await publish(2, true);
    assert.notEqual(third.token, first.token);
    assert.equal(await read(first.token), null);
    const revoke = await app.inject({
      method: "POST",
      url: urlPath + "/revoke",
      payload: { version: 3 },
    });
    assert.equal(revoke.statusCode, 200, revoke.body);
    assert.equal(await read(third.token), null);
    await login(owner);
    role = "OWNER";
    const child = randomUUID(),
      grandchild = randomUUID();
    for (const [id, parent] of [
      [child, room],
      [grandchild, child],
    ])
      await c.query(
        "INSERT INTO collaboration_rooms(organization_id,id,kind,title,parent_id,snapshot) VALUES($1,$2,'page','Edição',$3,$4)",
        [org, id, parent, bytes],
      );
    const nested = urlPath.replace(room, grandchild);
    const publishNested = async () =>
      app.inject({
        method: "POST",
        url: nested,
        payload: {
          treeRevision: (await state(nested)).tree?.revision,
          version: 0,
          settings: defaultSiteSettings,
          rotate: false,
          snapshot,
        },
      });
    await login(member);
    role = "MEMBER";
    const childSite = await publishNested();
    assert.equal(childSite.statusCode, 200, childSite.body);
    const token = childSite.json().site.token;
    await login(owner);
    role = "OWNER";
    const restrict = await setPolicy(urlPath, 0, true, false);
    assert.equal(restrict.statusCode, 200, restrict.body);
    assert.equal((await state()).allowed, false);
    assert.ok(await read(token));
    assert.equal((await setPolicy(urlPath, 0, false, true)).statusCode, 409);
    assert.equal((await setPolicy(urlPath, 1, false, true)).statusCode, 200);
    assert.equal((await state()).allowed, true);
    assert.equal(await read(token), null);
    await login(member);
    role = "MEMBER";
    assert.equal((await state(nested)).policy.inherited, true);
    assert.equal((await publishNested()).statusCode, 403);
    await login(owner);
    role = "OWNER";
    assert.equal((await setPolicy(urlPath, 2, false, false)).statusCode, 200);
    assert.equal(await read(token), null);
    assert.equal((await state(nested)).allowed, true);
    await c.query("UPDATE collaboration_rooms SET parent_id=NULL WHERE id=$1", [
      child,
    ]);
    assert.equal((await setPolicy(urlPath, 3, false, true)).statusCode, 200);
    const nestedUpdate = await app.inject({
      method: "POST",
      url: nested,
      payload: {
        treeRevision: (await state(nested)).tree.revision,
        version: 2,
        settings: defaultSiteSettings,
        rotate: false,
        snapshot,
      },
    });
    assert.equal(nestedUpdate.statusCode, 200, nestedUpdate.body);
    const moved = nestedUpdate.json().site.token;
    assert.ok(await read(moved));
    await c.query("UPDATE collaboration_rooms SET parent_id=$1 WHERE id=$2", [
      room,
      child,
    ]);
    assert.equal(await read(moved), null);
    const fourth = await publish(4);
    assert.ok(await read(fourth.token));
    const sync = () =>
      syncSiteTree({ c, org: { id: org } } as unknown as Parameters<
        typeof syncSiteTree
      >[0]);
    const treeRead = async (token: string) =>
      (
        await c.query("SELECT collaboration_read_site_tree($1) AS result", [
          token,
        ])
      ).rows[0].result;
    assert.deepEqual(
      (await state()).tree.items.map((p: { status: string }) => p.status),
      ["private", "private"],
    );
    assert.equal((await setPolicy(urlPath, 4, false, false)).statusCode, 200);
    await sync();
    assert.equal(await read(moved), null);
    const publicWeb = Fastify();
    t.after(() => publicWeb.close());
    registerPublicBaseSites(publicWeb, treeRead);
    const html = async (token: string) =>
      (await publicWeb.inject("/public/bases/" + token)).body;
    const original = (await state()).tree;
    const insert = async (parent: string, name: string) => {
      const id = randomUUID();
      await c.query(
        "INSERT INTO collaboration_rooms(organization_id,id,kind,title,parent_id,snapshot) VALUES($1,$2,'page',$3,$4,$5)",
        [org, id, name, parent, bytes],
      );
      await sync();
      return urlPath.replace(room, id);
    };
    const future = await insert(room, "Futura");
    const futureSite = (await state(future)).site;
    assert.ok(futureSite.inherited);
    assert.equal(
      (await treeRead(futureSite.token)).navigation[0].token,
      fourth.token,
    );
    assert.match(
      await html(fourth.token),
      new RegExp('href="/public/bases/' + futureSite.token + '"'),
    );
    assert.match(await html(futureSite.token), /Página superior/);
    const futureId = future.split("/").at(-2)!;
    await c.query("UPDATE collaboration_rooms SET title=$1 WHERE id=$2", [
      "Revisão <script>",
      futureId,
    ]);
    await sync();
    assert.match(await html(fourth.token), /Revisão &lt;script&gt;/);
    assert.doesNotMatch(await html(fourth.token), /Revisão <script>/);
    assert.equal((await setPolicy(future, 0, false, true)).statusCode, 200);
    await sync();
    const secret = await insert(futureId, "Reservada");
    assert.equal((await state(secret)).allowed, false);
    assert.doesNotMatch(await html(futureSite.token), /Reservada/);
    const outdated = await app.inject({
      method: "POST",
      url: urlPath,
      payload: {
        version: 5,
        snapshot,
        settings: defaultSiteSettings,
        rotate: false,
        treeRevision: original.revision,
      },
    });
    assert.equal(outdated.statusCode, 409);
    const fifth = await publish(5);
    const childURL = urlPath.replace(room, child);
    const childToken = (await state(childURL)).site.token;
    assert.equal((await treeRead(fifth.token)).navigation.length, 2);
    const inherited = (await state(nested)).site;
    assert.ok(inherited.inherited);
    assert.equal(
      (await treeRead(inherited.token)).navigation[0].token,
      childToken,
    );
    const independent = await app.inject({
      method: "POST",
      url: nested,
      payload: {
        version: inherited.version,
        snapshot,
        settings: defaultSiteSettings,
        rotate: false,
        treeRevision: (await state(nested)).tree.revision,
      },
    });
    assert.equal(independent.statusCode, 200, independent.body);
    const nestedChild = await insert(grandchild, "Independente");
    const kept = (await state(nestedChild)).site.token;
    assert.ok(await read(kept));
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: urlPath + "/revoke",
          payload: { version: 6 },
        })
      ).statusCode,
      200,
    );
    for (const gone of [fifth.token, futureSite.token, childToken])
      assert.equal(await treeRead(gone), null);
    assert.ok(await read(inherited.token));
    assert.ok(await read(kept));
    const restored = await publish(7);
    const freshChild = (await state(childURL)).site.token;
    await c.query("UPDATE collaboration_rooms SET parent_id=NULL WHERE id=$1", [
      child,
    ]);
    await sync();
    assert.equal(await read(freshChild), null);
    assert.ok(await read(kept));
    assert.ok(await read(inherited.token));
    assert.doesNotMatch(await html(restored.token), new RegExp(freshChild));
    for (const archived of [true, false]) {
      await c.query(
        "UPDATE collaboration_rooms SET archived=$1 WHERE organization_id=$2 AND id=$3",
        [archived, org, room],
      );
      assert.equal(await read(restored.token), null);
    }
  },
);
