import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";
import type { NotificationIntent } from "../../packages/contracts/notifications.js";
import { foundationDefaultAdmissionPolicy } from "../../server/src/admission.js";
import {
  parseConfig,
  parseMethod,
  parseOptions,
  parseResponse,
  tally,
} from "../../server/modules/deliberation/domain.js";

const options = [
  { label: "Parece bom" },
  { label: "Pode melhorar", requireReason: true },
  { label: "Precisa repensar" },
];

test("deliberation domain validates options, config, responses and tallies each method", () => {
  assert.deepEqual(
    parseOptions(options).map(({ key, label, requireReason }) => ({ key, label, requireReason })),
    [
      { key: "o1", label: "Parece bom", requireReason: false },
      { key: "o2", label: "Pode melhorar", requireReason: true },
      { key: "o3", label: "Precisa repensar", requireReason: false },
    ],
  );
  assert.throws(() => parseOptions([{ label: "one" }]), /INVALID_REQUEST/);
  assert.throws(() => parseOptions([{ label: "a", nope: true }, { label: "b" }]), /INVALID_REQUEST/);
  assert.throws(() => parseMethod("CONSENT"), /INVALID_REQUEST/);

  const parsedOptions = parseOptions(options);
  const positionConfig = parseConfig("POSITION", undefined, parsedOptions);
  assert.deepEqual(positionConfig, { reason: "OPTIONAL" });
  assert.throws(() => parseConfig("POSITION", { nope: true }, parsedOptions), /INVALID_REQUEST/);
  assert.throws(
    () => parseResponse("POSITION", positionConfig, parsedOptions, { option: "o2" }),
    /INVALID_REQUEST/,
  );
  assert.throws(
    () => parseResponse("POSITION", positionConfig, parsedOptions, { option: "o9" }),
    /INVALID_REQUEST/,
  );
  const positionAnswer = parseResponse("POSITION", positionConfig, parsedOptions, {
    option: "o2",
    reason: "  Falta folgas  ",
  });
  assert.deepEqual(positionAnswer, { option: "o2", reason: "Falta folgas" });
  const positionTally = tally("POSITION", positionConfig, parsedOptions, [
    { memberId: "m1", response: { option: "o1" } },
    { memberId: "m2", response: positionAnswer },
    { memberId: "m3", response: { option: "o1" } },
  ]) as any;
  assert.equal(positionTally.totalBallots, 3);
  assert.deepEqual(positionTally.options.map((o: any) => o.count), [2, 1, 0]);
  assert.deepEqual(positionTally.reasons, [
    { memberId: "m2", option: "o2", reason: "Falta folgas" },
  ]);

  const chooseConfig = parseConfig("CHOOSE", { min: 1, max: 2 }, parsedOptions);
  assert.throws(
    () => parseResponse("CHOOSE", chooseConfig, parsedOptions, { choices: ["o1", "o1"] }),
    /INVALID_REQUEST/,
  );
  assert.throws(
    () => parseResponse("CHOOSE", chooseConfig, parsedOptions, { choices: [] }),
    /INVALID_REQUEST/,
  );
  assert.throws(() => parseConfig("CHOOSE", { max: 4 }, parsedOptions), /INVALID_REQUEST/);
  const chooseTally = tally("CHOOSE", chooseConfig, parsedOptions, [
    { memberId: "m1", response: { choices: ["o1", "o2"] } },
    { memberId: "m2", response: { choices: ["o1"] } },
  ]) as any;
  assert.equal(chooseTally.totalSelections, 3);
  assert.deepEqual(chooseTally.options.map((o: any) => o.count), [2, 1, 0]);

  const scoreConfig = parseConfig("SCORE", { min: 0, max: 10 }, parsedOptions);
  assert.throws(
    () =>
      parseResponse("SCORE", scoreConfig, parsedOptions, {
        scores: { o1: 11, o2: 5, o3: 5 },
      }),
    /INVALID_REQUEST/,
  );
  assert.throws(
    () =>
      parseResponse("SCORE", scoreConfig, parsedOptions, { scores: { o1: 5, o2: 5 } }),
    /INVALID_REQUEST/,
  );
  const scoreTally = tally("SCORE", scoreConfig, parsedOptions, [
    { memberId: "m1", response: { scores: { o1: 10, o2: 4, o3: 6 } } },
    { memberId: "m2", response: { scores: { o1: 8, o2: 2, o3: 6 } } },
  ]) as any;
  assert.deepEqual(scoreTally.options.map((o: any) => o.mean), [9, 3, 6]);

  const allocateConfig = parseConfig("ALLOCATE", { budget: 5 }, parsedOptions);
  assert.throws(
    () =>
      parseResponse("ALLOCATE", allocateConfig, parsedOptions, {
        points: { o1: 4, o2: 2, o3: 0 },
      }),
    /INVALID_REQUEST/,
  );
  assert.throws(
    () =>
      parseResponse("ALLOCATE", allocateConfig, parsedOptions, {
        points: { o1: 0, o2: 0, o3: 0 },
      }),
    /INVALID_REQUEST/,
  );
  const allocateAnswer = parseResponse("ALLOCATE", allocateConfig, parsedOptions, {
    points: { o1: 2, o2: 3 },
  });
  assert.deepEqual(allocateAnswer, { points: { o1: 2, o2: 3, o3: 0 } });
  const allocateTally = tally("ALLOCATE", allocateConfig, parsedOptions, [
    { memberId: "m1", response: allocateAnswer },
    { memberId: "m2", response: { points: { o1: 1, o2: 0, o3: 2 } } },
  ]) as any;
  assert.equal(allocateTally.totalPoints, 8);
  assert.deepEqual(
    allocateTally.options.map((o: any) => [o.points, o.givers]),
    [
      [3, 2],
      [3, 1],
      [2, 1],
    ],
  );

  const rankConfig = parseConfig("RANK", {}, parsedOptions);
  assert.throws(
    () => parseResponse("RANK", rankConfig, parsedOptions, { order: ["o1", "o2"] }),
    /INVALID_REQUEST/,
  );
  assert.throws(
    () =>
      parseResponse("RANK", rankConfig, parsedOptions, {
        order: ["o1", "o1", "o2"],
      }),
    /INVALID_REQUEST/,
  );
  const rankTally = tally("RANK", rankConfig, parsedOptions, [
    { memberId: "m1", response: { order: ["o1", "o2", "o3"] } },
    { memberId: "m2", response: { order: ["o3", "o2", "o1"] } },
  ]) as any;
  assert.deepEqual(rankTally.options.map((o: any) => o.points), [4, 4, 4]);
  assert.equal(rankTally.totalPoints, 12);
});

