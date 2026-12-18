import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { loadMigrationPlan, classifyMigrationUpgrade } from "../../server/src/migration-plan.js";

test("record page migration preserves parent data and enforces paths, visibility and lifecycle", async (t) => {
  const source = new URL(process.env.MIGRATION_DATABASE_URL ?? "postgres://orgmap_migrator:***@127.0.0.1:55432/orgmap");
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(source.hostname));
  const database = "orgmap_record_migration_" + randomUUID().replaceAll("-", "");
  const admin = new pg.Pool({ connectionString: source.href });
  await admin.query(`CREATE DATABASE "${database}"`);
  source.pathname = "/" + database;
  const pool = new pg.Pool({ connectionString: source.href });
  t.after(async () => {
    await pool.end();
    try { await admin.query(`DROP DATABASE "${database}"`); } finally { await admin.end(); }
  });
  function migrate(maxPrefix?: number) {
    const env: NodeJS.ProcessEnv = { ...process.env, MIGRATION_DATABASE_URL: source.href };
    delete env.MIGRATION_SCOPE; delete env.MIGRATION_MAX_PREFIX;
    if (maxPrefix !== undefined) env.MIGRATION_MAX_PREFIX = String(maxPrefix);
    const result = spawnSync(process.execPath, ["--import", "tsx", "server/src/migrate.ts"], { env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  }
  migrate(948);
  assert.equal((await pool.query("SELECT to_regclass('public.collaboration_settings') AS relation")).rows[0].relation, null);
  const org = randomUUID(), otherOrg = randomUUID(), owner = randomUUID(), otherMember = randomUUID();
  const page = randomUUID(), personal = randomUUID(), board = randomUUID(), otherPage = randomUUID();
  const parentSnapshot = Buffer.from([0, 0]);
  for (const organization of [org, otherOrg]) {
    await pool.query("INSERT INTO organizations(id,name,locale,time_zone) VALUES($1,'Synthetic record test','pt-BR','America/Sao_Paulo')", [organization]);
  }
  for (const [organization, member] of [[org, owner], [org, otherMember], [otherOrg, randomUUID()]]) {
    const account = randomUUID();
    await pool.query("INSERT INTO accounts(id,email,display_name,password_hash) VALUES($1,$2,'Synthetic','not-a-login')", [account, account + "@example.test"]);
    await pool.query("INSERT INTO members(organization_id,id,account_id,org_role) VALUES($1,$2,$3,'OWNER')", [organization, member, account]);
  }
  const baseBefore = await Promise.all([
    pool.query("SELECT * FROM organizations ORDER BY id").then(result => result.rows),
    pool.query("SELECT * FROM members ORDER BY organization_id,id").then(result => result.rows),
  ]);
  migrate(950);
  assert.deepEqual(await Promise.all([
    pool.query("SELECT * FROM organizations ORDER BY id").then(result => result.rows),
    pool.query("SELECT * FROM members ORDER BY organization_id,id").then(result => result.rows),
  ]), baseBefore);
  for (const organization of [org, otherOrg]) {
    await pool.query("INSERT INTO collaboration_settings(organization_id,enabled) VALUES($1,ARRAY['pages','boards'])", [organization]);
  }
  for (const [organization, room, kind, personalOwner] of [[org, page, "page", null], [org, personal, "page", owner], [org, board, "board", null], [otherOrg, otherPage, "page", null]]) {
    await pool.query("INSERT INTO collaboration_rooms(organization_id,id,kind,title,snapshot,personal_owner_id) VALUES($1,$2,$3,'Retained parent',$4,$5)", [organization, room, kind, parentSnapshot, personalOwner]);
  }
  const before = (await pool.query("SELECT * FROM collaboration_rooms ORDER BY organization_id,id")).rows;
  const ledger = (await pool.query("SELECT * FROM schema_migrations ORDER BY name")).rows;
  migrate(950); migrate(948);
  assert.deepEqual((await pool.query("SELECT * FROM schema_migrations ORDER BY name")).rows, ledger);
  assert.deepEqual((await pool.query("SELECT * FROM collaboration_rooms ORDER BY organization_id,id")).rows, before);
  const plan = await loadMigrationPlan({ scope: "all" });
  assert.equal((await pool.query("SELECT orgmap_migration_schema_ready() ready")).rows[0].ready, true);
  const applied = new Map<string, string>(ledger.map(row => [row.name, row.checksum]));
  applied.delete("950_collaboration_reviewed_baseline.sql");
  await assert.rejects(classifyMigrationUpgrade(pool, plan, applied), /MIGRATION_COLLABORATION_LEDGER_INCOMPLETE/);

  const path = `${randomUUID()}/${randomUUID()}`;
  async function actor<T>(member: string, run: (c: pg.PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN; SET LOCAL ROLE orgmap_app");
      await c.query("SELECT set_config('orgmap.organization_id',$1,true),set_config('orgmap.collaboration_member_id',$2,true)", [org, member]);
      const value = await run(c); await c.query("COMMIT"); return value;
    } catch (error) { await c.query("ROLLBACK"); throw error; } finally { c.release(); }
  }
  const insert = (c: pg.PoolClient, room: string, value = path, organization = org, snapshot: Buffer | null = parentSnapshot) =>
    c.query("INSERT INTO collaboration_record_pages(organization_id,room_id,path,snapshot) VALUES($1,$2,$3,$4)", [organization, room, value, snapshot]);
  await actor(owner, c => insert(c, page));
  await actor(owner, c => insert(c, personal));
  await actor(owner, c => insert(c, page, Array(8).fill(path).join("/")));
  for (const value of ["", "invalid", path.toUpperCase(), path + "/", "/" + path, path.split("/")[0], path + "/" + randomUUID(), Array(9).fill(path).join("/"), path + "\n"]) {
    await assert.rejects(actor(owner, c => insert(c, page, value)), { code: "23514" });
  }
  for (const snapshot of [null, Buffer.alloc(1), Buffer.alloc(2000001)])
    await assert.rejects(actor(owner, c => insert(c, page, `${randomUUID()}/${randomUUID()}`, org, snapshot)), { code: snapshot === null ? "23502" : "23514" });
  for (const [room, organization] of [[board, org], [otherPage, otherOrg], [randomUUID(), org]])
    await assert.rejects(actor(owner, c => insert(c, room, path, organization)), { code: "42501" });
  await assert.rejects(actor(otherMember, c => insert(c, personal, `${randomUUID()}/${randomUUID()}`)), { code: "42501" });
  assert.equal((await actor(otherMember, c => c.query("SELECT * FROM collaboration_record_pages WHERE room_id=$1", [personal]))).rowCount, 0);
  assert.equal((await actor(owner, c => c.query("UPDATE collaboration_record_pages SET snapshot=$1 WHERE room_id=$2 AND path=$3", [Buffer.from([1, 1]), page, path]))).rowCount, 1);
  await assert.rejects(actor(owner, c => c.query("UPDATE collaboration_record_pages SET path=$1", [path])), { code: "42501" });
  await assert.rejects(actor(owner, c => c.query("DELETE FROM collaboration_record_pages")), { code: "42501" });
  await actor(owner, c => c.query("UPDATE collaboration_rooms SET archived=true WHERE organization_id=$1 AND id=$2", [org, page]));
  assert.equal((await actor(owner, c => c.query("SELECT * FROM collaboration_record_pages WHERE room_id=$1", [page]))).rowCount, 0);
  assert.equal((await actor(owner, c => c.query("UPDATE collaboration_record_pages SET snapshot=$1 WHERE room_id=$2", [parentSnapshot, page]))).rowCount, 0);
  await assert.rejects(actor(owner, c => insert(c, page, `${randomUUID()}/${randomUUID()}`)), { code: "42501" });
  await pool.query("UPDATE collaboration_settings SET enabled=ARRAY[]::text[] WHERE organization_id=$1", [org]);
  assert.equal((await actor(owner, c => c.query("SELECT * FROM collaboration_record_pages"))).rowCount, 0);
  await assert.rejects(actor(owner, c => insert(c, personal, `${randomUUID()}/${randomUUID()}`)), { code: "42501" });
  await pool.query("UPDATE collaboration_settings SET enabled=ARRAY['pages'] WHERE organization_id=$1", [org]);
  await pool.query("UPDATE members SET status='SUSPENDED' WHERE organization_id=$1 AND id=$2", [org, owner]);
  assert.equal((await actor(owner, c => c.query("SELECT * FROM collaboration_record_pages"))).rowCount, 0);
  await assert.rejects(actor(owner, c => insert(c, personal, `${randomUUID()}/${randomUUID()}`)), { code: "42501" });
  for (const signature of [
    "public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)",
    "public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)",
    "public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)",
    "public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)",
  ]) {
    const definition = (await pool.query("SELECT pg_get_functiondef($1::regprocedure) AS source", [signature])).rows[0].source;
    assert.match(definition, /'collaboration_record_pages'/);
    if (signature.includes("work_teardown")) assert.match(definition, /DELETE FROM public.collaboration_record_pages[\s\S]*LIMIT p_limit/);
  }
  await pool.query("DELETE FROM collaboration_rooms WHERE organization_id=$1 AND id=$2", [org, personal]);
  assert.equal((await pool.query("SELECT * FROM collaboration_record_pages WHERE room_id=$1", [personal])).rowCount, 0);
  assert.deepEqual((await pool.query("SELECT snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2", [org, page])).rows[0].snapshot, parentSnapshot);
});
