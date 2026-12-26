import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";

test("saved messages stay private, preserve timestamps, allow state-only changes and cascade source deletion", async (t) => {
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
  const database = "orgmap_saved_messages_" + randomUUID().replaceAll("-", "");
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
      "INSERT INTO organizations(id,name,locale,time_zone) VALUES($1,'Saved fixture','pt-BR','America/Sao_Paulo')",
      [id],
    );
  for (const id of [member, otherMember]) {
    const account = randomUUID();
    await owner.query(
      "INSERT INTO accounts(id,email,display_name,password_hash) VALUES($1,$2,'Saved fixture','not-a-login')",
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

  const first = randomUUID(),
    second = randomUUID();
  await owner.query(
    "INSERT INTO collaboration_messages(organization_id,room_id,id,author_id,text) VALUES($1,$2,$3,$4,'First'),($1,$2,$5,$4,'Second')",
    [org, room, first, member, second],
  );
  const add = (
    actor: string,
    message = first,
    roomId = room,
    markerMember = actor,
    organization = org,
  ) =>
    as(actor, org, (c) =>
      c.query(
        "INSERT INTO collaboration_saved_messages(organization_id,room_id,member_id,message_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        [organization, roomId, markerMember, message],
      ),
    );
  await add(member);
  assert.equal(((await add(member)) as pg.QueryResult).rowCount, 0);
  await add(otherMember);
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_saved_messages"),
      )) as pg.QueryResult
    ).rowCount,
    1,
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query(
          "SELECT * FROM collaboration_saved_messages WHERE message_id=$1",
          [second],
        ),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(add(member, second, room, otherMember));
  await assert.rejects(add(member, first, page));
  await assert.rejects(add(member, first, room, member, otherOrg));
  const original = (
    (await as(member, org, (c) =>
      c.query(
        "SELECT state,saved_at::text,updated_at::text FROM collaboration_saved_messages WHERE message_id=$1",
        [first],
      ),
    )) as pg.QueryResult
  ).rows[0];
  assert.equal(original.state, "later");
  assert.ok(original.saved_at && original.updated_at);
  for (const field of [
    "organization_id",
    "room_id",
    "member_id",
    "message_id",
    "saved_at",
  ])
    await assert.rejects(
      as(member, org, (c) =>
        c.query(`UPDATE collaboration_saved_messages SET ${field}=${field}`),
      ),
    );
  await as(member, org, (c) =>
    c.query(
      "UPDATE collaboration_saved_messages SET state='done',updated_at=clock_timestamp() WHERE message_id=$1",
      [first],
    ),
  );
  const done = (
    (await as(member, org, (c) =>
      c.query(
        "SELECT state,saved_at::text FROM collaboration_saved_messages WHERE message_id=$1",
        [first],
      ),
    )) as pg.QueryResult
  ).rows[0];
  assert.equal(done.state, "done");
  assert.equal(done.saved_at, original.saved_at);
  assert.equal(
    (
      (await as(otherMember, org, (c) =>
        c.query(
          "SELECT state FROM collaboration_saved_messages WHERE message_id=$1",
          [first],
        ),
      )) as pg.QueryResult
    ).rows[0].state,
    "later",
  );
  await assert.rejects(
    as(member, org, (c) =>
      c.query("UPDATE collaboration_saved_messages SET state='unknown'"),
    ),
  );
  await assert.rejects(
    as(member, org, (c) =>
      c.query("UPDATE collaboration_saved_messages SET updated_at=NULL"),
    ),
  );

  assert.equal(
    (
      (await as(member, otherOrg, (c) =>
        c.query("SELECT * FROM collaboration_saved_messages"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await add(member, second);
  await as(member, org, (c) =>
    c.query(
      "UPDATE collaboration_saved_messages SET state='removed',updated_at=clock_timestamp() WHERE message_id=$1",
      [second],
    ),
  );
  const tombstone = (
    (await as(member, org, (c) =>
      c.query(
        "SELECT state,saved_at::text FROM collaboration_saved_messages WHERE message_id=$1",
        [second],
      ),
    )) as pg.QueryResult
  ).rows[0];
  assert.equal(tombstone.state, "removed");
  assert.equal(((await add(member, second)) as pg.QueryResult).rowCount, 0);
  const imported = (
    (await as(member, org, (c) =>
      c.query(
        "SELECT state,saved_at::text FROM collaboration_saved_messages WHERE message_id=$1",
        [second],
      ),
    )) as pg.QueryResult
  ).rows[0];
  assert.deepEqual(imported, tombstone);
  const dm = randomUUID(),
    dmMessage = randomUUID(),
    outsider = randomUUID(),
    account = randomUUID();
  await owner.query(
    "INSERT INTO accounts(id,email,display_name,password_hash) VALUES($1,$2,'Outside','not-a-login')",
    [account, account + "@test.example"],
  );
  await owner.query(
    "INSERT INTO members(organization_id,id,account_id,org_role) VALUES($1,$2,$3,'MEMBER')",
    [org, outsider, account],
  );
  const pair = [member, otherMember].sort();
  await owner.query(
    "INSERT INTO collaboration_rooms(organization_id,id,kind,title,dm_first,dm_second) VALUES($1,$2,'dm','Private pair',$3,$4)",
    [org, dm, ...pair],
  );
  await owner.query(
    "INSERT INTO collaboration_messages(organization_id,room_id,id,author_id,text) VALUES($1,$2,$3,$4,'Direct')",
    [org, dm, dmMessage, member],
  );
  await assert.rejects(add(outsider, dmMessage, dm));
  await add(member, dmMessage, dm);
  await owner.query(
    "UPDATE collaboration_rooms SET archived=true WHERE organization_id=$1 AND id=$2",
    [org, room],
  );
  // In this disposable fixture, relax the inherited message read policy to
  // prove favorites enforce their own archive boundary for SELECT and UPDATE.
  const messagePolicy = (
    await owner.query(
      "SELECT pg_get_expr(polqual,polrelid) AS expression FROM pg_policy WHERE polrelid='collaboration_messages'::regclass AND polname='tenant_room_read'",
    )
  ).rows[0].expression as string;
  await owner.query(
    "ALTER POLICY tenant_room_read ON collaboration_messages USING (true)",
  );
  try {
    assert.equal(
      (
        (await as(member, org, (c) =>
          c.query(
            "SELECT * FROM collaboration_saved_messages WHERE room_id=$1",
            [room],
          ),
        )) as pg.QueryResult
      ).rowCount,
      0,
    );
    assert.equal(
      (
        (await as(member, org, (c) =>
          c.query(
            "UPDATE collaboration_saved_messages SET state='later',updated_at=clock_timestamp() WHERE room_id=$1",
            [room],
          ),
        )) as pg.QueryResult
      ).rowCount,
      0,
    );
    assert.equal(
      (
        await owner.query(
          "SELECT state FROM collaboration_saved_messages WHERE organization_id=$1 AND room_id=$2 AND member_id=$3 AND message_id=$4",
          [org, room, member, first],
        )
      ).rows[0].state,
      "done",
    );
  } finally {
    await owner.query(
      "ALTER POLICY tenant_room_read ON collaboration_messages USING (" +
        messagePolicy +
        ")",
    );
  }
  await assert.rejects(add(member, second));
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_saved_messages WHERE room_id=$1", [
          room,
        ]),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await owner.query(
    "UPDATE collaboration_rooms SET archived=false WHERE organization_id=$1 AND id=$2",
    [org, room],
  );
  await owner.query(
    "UPDATE collaboration_settings SET enabled=ARRAY['pages'] WHERE organization_id=$1",
    [org],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_saved_messages"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(add(member, second));
  await owner.query(
    "UPDATE collaboration_settings SET enabled=ARRAY['chat','pages'] WHERE organization_id=$1",
    [org],
  );
  await owner.query(
    "UPDATE members SET status='SUSPENDED' WHERE organization_id=$1 AND id=$2",
    [org, member],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query("SELECT * FROM collaboration_saved_messages"),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(add(member, second));
  await owner.query(
    "UPDATE members SET status='ACTIVE' WHERE organization_id=$1 AND id=$2",
    [org, member],
  );
  await as(member, org, (c) =>
    c.query("DELETE FROM collaboration_saved_messages WHERE message_id=$1", [
      first,
    ]),
  );
  assert.equal(
    (
      await owner.query(
        "SELECT * FROM collaboration_saved_messages WHERE message_id=$1",
        [first],
      )
    ).rowCount,
    1,
  );
  await add(member);
  await owner.query(
    "UPDATE collaboration_messages SET text='',removed_at=clock_timestamp() WHERE organization_id=$1 AND room_id=$2 AND id=$3",
    [org, room, first],
  );
  assert.equal(
    (
      (await as(member, org, (c) =>
        c.query(
          "SELECT * FROM collaboration_saved_messages WHERE message_id=$1",
          [first],
        ),
      )) as pg.QueryResult
    ).rowCount,
    0,
  );
  await assert.rejects(add(member, first));
  await owner.query(
    "DELETE FROM collaboration_messages WHERE organization_id=$1 AND room_id=$2 AND id=$3",
    [org, room, first],
  );
  assert.equal(
    (
      await owner.query(
        "SELECT * FROM collaboration_saved_messages WHERE message_id=$1",
        [first],
      )
    ).rowCount,
    0,
  );
  await owner.query(
    "DELETE FROM collaboration_messages WHERE organization_id=$1 AND room_id=$2",
    [org, dm],
  );
  await owner.query(
    "DELETE FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
    [org, dm],
  );
  assert.equal(
    (
      await owner.query(
        "SELECT * FROM collaboration_saved_messages WHERE room_id=$1",
        [dm],
      )
    ).rowCount,
    0,
  );
  const index = (
    await owner.query(
      "SELECT indexdef FROM pg_indexes WHERE tablename='collaboration_saved_messages' AND indexname='collaboration_saved_messages_personal'",
    )
  ).rows[0].indexdef as string;
  assert.match(
    index,
    /organization_id, member_id, state, updated_at DESC, room_id DESC, message_id DESC/,
  );
  const cascades = await owner.query(
    "SELECT c.confdeltype, r.relname AS target FROM pg_constraint c JOIN pg_class r ON r.oid=c.confrelid WHERE c.conrelid='collaboration_saved_messages'::regclass AND c.contype='f'",
  );
  assert.equal(cascades.rows.length, 3);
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
    lifecycle.indexOf("DELETE FROM public.collaboration_saved_messages") <
      lifecycle.indexOf("DELETE FROM public.collaboration_messages"),
  );
});
