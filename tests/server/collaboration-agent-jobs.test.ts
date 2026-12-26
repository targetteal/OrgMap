import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";

test("agent jobs PostgreSQL enforces own active public source and immutable command fields", async (t) => {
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
  const database = "orgmap_agent_jobs_" + randomUUID().replaceAll("-", "");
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
      "INSERT INTO organizations(id,name,locale,time_zone) VALUES($1,'Jobs fixture','pt-BR','America/Sao_Paulo')",
      [id],
    );
  for (const id of [member, otherMember]) {
    const account = randomUUID();
    await owner.query(
      "INSERT INTO accounts(id,email,display_name,password_hash) VALUES($1,$2,'Jobs fixture','not-a-login')",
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
  async function insert(overrides: Record<string, unknown> = {}) {
    const value = {
      organization_id: org,
      id: randomUUID(),
      room_id: room,
      member_id: member,
      agent_id: "pauta",
      source: "channel",
      instruction: "Questão?",
      revision: "a".repeat(64),
      binding_hash: "b".repeat(64),
      status: "queued",
      expires_at: new Date(Date.now() + 60_000),
      ...overrides,
    };
    const keys = Object.keys(value);
    await as(member, org, (c) =>
      c.query(
        `INSERT INTO collaboration_agent_jobs(${keys.join(",")}) VALUES(${keys.map((_, i) => "$" + (i + 1)).join(",")})`,
        Object.values(value),
      ),
    );
    return value.id;
  }
  const lifecycle = (
    await owner.query(
      "SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure) AS source",
    )
  ).rows[0].source as string;
  assert.ok(
    lifecycle.indexOf("DELETE FROM public.collaboration_agent_jobs") <
      lifecycle.indexOf("DELETE FROM public.collaboration_rooms"),
  );
  for (const signature of [
    "public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)",
    "public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)",
  ]) {
    const source = (
      await owner.query(
        "SELECT pg_get_functiondef($1::regprocedure) AS source",
        [signature],
      )
    ).rows[0].source;
    assert.match(source, /collaboration_agent_jobs/);
  }
  const id = await insert();
  await assert.rejects(
    as(member, org, (c) =>
      c.query("DELETE FROM collaboration_agent_jobs WHERE id=$1", [id]),
    ),
  );
  for (const mutation of [
    { status: "running" },
    { member_id: otherMember },
    { room_id: page },
    { room_id: privatePage, source: "page" },
    { instruction: "x".repeat(6001) },
    { binding_hash: "no" },
    { revision: "no" },
    { proposal: "already" },
    { lease_id: randomUUID(), lease_until: new Date() },
  ])
    await assert.rejects(insert(mutation));
  assert.equal(
    (
      (await as(otherMember, org, (c) =>
        c.query("SELECT * FROM collaboration_agent_jobs"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  assert.equal(
    (
      (await as(member, otherOrg, (c) =>
        c.query("SELECT * FROM collaboration_agent_jobs"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  for (const field of [
    "instruction",
    "agent_id",
    "room_id",
    "member_id",
    "revision",
    "binding_hash",
    "created_at",
    "expires_at",
  ])
    await assert.rejects(
      as(member, org, (c) =>
        c.query(
          `UPDATE collaboration_agent_jobs SET ${field}=${field} WHERE id=$1`,
          [id],
        ),
      ),
    );
  await as(member, org, (c) =>
    c.query(
      "UPDATE collaboration_agent_jobs SET status='proposal',proposal='Revisar?',receipt_id=$2,updated_at=clock_timestamp() WHERE id=$1",
      [id, randomUUID()],
    ),
  );
  await assert.rejects(
    as(member, org, (c) =>
      c.query("UPDATE collaboration_agent_jobs SET proposal=$2 WHERE id=$1", [
        id,
        "x".repeat(6001),
      ]),
    ),
  );
  await owner.query(
    "UPDATE collaboration_settings SET enabled=ARRAY['pages'] WHERE organization_id=$1",
    [org],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_agent_jobs"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await owner.query(
    "UPDATE collaboration_settings SET enabled=ARRAY['chat','pages'] WHERE organization_id=$1",
    [org],
  );
  await owner.query(
    "UPDATE collaboration_rooms SET archived=true WHERE organization_id=$1 AND id=$2",
    [org, room],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_agent_jobs"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await owner.query(
    "UPDATE collaboration_rooms SET archived=false WHERE organization_id=$1 AND id=$2",
    [org, room],
  );
  await owner.query(
    "UPDATE members SET status='SUSPENDED' WHERE organization_id=$1 AND id=$2",
    [org, member],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_agent_jobs"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
});
