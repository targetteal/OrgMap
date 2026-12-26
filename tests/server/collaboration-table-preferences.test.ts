import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";

test("table preferences stay personal, versioned and bounded on authorized pages", async (t) => {
  const adminUrl = new URL(
    process.env.MIGRATION_DATABASE_URL ??
      "postgres://orgmap_migrator:orgmap_local_only@127.0.0.1:55432/orgmap",
  );
  const runtimeUrl = new URL(
    process.env.DATABASE_URL ??
      "postgres://orgmap_app:orgmap_app_local_only@127.0.0.1:55432/orgmap",
  );
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(adminUrl.hostname));
  assert.equal(adminUrl.host, runtimeUrl.host);
  const admin = new pg.Pool({ connectionString: adminUrl.href });
  const database =
    "orgmap_table_preferences_" + randomUUID().replaceAll("-", "");
  let created = false;
  let owner: pg.Pool | undefined, app: pg.Pool | undefined;
  t.after(async () => {
    await app?.end();
    await owner?.end();
    if (created) await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
  });
  assert.match(
    (await admin.query("SHOW server_version")).rows[0].server_version,
    /^18\./,
  );
  await admin.query(`CREATE DATABASE "${database}"`);
  created = true;
  adminUrl.pathname = runtimeUrl.pathname = "/" + database;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MIGRATION_DATABASE_URL: adminUrl.href,
  };
  delete env.MIGRATION_SCOPE;
  delete env.MIGRATION_MAX_PREFIX;
  const migration = spawnSync(
    process.execPath,
    ["--import", "tsx", "server/src/migrate.ts"],
    { env, encoding: "utf8" },
  );
  assert.equal(migration.status, 0, migration.stderr);
  owner = new pg.Pool({ connectionString: adminUrl.href });
  app = new pg.Pool({ connectionString: runtimeUrl.href });
  const org = randomUUID(),
    otherOrg = randomUUID(),
    member = randomUUID(),
    otherMember = randomUUID(),
    room = randomUUID(),
    page = randomUUID(),
    privatePage = randomUUID();
  for (const id of [org, otherOrg])
    await owner.query(
      "INSERT INTO organizations(id,name,locale,time_zone) VALUES($1,'Preferences fixture','pt-BR','America/Sao_Paulo')",
      [id],
    );
  for (const id of [member, otherMember]) {
    const account = randomUUID();
    await owner.query(
      "INSERT INTO accounts(id,email,display_name,password_hash) VALUES($1,$2,'Preferences fixture','not-a-login')",
      [account, account + "@test.example"],
    );
    await owner.query(
      "INSERT INTO members(organization_id,id,account_id,org_role) VALUES($1,$2,$3,'OWNER')",
      [org, id, account],
    );
  }
  await owner.query(
    "INSERT INTO collaboration_settings VALUES($1,ARRAY['chat','pages'])",
    [org],
  );
  await owner.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,false)",
    [member],
  );
  await owner.query(
    "INSERT INTO collaboration_rooms(organization_id,id,kind,title) VALUES($1,$2,'channel','Public source'),($1,$3,'page','Public page')",
    [org, room, page],
  );
  await owner.query(
    "INSERT INTO collaboration_rooms(organization_id,id,kind,title,personal_owner_id) VALUES($1,$2,'page','Private page',$3)",
    [org, privatePage, member],
  );
  async function as(
    m: string,
    o: string,
    fn: (client: pg.PoolClient) => Promise<unknown>,
  ) {
    const c = await app!.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)",
        [o, m],
      );
      const value = await fn(c);
      await c.query("COMMIT");
      return value;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }

  const collection = randomUUID(),
    view = randomUUID();
  async function insert(
    actor = member,
    overrides: Record<string, unknown> = {},
  ) {
    const value = {
      organization_id: org,
      room_id: page,
      member_id: actor,
      collection_id: collection,
      view_key: "default",
      settings: { hidden: ["status"], order: ["name", "status"] },
      version: 1,
      ...overrides,
    };
    const columns = Object.keys(value);
    return as(actor, org, (c) =>
      c.query(
        `INSERT INTO collaboration_table_preferences(${columns.join(",")}) VALUES(${columns.map((_, i) => "$" + (i + 1)).join(",")})`,
        Object.entries(value).map(([key, v]) =>
          key === "settings" ? JSON.stringify(v) : v,
        ),
      ),
    );
  }
  await insert();
  await insert(otherMember);
  await insert(member, { view_key: view, settings: { widths: { name: 220 } } });
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_table_preferences"),
      )) as pg.QueryResult
    ).rowCount,
    2,
  );
  assert.equal(
    (
      (await as(otherMember, org, (c) =>
        c.query("SELECT * FROM collaboration_table_preferences"),
      )) as pg.QueryResult
    ).rowCount,
    1,
  );
  assert.equal(
    (
      (await as(member, otherOrg, (c) =>
        c.query("SELECT * FROM collaboration_table_preferences"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  for (const invalid of [
    { member_id: otherMember, view_key: randomUUID() },
    { room_id: room },
    { view_key: "bad-key" },
    { settings: [] },
    { settings: null },
    { settings: "string" },
    { settings: { big: "ç".repeat(9000) } },
    { version: 0 },
    { version: -1 },
    { organization_id: otherOrg },
  ])
    await assert.rejects(insert(member, invalid));
  for (const field of [
    "organization_id",
    "room_id",
    "member_id",
    "collection_id",
    "view_key",
  ])
    await assert.rejects(
      as(member, org, (c) =>
        c.query(`UPDATE collaboration_table_preferences SET ${field}=${field}`),
      ),
    );
  // Use a predicate on the prior version: a stale second writer changes zero rows.
  const updateOne = () =>
    as(member, org, (c) =>
      c.query(
        "UPDATE collaboration_table_preferences SET settings=$1,version=2 WHERE view_key='default' AND version=1",
        [{ widths: { name: 320 } }],
      ),
    );
  assert.equal(((await updateOne()) as pg.QueryResult).rowCount, 1);
  assert.equal(((await updateOne()) as pg.QueryResult).rowCount, 0);
  await assert.rejects(
    as(member, org, (c) =>
      c.query("UPDATE collaboration_table_preferences SET settings=$1", [
        JSON.stringify([]),
      ]),
    ),
  );
  await assert.rejects(
    as(member, org, (c) =>
      c.query("UPDATE collaboration_table_preferences SET version=0"),
    ),
  );
  await insert(member, { room_id: privatePage });
  await assert.rejects(insert(otherMember, { room_id: privatePage }));
  await owner.query(
    "UPDATE collaboration_settings SET enabled=ARRAY['chat'] WHERE organization_id=$1",
    [org],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_table_preferences"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(insert(member, { view_key: randomUUID() }));
  await owner.query(
    "UPDATE collaboration_settings SET enabled=ARRAY['chat','pages'] WHERE organization_id=$1",
    [org],
  );
  await owner.query(
    "UPDATE collaboration_rooms SET archived=true WHERE organization_id=$1 AND id=$2",
    [org, page],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query(
          "SELECT * FROM collaboration_table_preferences WHERE room_id=$1",
          [page],
        ),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(insert(member, { view_key: randomUUID() }));
  await owner.query(
    "UPDATE collaboration_rooms SET archived=false WHERE organization_id=$1 AND id=$2",
    [org, page],
  );
  await owner.query(
    "UPDATE members SET status='SUSPENDED' WHERE organization_id=$1 AND id=$2",
    [org, member],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_table_preferences"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(insert(member, { view_key: randomUUID() }));
  await owner.query(
    "UPDATE members SET status='ACTIVE' WHERE organization_id=$1 AND id=$2",
    [org, member],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query(
          "DELETE FROM collaboration_table_preferences WHERE member_id=$1",
          [otherMember],
        ),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query(
          "DELETE FROM collaboration_table_preferences WHERE view_key=$1",
          [view],
        ),
      )) as pg.QueryResult
    ).rowCount,
    1,
  );
  await owner.query(
    "DELETE FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
    [org, privatePage],
  );
  assert.equal(
    (
      await owner.query(
        "SELECT * FROM collaboration_table_preferences WHERE room_id=$1",
        [privatePage],
      )
    ).rowCount,
    0,
  );
  const cascades = await owner.query(
    "SELECT c.confdeltype, r.relname AS target FROM pg_constraint c JOIN pg_class r ON r.oid=c.confrelid WHERE c.conrelid='collaboration_table_preferences'::regclass AND c.contype='f'",
  );
  assert.equal(cascades.rows.length, 2);
  assert.ok(
    cascades.rows.every((row) =>
      row.target === "members" ? row.confdeltype === "a" : row.confdeltype === "c",
    ),
  );
  const lifecycle = (
    await owner.query(
      "SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure) AS source",
    )
  ).rows[0].source as string;
  assert.ok(
    lifecycle.indexOf("DELETE FROM public.collaboration_table_preferences") <
      lifecycle.indexOf("DELETE FROM public.collaboration_rooms"),
  );
});