test("deliberation plugin: activation, drafts, voting, results, outcome, isolation and RLS", async (t) => {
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
  const database = "orgmap_deliberation_" + randomUUID().replaceAll("-", "");
  const migrationUrl = new URL(adminUrl);
  migrationUrl.pathname = runtimeUrl.pathname = "/" + database;
  const previous = process.env.DATABASE_URL;
  let close = async () => {};
  let databaseCreated = false;
  t.after(async () => {
    try {
      await close();
    } finally {
      try {
        if (databaseCreated)
          await admin.query('DROP DATABASE "' + database + '" WITH (FORCE)');
      } finally {
        await admin.end();
      }
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });
  await admin.query('CREATE DATABASE "' + database + '"');
  databaseCreated = true;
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
  const { createDeliberationModule } = await import(
    "../../server/modules/deliberation/index.js"
  );
  const { pool } = await import("../../server/src/db.js");
  close = () => pool.end();
  const dbAdmin = new pg.Pool({ connectionString: migrationUrl.href });
  const unitId = randomUUID(), otherUnitId = randomUUID();
  let otherUnit: string[] = [];
  let unit = [] as string[];
  let allowedSourceAuthor = "";
  const sourceRoom = randomUUID();
  const sourceMessage = "675283592814298725";
  const { createDeliberationWorker } = await import("../../server/modules/deliberation/worker.js");
  let worker!: ReturnType<typeof createDeliberationWorker>;
  const notifications: NotificationIntent[] = [];
  const app = await buildApp([foundationDefaultAdmissionPolicy, async (_app, core) => {
    worker = createDeliberationWorker(core);
    core.registerNotificationPublisher(async (_ctx, intent) => { notifications.push(intent); });
  }, createDeliberationModule({
    units: async (_ctx, target) => target === unitId ? {name:"Operações",members:unit} : target === otherUnitId ? {name:"Operações",members:otherUnit} : null,
    source: async (ctx,room,message) => ctx.member.id === allowedSourceAuthor &&
      room === sourceRoom && (message === undefined || message === sourceMessage),
  })]);

  type User = { cookie: string; csrf: string; id: string };
  async function call(
    method: string,
    path: string,
    b?: unknown,
    u?: User,
    extra: Record<string, string> = {},
  ) {
    return app.inject({
      method: method as any,
      url: "/api/v1" + path,
      headers: {
        origin: "http://localhost:5173",
        "idempotency-key": randomUUID(),
        ...(u ? { cookie: u.cookie, "x-csrf-token": u.csrf } : {}),
        ...extra,
      },
      payload: b as any,
    });
  }
  function data(r: any, status?: number): any {
    if (status) assert.equal(r.statusCode, status, r.body);
    else assert.ok(r.statusCode === 200 || r.statusCode === 201, r.body);
    return r.json().data;
  }
  async function user() {
    const r = await call("POST", "/auth/register", {
      email: randomUUID() + "@example.test",
      password: "secure-password-12345",
      displayName: "Deliberation tester",
    });
    const d = data(r);
    return {
      cookie: r.cookies[0].name + "=" + r.cookies[0].value,
      csrf: d.csrfToken,
      id: d.account.id,
    };
  }

  const owner = await user();
  const member = await user();
  const outsider = await user();
  const orgA = data(await call("POST", "/organizations", { name: "Deliberação Alpha" }, owner));
  const orgC = data(await call("POST", "/organizations", { name: "Deliberação Beta" }, outsider));
  const p = "/organizations/" + orgA.organization.id;
  const q = "/organizations/" + orgC.organization.id;
  const ownerMembership = data(await call("GET", p + "/bootstrap", undefined, owner)).membership.id;
  const memberMembership = data(
    await call("POST", p + "/members", { accountId: member.id }, owner),
  ).membership.id;
  const base = p + "/deliberations";
  unit = [ownerMembership];
  allowedSourceAuthor = ownerMembership;

  // Activation is owner-only and blocks normal routes while disabled.
  assert.deepEqual(data(await call("GET", base + "/plugins", undefined, member)), {
    enabled: false,
  });
  assert.equal((await call("GET", base, undefined, member)).statusCode, 403);
  assert.equal(
    (
      await call("POST", base + "/settings", { enabled: true }, member)
    ).statusCode,
    403,
  );
  assert.deepEqual(data(await call("POST", base + "/settings", { enabled: true }, owner)), {
    enabled: true,
  });

  // Invalid creation payloads are rejected.
  assert.equal(
    (
      await call(
        "POST",
        base,
        { title: "X", method: "CONSENT", options },
        owner,
      )
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await call(
        "POST",
        base,
        { title: "X", method: "POSITION", options: [{ label: "one" }] },
        owner,
      )
    ).statusCode,
    400,
  );

  const created = data(
    await call(
      "POST",
      base,
      {
        title: "Protocolo de segurança para o verão",
        description: "Rascunho em discussão",
        method: "POSITION",
        config: { reason: "OPTIONAL" },
        options,
      },
      owner,
    ),
    201,
  );
  const did = created.deliberation.id;
  const rid = created.rounds[0].id;
  assert.equal(created.deliberation.version, 1);
  assert.equal(created.rounds[0].state, "DRAFT");
  assert.equal(created.rounds[0].voterCount, 0);
  assert.equal(created.rounds[0].myBallot, null);
  assert.equal(created.rounds[0].result, null);

  // Drafts are private to their author; owner-of-org has no backdoor into another author's draft.
  assert.equal(data(await call("GET", base, undefined, member)).deliberations.length, 0);
  assert.equal(
    (await call("GET", base + "/" + did, undefined, member)).statusCode,
    404,
  );

  // PATCH respects If-Match and only works while the deliberation is a draft.
  assert.equal(
    (
      await call("PATCH", base + "/" + did, { title: "Novo título" }, owner)
    ).statusCode,
    428,
  );
  assert.equal(
    (
      await call("PATCH", base + "/" + did, { title: "Novo título" }, owner, {
        "if-match": '"9"',
      })
    ).statusCode,
    409,
  );
  const patched = data(
    await call("PATCH", base + "/" + did, { title: "Novo título" }, owner, {
      "if-match": '"1"',
    }),
  );
  assert.equal(patched.deliberation.title, "Novo título");
  assert.equal(patched.deliberation.version, 2);

  assert.deepEqual(data(await call("GET", base + "/impact", undefined, owner)), { count: 0, rounds: [] });
  const opened = data(
    await call(
      "POST",
      base + "/" + did + "/rounds/" + rid + "/open",
      { closesAt: new Date(Date.now() + 86400000).toISOString() },
      owner,
    ),
  );
  assert.equal(opened.rounds[0].state, "OPEN");
  assert.equal(opened.rounds[0].voterCount, 2);
  assert.equal((await call("GET", base + "/impact", undefined, member)).statusCode, 403);
  const impact = data(await call("GET", base + "/impact", undefined, owner));
  assert.equal(impact.count, 1);
  assert.equal(impact.rounds[0].id, did);
  assert.equal(impact.rounds[0].title, opened.deliberation.title);
  assert.equal((await call("POST", base + "/settings", { enabled: false }, owner)).statusCode, 409);
  assert.equal(data(await call("GET", base + "/plugins", undefined, owner)).enabled, true);
  assert.equal(opened.rounds[0].result, null);
  assert.equal(opened.deliberation.publishedAt !== null, true);

  // Voting is validated server-side. An open round never exposes a tally.
  assert.equal(
    (
      await call(
        "PUT",
        base + "/" + did + "/rounds/" + rid + "/ballot",
        { response: { option: "o9" } },
        member,
      )
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await call(
        "PUT",
        base + "/" + did + "/rounds/" + rid + "/ballot",
        { response: { option: "o2" } },
        member,
      )
    ).statusCode,
    400,
  );
  const ballot = data(
    await call(
      "PUT",
      base + "/" + did + "/rounds/" + rid + "/ballot",
      { response: { option: "o2", reason: "Falta folgas de fim de semana" } },
      member,
    ),
  );
  assert.deepEqual(ballot.response, {
    option: "o2",
    reason: "Falta folgas de fim de semana",
  });
  assert.equal(ballot.version, 1);
  const ownerBallot = data(
    await call(
      "PUT",
      base + "/" + did + "/rounds/" + rid + "/ballot",
      { response: { option: "o1" } },
      owner,
    ),
  );
  assert.deepEqual(ownerBallot.response, { option: "o1" });

  const openView = data(await call("GET", base + "/" + did, undefined, member));
  assert.equal(openView.rounds[0].myBallot.response.option, "o2");
  assert.equal(openView.rounds[0].result, null);
  assert.equal(openView.rounds[0].voterCount, 2);

  // While open, the app role can only see its own ballot (RLS), never another member's.
  const runtime = new pg.Pool({ connectionString: runtimeUrl.href });
  try {
    const c = await runtime.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('orgmap.organization_id',$1,true)", [orgA.organization.id]);
      await c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [memberMembership]);
      const own = await c.query(
        "SELECT member_id,response FROM deliberation_ballots WHERE round_id=$1",
        [rid],
      );
      assert.equal(own.rowCount, 1);
      assert.equal(own.rows[0].member_id, memberMembership);
      await c.query("ROLLBACK");
      await c.query("BEGIN");
      await c.query("SELECT set_config('orgmap.organization_id',$1,true)", [orgA.organization.id]);
      await c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [ownerMembership]);
      const ownerOwn = await c.query("SELECT member_id FROM deliberation_ballots WHERE round_id=$1", [rid]);
      assert.equal(ownerOwn.rowCount, 1);
      assert.equal(ownerOwn.rows[0].member_id, ownerMembership);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  } finally {
    await runtime.end();
  }

  // Only author or OWNER can close.
  assert.equal(
    (await call("POST", base + "/" + did + "/rounds/" + rid + "/close", {}, member)).statusCode,
    403,
  );
  const closed = data(
    await call("POST", base + "/" + did + "/rounds/" + rid + "/close", {}, owner),
  );
  assert.equal(closed.rounds[0].state, "CLOSED");
  assert.equal(closed.rounds[0].effectiveClosed, true);
  assert.equal(closed.rounds[0].result.method, "POSITION");
  assert.equal(closed.rounds[0].result.totalBallots, 2);
  assert.deepEqual(
    closed.rounds[0].result.options.map((o: any) => o.count),
    [1, 1, 0],
  );
  assert.deepEqual(closed.rounds[0].result.reasons, [
    { memberId: memberMembership, option: "o2", reason: "Falta folgas de fim de semana" },
  ]);
  assert.equal(closed.rounds[0].outcome, null);

  // Closed rounds reject ballots.
  assert.equal(
    (
      await call(
        "PUT",
        base + "/" + did + "/rounds/" + rid + "/ballot",
        { response: { option: "o1" } },
        member,
      )
    ).statusCode,
    409,
  );

  // Outcome is published/edited by author or OWNER, only after close.
  assert.equal(
    (
      await call(
        "PUT",
        base + "/" + did + "/rounds/" + rid + "/outcome",
        { content: "Sem permissão" },
        member,
      )
    ).statusCode,
    403,
  );
  const withOutcome = data(
    await call(
      "PUT",
      base + "/" + did + "/rounds/" + rid + "/outcome",
      { content: "Incorporar cobertura de folgas e reabrir a rodada.", reviewAt: "2027-06-30" },
      owner,
    ),
  );
  assert.equal(
    withOutcome.rounds[0].outcome.content,
    "Incorporar cobertura de folgas e reabrir a rodada.",
  );
  assert.equal(withOutcome.rounds[0].outcome.reviewAt, "2027-06-30");
  assert.equal(withOutcome.rounds[0].outcome.version, 1);
  const editedOutcome = data(
    await call(
      "PUT",
      base + "/" + did + "/rounds/" + rid + "/outcome",
      { content: "Texto revisado do outcome." },
      owner,
    ),
  );
  assert.equal(editedOutcome.rounds[0].outcome.version, 2);
  assert.equal(editedOutcome.rounds[0].outcome.content, "Texto revisado do outcome.");

  // Disabling the plugin blocks API and RLS without deleting data; re-enabling restores it.
  assert.deepEqual(data(await call("POST", base + "/settings", { enabled: false }, owner)), {
    enabled: false,
  });
  assert.equal((await call("GET", base + "/" + did, undefined, member)).statusCode, 403);
  const runtime2 = new pg.Pool({ connectionString: runtimeUrl.href });
  try {
    const c = await runtime2.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('orgmap.organization_id',$1,true)", [orgA.organization.id]);
      await c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [memberMembership]);
      const hidden = await c.query("SELECT count(*)::int AS n FROM deliberations");
      assert.equal(hidden.rows[0].n, 0);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  } finally {
    await runtime2.end();
  }
  assert.deepEqual(data(await call("POST", base + "/settings", { enabled: true }, owner)), {
    enabled: true,
  });
  const restored = data(await call("GET", base + "/" + did, undefined, member));
  assert.equal(restored.rounds[0].outcome.content, "Texto revisado do outcome.");
  assert.equal(restored.rounds[0].result.totalBallots, 2);

  // Other organizations cannot read this deliberation, even when pointing at its id.
  assert.equal((await call("GET", base + "/" + did, undefined, outsider)).statusCode, 404);
  await call("POST", q + "/deliberations/settings", { enabled: true }, outsider);
  assert.equal(
    (await call("GET", q + "/deliberations/" + did, undefined, outsider)).statusCode,
    404,
  );

  // Deadline: a round whose closes_at passed is effectively closed (result computed on read),
  // rejects late ballots, and can be finalized by the author.
  const deadline = data(
    await call(
      "POST",
      base,
      {
        title: "Priorização com escolha",
        method: "CHOOSE",
        config: { min: 1, max: 2 },
        options: [
          { label: "Café" },
          { label: "Lavagem" },
          { label: "Retorno" },
        ],
      },
      owner,
    ),
    201,
  );
  const d2 = deadline.deliberation.id;
  const r2 = deadline.rounds[0].id;
  data(await call("POST", base + "/" + d2 + "/rounds/" + r2 + "/open",
    { closesAt:new Date(Date.now()+90_000).toISOString() },owner));
  data(
    await call(
      "PUT",
      base + "/" + d2 + "/rounds/" + r2 + "/ballot",
      { response: { choices: ["o1", "o3"] } },
      member,
    ),
  );
  assert.equal(await worker.runDelivery(orgA.organization.id,ownerMembership),true);
  assert.equal(await worker.runDelivery(orgA.organization.id,ownerMembership),false);
  const reminders = notifications.filter(event => event.ref.id === d2 && event.event === "DeliberationDeadlineSoon");
  assert.deepEqual(reminders.map(event => event.recipients.map(recipient => recipient.memberId)), [[ownerMembership]]);
  await dbAdmin.query(
    `UPDATE deliberation_rounds
        SET opened_at=clock_timestamp()-interval '2 minutes',
            closes_at=clock_timestamp()-interval '1 minute'
      WHERE organization_id=$1 AND id=$2`,
    [orgA.organization.id, r2],
  );
  const expiredView = data(await call("GET", base + "/" + d2, undefined, member));
  assert.equal(expiredView.rounds[0].state, "OPEN");
  assert.equal(expiredView.rounds[0].expired, true);
  assert.equal(expiredView.rounds[0].effectiveClosed, true);
  assert.equal(expiredView.rounds[0].result.totalSelections, 2);
  assert.deepEqual(
    expiredView.rounds[0].result.options.map((o: any) => o.count),
    [1, 0, 1],
  );
  assert.equal(
    (
      await call(
        "PUT",
        base + "/" + d2 + "/rounds/" + r2 + "/ballot",
        { response: { choices: ["o2"] } },
        owner,
      )
    ).statusCode,
    409,
  );
  assert.equal(await worker.runDelivery(orgA.organization.id,ownerMembership),true);
  assert.equal(await worker.runDelivery(orgA.organization.id,ownerMembership),false);
  const finalized = data(
    await call("POST", base + "/" + d2 + "/rounds/" + r2 + "/close", {}, owner),
  );
  assert.equal(finalized.rounds[0].state, "CLOSED");
  assert.equal(finalized.rounds[0].result.totalSelections, 2);
  assert.equal(finalized.rounds[0].closedByDeadline,true);
  const notices = notifications.filter(event => event.ref.id === d2 && event.event === "DeliberationDeadlineReached");
  assert.deepEqual(notices.map(event => event.recipients.map(recipient => recipient.memberId)), [[ownerMembership]]);
  assert.ok(!notifications.some(event => event.ref.id === did && event.event === "DeliberationDeadlineReached"));

  const preview = data(await call("POST",base + "/audience-preview",{targetId:unitId},member));
  assert.equal(preview.eligibleCount,1);
  assert.equal(preview.members[0].id,ownerMembership);
  assert.equal((await call("POST",base,{title:"Formato inválido",method:"POSITION",format:"score",options},owner)).statusCode,400);
  const restricted = { title:"Plantão privado", method:"POSITION", options, targetId:unitId, restricted:true };
  assert.equal((await call("POST",base,{ ...restricted, targetId:null },owner)).statusCode,422);
  assert.equal((await call("POST",base,{ ...restricted, publicationRoomId:sourceRoom },owner)).statusCode,422);
  assert.equal((await call("POST",base,{ ...restricted, open:true, expectedVoters:[memberMembership] },owner)).statusCode,409);
  otherUnit = [memberMembership];
  const otherPreview = data(await call("POST",base + "/audience-preview",{targetId:otherUnitId},member));
  assert.equal(otherPreview.targetName, preview.targetName);
  assert.equal(otherPreview.members[0].id, memberMembership);
  const privateDraft = data(await call("POST",base,restricted,owner));
  const privatePath = base + "/" + privateDraft.deliberation.id;
  const privateRound = privatePath + "/rounds/" + privateDraft.rounds[0].id;
  assert.equal(privateDraft.deliberation.restricted,true);
  const edited = data(await call("PATCH",privatePath,{title:"Plantão privado revisto"},owner,{"if-match":'"1"'}));
  assert.equal(edited.deliberation.restricted,true);
  data(await call("POST",privateRound+"/open",{},owner));
  assert.equal((await call("GET",privatePath,undefined,member)).statusCode,404);
  assert.equal((await call("POST",privatePath+"/transfer",{memberId:memberMembership},owner)).statusCode,403);
  data(await call("PUT",privateRound+"/ballot",{response:{option:"o1"}},owner));
  data(await call("POST",privateRound+"/close",{},owner));
  unit.push(memberMembership);
  assert.equal((await call("GET",privatePath,undefined,member)).statusCode,404);
  assert.equal(data(await call("GET",base+"?q=Plant%C3%A3o",undefined,member)).deliberations.length,0);
  unit.pop();

  const targeted = data(await call("POST",base,{
    title:"Consulta da unidade",method:"POSITION",format:"direction",options,targetId:unitId,open:true,
    source:{roomId:sourceRoom,messageId:sourceMessage},
    closesAt:new Date(Date.now()+86_400_000).toISOString(),
  },owner),201);
  const tId = targeted.deliberation.id, tr = targeted.rounds[0];
  const trPath = base + "/" + tId + "/rounds/" + tr.id;
  assert.equal(tr.format,"direction");
  assert.equal(tr.isEligible,true);
  assert.equal(tr.eligibleCount,1);
  assert.equal(targeted.deliberation.createdByName,"Deliberation tester");
  assert.equal(targeted.deliberation.sourceHref,"/channels/"+sourceRoom+"?fluxerMessage="+sourceMessage);
  assert.equal((await call("POST",base,{title:"Origem sem acesso",method:"POSITION",options,source:{roomId:sourceRoom,messageId:sourceMessage}},member)).statusCode,404);
  unit.push(memberMembership);
  const observer = data(await call("GET",base + "/" + tId,undefined,member));
  assert.equal(observer.deliberation.sourceHref,null);
  assert.equal(observer.rounds[0].isEligible,false,"opening freezes the electorate");
  assert.equal(observer.rounds[0].result,null);
  assert.equal((await call("PUT",trPath + "/ballot",{response:{option:"o1"}},member)).statusCode,403);
  const pending = data(await call("GET",base + "?pending=1&format=direction",undefined,owner));
  assert.deepEqual(pending.deliberations.map((item:any) => item.id),[tId]);
  assert.equal((await call("PATCH",trPath,{closesAt:new Date(Date.now()+172_800_000).toISOString()},member,{"if-match":`"${tr.version}"`})).statusCode,403);
  const extended = data(await call("PATCH",trPath,{closesAt:new Date(Date.now()+172_800_000).toISOString()},owner,{"if-match":`"${tr.version}"`}));
  assert.ok(extended.rounds[0].closesAt > tr.closesAt);
  const moved = data(await call("POST",base+"/"+tId+"/transfer",{memberId:memberMembership},owner));
  assert.equal(moved.deliberation.createdBy,ownerMembership);
  assert.equal(moved.deliberation.managedBy,memberMembership);
  const cancelled = data(await call("POST",trPath+"/cancel",{},member));
  assert.equal(cancelled.rounds[0].cancelled,true);
  assert.ok(cancelled.deliberation.archivedAt);
  assert.equal((await call("POST",trPath+"/open",{},member)).statusCode,422);
  const archived = data(await call("GET",base+"?status=archived&q=consulta",undefined,member));
  assert.equal(archived.deliberations[0].id,tId);

  // Exercise rollback in the disposable fixture after the settings write itself.
  const beforeFailure = data(await call("GET", base + "/" + did, undefined, member));
  await dbAdmin.query(`
    CREATE FUNCTION qa_reject_plugin_change() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'QA simulated storage failure'; END $$;
    CREATE TRIGGER qa_reject_plugin_change AFTER UPDATE ON deliberation_settings
      FOR EACH ROW EXECUTE FUNCTION qa_reject_plugin_change();
  `);
  try {
    assert.equal((await call("POST", base + "/settings", { enabled: false }, owner)).statusCode, 500);
    assert.equal(data(await call("GET", base + "/plugins", undefined, owner)).enabled, true);
    assert.deepEqual(data(await call("GET", base + "/" + did, undefined, member)), beforeFailure);
    assert.equal((await call("GET", base + "/" + did, undefined, outsider)).statusCode, 404);
  } finally {
    await dbAdmin.query("DROP TRIGGER qa_reject_plugin_change ON deliberation_settings; DROP FUNCTION qa_reject_plugin_change()");
  }

  // A successful disable must never leave a concurrently opened round behind.
  const [openAttempt, disableAttempt] = await Promise.all([
    call("POST", base, { title: "Plantão", method: "POSITION", options, open: true }, member),
    call("POST", base + "/settings", { enabled: false }, owner),
  ]);
  if (openAttempt.statusCode === 201) {
    assert.equal(disableAttempt.statusCode, 409);
    const vote = data(openAttempt);
    data(await call("POST", base + "/" + vote.deliberation.id + "/rounds/" + vote.rounds[0].id + "/close", {}, owner));
    data(await call("POST", base + "/settings", { enabled: false }, owner));
  } else {
    assert.equal(openAttempt.statusCode, 403, openAttempt.body);
    assert.equal(disableAttempt.statusCode, 200, disableAttempt.body);
  }
  assert.equal(data(await call("GET", base + "/plugins", undefined, owner)).enabled, false);
  await dbAdmin.query("UPDATE members SET status='SUSPENDED' WHERE organization_id=$1 AND id=$2", [orgA.organization.id, memberMembership]);
  data(await call("POST", base + "/settings", { enabled: true }, owner));
  assert.equal(data(await call("GET", base + "/impact", undefined, owner)).count, 0);
  assert.ok([403, 404].includes((await call("GET", base + "/" + did, undefined, member)).statusCode));
  assert.deepEqual(data(await call("GET", base + "/" + did, undefined, owner)).rounds[0].result, beforeFailure.rounds[0].result);

  await app.close();
  await dbAdmin.end();
});
