import {after,test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import pg from "pg";
import type {FastifyInstance,HTTPMethods} from "fastify";
import {buildApp} from "../../server/src/app.js";
import {pool} from "../../server/src/db.js";
import {createOrgMapIntegration} from "../../server/integration/index.js";

const origin="http://notification-producers.localhost:5368";
process.env.ALLOWED_ORIGINS=origin;process.env.ORGMAP_PUBLIC_URL=origin;delete process.env.BREVO_API_KEY;
if(!/^\/orgmap_integration_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL??"postgres://invalid/").pathname))throw Error("EXCLUSIVE_NOTIFICATION_PRODUCER_DATABASE_REQUIRED");
after(()=>pool.end());
type User={cookie:string;csrf:string;accountId:string};
function ok(response:any,status=200){assert.equal(response.statusCode,status,response.body);return response.json().data;}
function call(app:FastifyInstance,user:User,method:HTTPMethods,path:string,payload?:any,version?:number,key=randomUUID()){
  return app.inject({method,url:"/api/v1"+path,payload,headers:{origin,cookie:user.cookie,"x-csrf-token":user.csrf,"idempotency-key":key,...(version===undefined?{}:{"if-match":`"${version}"`})}});
}
async function account(app:FastifyInstance,name:string):Promise<User>{
  const response=await app.inject({method:"POST",url:"/api/v1/auth/register",headers:{origin},payload:{email:`${randomUUID()}@example.test`,password:`Fixture!${randomUUID()}`,displayName:name}}),data=ok(response,201);
  return {cookie:`orgmap_session=${response.cookies.find(c=>c.name==="orgmap_session")!.value}`,csrf:data.csrfToken,accountId:data.account.id};
}
async function fixture(collaborationAgents?: import("../../server/integration/collaboration-agents.js").AgentRegistrations,fluxer?: import("../../server/modules/collaboration/fluxer-bridge.js").FluxerBridge){
  const directory=await mkdtemp(join(tmpdir(),"orgmap-notification-producers-"));
  const app=await buildApp([createOrgMapIntegration({blobsDirectory:directory,collaborationAgents,fluxer})],{migrationMaxPrefix:999});
  const admin=new pg.Pool({connectionString:process.env.MIGRATION_DATABASE_URL!});
  await app.ready();
  const owner=await account(app,"Responsável"),person=await account(app,"Pessoa avisada"),other=await account(app,"Outra pessoa");
  const org=ok(await call(app,owner,"POST","/organizations",{name:"Notificações de domínio"}),201),base=`/organizations/${org.organization.id}`;
  const member=ok(await call(app,owner,"POST",base+"/members",{accountId:person.accountId}),201).membership;
  const otherMember=ok(await call(app,owner,"POST",base+"/members",{accountId:other.accountId}),201).membership;
  const settings=ok(await call(app,owner,"GET",base+"/administration/settings"));settings.settings.modules.goals=true;
  ok(await call(app,owner,"PUT",base+"/administration/settings",{settings:settings.settings},settings.version));
  async function deliveries(event:string,resourceId?:string){return (await admin.query("SELECT * FROM platform_deliveries WHERE organization_id=$1 AND event=$2 AND ($3::uuid IS NULL OR resource_id=$3) ORDER BY resource_id,recipient_id,channel",[org.organization.id,event,resourceId??null])).rows;}
  async function follow(user:User,type:string,resourceId:string){ok(await call(app,user,"POST",`${base}/platform/resources/${type}/${resourceId}/follow`,{enabled:true}));}
  return {app,admin,owner,person,other,org,base,member,otherMember,deliveries,follow,close:async()=>{await app.close();await admin.end();await rm(directory,{recursive:true,force:true});}};
}

test("Work emits resolved task assignments and real project updates once; no-op, replay and rollback do not add notices",async()=>{
  const f=await fixture();
  try{
    const project=ok(await call(f.app,f.owner,"POST",f.base+"/work/projects",{title:"Entregar uma melhoria",visibility:"PUBLIC"}),201).project;
    const task=ok(await call(f.app,f.owner,"POST",f.base+"/work/tasks",{title:"Revisar acessibilidade",projectId:project.id}),201).task;
    const role=ok(await call(f.app,f.owner,"POST",f.base+"/roles",{name:"Revisão",circleId:f.org.rootCircle.id,mode:"DIRECT"}),201).role;
    ok(await call(f.app,f.owner,"POST",`${f.base}/roles/${role.id}/occupancies`,{memberId:f.member.id,kind:"DIRECT"}),201);
    const assignment={principals:[{kind:"ROLE",roleId:role.id},{kind:"MEMBER",memberId:f.otherMember.id}]},key=randomUUID();
    const assigned=ok(await call(f.app,f.owner,"POST",`${f.base}/work/tasks/${task.id}/assignments`,assignment,task.version,key)).task;
    const notices=await f.deliveries("TaskAssigned",task.id);
    assert.equal(notices.length,4);assert.deepEqual([...new Set(notices.map(n=>n.recipient_id))].sort(),[f.member.id,f.otherMember.id].sort());
    ok(await call(f.app,f.owner,"POST",`${f.base}/work/tasks/${task.id}/assignments`,assignment,task.version,key));assert.equal((await f.deliveries("TaskAssigned",task.id)).length,4);
    const same=ok(await call(f.app,f.owner,"POST",`${f.base}/work/tasks/${task.id}/assignments`,assignment,assigned.version)).task;
    assert.equal((await f.deliveries("TaskAssigned",task.id)).length,4);
    const rejected=await call(f.app,f.owner,"POST",`${f.base}/work/tasks/${task.id}/assignments`,{principals:[{kind:"MEMBER",memberId:randomUUID()}]},same.version);assert.equal(rejected.statusCode,404);
    assert.equal((await f.deliveries("TaskAssigned",task.id)).length,4);
    await f.follow(f.person,"project",project.id);
    const updated=ok(await call(f.app,f.owner,"PATCH",`${f.base}/work/projects/${project.id}`,{title:"Melhoria pronta"},project.version)).project;
    assert.equal((await f.deliveries("ProjectUpdated",project.id)).length,2);
    assert.ok((await f.deliveries("ProjectUpdated",project.id)).every(row=>row.recipient_id===f.member.id));
    ok(await call(f.app,f.owner,"PATCH",`${f.base}/work/projects/${project.id}`,{title:"Melhoria pronta"},updated.version));
    assert.equal((await f.deliveries("ProjectUpdated",project.id)).length,2);
    const foreign=ok(await call(f.app,f.owner,"POST","/organizations",{name:"Organização separada"}),201);
    const forbidden=await call(f.app,f.owner,"PATCH",`/organizations/${foreign.organization.id}/work/projects/${project.id}`,{title:"Não deve mudar"},updated.version+1);assert.equal(forbidden.statusCode,404);
    assert.equal((await f.deliveries("ProjectUpdated",project.id)).length,2);
  }finally{await f.close();}
});

test("Goals assigns objective and KR, notifies followers on material edits and preserves assignments on a rejected replacement",async()=>{
  const f=await fixture();
  try{
    const period=ok(await call(f.app,f.owner,"POST",f.base+"/goal-periods",{title:"Período ativo",startsOn:"2000-01-01",endsOn:"2100-12-31"}),201);
    const goal=ok(await call(f.app,f.owner,"POST",f.base+"/goals",{title:"Melhorar a experiência",ownerType:"MEMBER",ownerId:f.org.membership.id,periodIds:[period.id],privacy:"PUBLIC"}),201);
    const createdKR=ok(await call(f.app,f.owner,"POST",`${f.base}/goals/${goal.id}/key-results`,{title:"Percurso acessível",resultType:"PERCENTAGE",initialValue:"0",targetValue:"100"},goal.version),201);
    const kr=createdKR.keyResults[0],assignments=[{memberId:f.org.membership.id,functionalRole:"LEAD"},{memberId:f.member.id,functionalRole:"CONTRIBUTOR"},{memberId:f.otherMember.id,functionalRole:"CONTRIBUTOR",keyResultId:kr.id}];
    const current=ok(await call(f.app,f.owner,"POST",`${f.base}/goals/${goal.id}/assignments`,{assignments},createdKR.version));
    assert.equal((await f.deliveries("GoalAssigned",goal.id)).length,2);
    assert.equal((await f.deliveries("KRAssigned",kr.id)).length,2);
    const noOp=ok(await call(f.app,f.owner,"POST",`${f.base}/goals/${goal.id}/assignments`,{assignments},current.version));
    assert.equal((await f.deliveries("GoalAssigned",goal.id)).length,2);assert.equal((await f.deliveries("KRAssigned",kr.id)).length,2);
    await f.follow(f.person,"goal",goal.id);
    const edited=ok(await call(f.app,f.owner,"PATCH",`${f.base}/goals/${goal.id}`,{title:"Experiência mais clara"},noOp.version));
    assert.equal((await f.deliveries("GoalUpdated",goal.id)).length,2);
    const untouched=ok(await call(f.app,f.owner,"PATCH",`${f.base}/goals/${goal.id}`,{title:"Experiência mais clara"},edited.version));
    assert.equal((await f.deliveries("GoalUpdated",goal.id)).length,2);
    const failed=await call(f.app,f.owner,"POST",`${f.base}/goals/${goal.id}/assignments`,{assignments:[assignments[0],{memberId:randomUUID(),functionalRole:"CONTRIBUTOR"}]},untouched.version);
    assert.equal(failed.statusCode,404);
    const still=ok(await call(f.app,f.owner,"GET",`${f.base}/goals/${goal.id}`));assert.equal(still.assignments.length,3);assert.equal(still.version,untouched.version);
    assert.equal((await f.deliveries("GoalAssigned",goal.id)).length,2);
  }finally{await f.close();}
});

test("Meetings batches recurring invitations, ignores denied participants and announces each publication transition once",async()=>{
  const f=await fixture();
  try{
    const created=ok(await call(f.app,f.owner,"POST",f.base+"/meeting-series",{title:"Revisão semanal",circleId:f.org.rootCircle.id,localStart:"2030-03-01T12:00",timeZone:"UTC",durationMinutes:60,recurrence:{frequency:"DAILY",count:3},sections:[{id:"agenda",title:"Pauta",kind:"AGENDA"}],participants:[{memberId:f.member.id,access:"READ"},{memberId:f.otherMember.id,access:"DENY"}],policy:{}}),201);
    assert.equal(created.occurrenceIds.length,3);
    const scheduled=await f.deliveries("MeetingScheduled");assert.equal(scheduled.length,2);assert.ok(scheduled.every(n=>n.recipient_id===f.member.id));assert.equal(new Set(scheduled.map(n=>n.resource_id)).size,1);
    const route=`${f.base}/meetings/${created.occurrenceIds[0]}`;
    const secondRoute=`${f.base}/meetings/${created.occurrenceIds[1]}`;
    const second=ok(await call(f.app,f.owner,"GET",secondRoute));
    const invited=ok(await call(f.app,f.owner,"POST",secondRoute+"/actions/participants",{scope:"THIS",participants:[{memberId:f.otherMember.id,access:"READ"}]},second.meeting.version));
    const laterInvite=(await f.deliveries("MeetingScheduled")).filter(row=>row.recipient_id===f.otherMember.id);
    assert.equal(laterInvite.length,2);assert.ok(laterInvite.every(row=>row.resource_id===created.occurrenceIds[1]));
    ok(await call(f.app,f.owner,"POST",secondRoute+"/actions/participants",{scope:"THIS",participants:[{memberId:f.otherMember.id,access:"READ"}]},invited.meeting.version));
    assert.equal((await f.deliveries("MeetingScheduled")).length,4);
    let detail=ok(await call(f.app,f.owner,"GET",route));
    const noOp=ok(await call(f.app,f.owner,"POST",route+"/actions/reschedule",{scope:"THIS",title:"Revisão semanal"},detail.meeting.version));
    assert.equal((await f.deliveries("MeetingScheduled")).length,4);
    detail=ok(await call(f.app,f.owner,"GET",route));
    detail=ok(await call(f.app,f.owner,"POST",route+"/actions/start",{},detail.meeting.version));
    const project=ok(await call(f.app,f.owner,"POST",f.base+"/work/projects",{title:"Encaminhamentos",visibility:"PUBLIC"}),201).project;
    const outcome=ok(await call(f.app,f.owner,"POST",route+"/outcomes",{kind:"TASK",title:"Preparar a próxima rodada",projectId:project.id,workLink:{kind:"MEMBER",targetId:f.member.id}},detail.meeting.version));
    assert.equal((await f.deliveries("TaskAssigned",outcome.target.id)).length,2);
    detail=ok(await call(f.app,f.owner,"GET",route));
    detail=ok(await call(f.app,f.owner,"POST",route+"/actions/close",{},detail.meeting.version));
    const published=ok(await call(f.app,f.owner,"POST",route+"/report/actions/publish",{},detail.report.version));
    const reports=await f.deliveries("ReportPublished",detail.report.id);assert.equal(reports.length,2);assert.ok(reports.every(n=>n.recipient_id===f.member.id));
    ok(await call(f.app,f.owner,"POST",route+"/report/actions/publish",{},published.report.version));
    assert.equal((await f.deliveries("ReportPublished",detail.report.id)).length,2);
    assert.equal((await call(f.app,f.other,"GET",route)).statusCode,404);
    assert.ok(noOp.changed.includes(created.occurrenceIds[0]));
  }finally{await f.close();}
});

import * as Y from "yjs";
import { createPlatformWorker } from "../../server/integration/index.js";
import { LocalSmtpTransport } from "../../server/modules/platform/smtp.js";
test("room followers receive platform mail and bell notices with current access", async (t) => {
  const sent: string[] = [];
  t.mock.method(
    LocalSmtpTransport.prototype,
    "send",
    async (input: Parameters<LocalSmtpTransport["send"]>[0]) => {
      sent.push(input.content!.text);
    },
  );
  const f = await fixture();
  try {
    const root = f.base + "/collaboration";
    const post = async (path: string, payload: any, status = 201) =>
      ok(await call(f.app, f.owner, "POST", root + path, payload), status);
    await post("/settings", { enabled: ["chat", "pages", "boards"] }, 200);
    const worker = await createPlatformWorker();
    const drain = async () => {
      for (let i = 0; i < 9; i++)
        await worker.runDelivery(f.org.organization.id, f.member.id);
    };
    const create = async (kind: string, personal = false) =>
      (await post("/rooms", { kind, personal, title: "Oficina " + kind })).id;
    const page = await create("page"),
      board = await create("board");
    const privatePage = await create("page", true);
    const followPath = (id: string) =>
      f.base + "/platform/resources/collaboration-room/" + id + "/follow";
    assert.equal(
      (
        await call(f.app, f.person, "POST", followPath(privatePage), {
          enabled: true,
        })
      ).statusCode,
      403,
    );
    const doc = new Y.Doc(),
      paragraph = new Y.XmlElement("paragraph"),
      canvas = new Y.Doc();
    doc.getXmlFragment("default").push([paragraph]);
    paragraph.push([new Y.XmlText("Texto confidencial")]);
    canvas.getMap("cards").set(
      randomUUID(),
      new Y.Map<unknown>([
        ["x", 20],
        ["y", 40],
        ["pageId", page],
      ]),
    );
    const update = (d: Y.Doc) => ({
      update: Buffer.from(Y.encodeStateAsUpdate(d)).toString("base64"),
    });
    for (const [id, event, payload] of [
      [page, "KnowledgePageUpdated", update(doc)],
      [board, "BoardUpdated", update(canvas)],
    ] as const) {
      await f.follow(f.person, "collaboration-room", id);
      await f.follow(f.owner, "collaboration-room", id);
      const path = "/rooms/" + id + "/updates";
      await post(path, payload);
      await post(path, payload);
      const rows = await f.deliveries(event, id);
      assert.deepEqual(rows.map((x) => x.channel).sort(), ["EMAIL", "IN_APP"]);
      assert(rows.every((x) => x.recipient_id === f.member.id));
    }
    await post("/settings", { enabled: ["pages", "chat"] }, 200);
    await drain();
    assert.equal(sent.length, 1);
    assert(sent[0].includes("/knowledge/" + page));
    assert(!sent[0].includes("Texto confidencial"));
    for (const [event, id] of [
      ["BoardUpdated", board],
      ["KnowledgePageUpdated", page],
    ]) {
      assert(
        (await f.deliveries(event, id)).every(
          (x) => x.state === (id === page ? "DELIVERED" : "SUPPRESSED"),
        ),
      );
    }

    await post("/settings", { enabled: ["pages", "boards", "chat"] }, 200);
    const secondBoard = await create("board");
    await f.follow(f.person, "collaboration-room", secondBoard);
    await post("/rooms/" + secondBoard + "/updates", update(canvas));
    const prefPath = f.base + "/platform/preferences";
    const prefs = ok(await call(f.app, f.person, "GET", prefPath));
    ok(await call(f.app, f.person, "POST", prefPath,
      { event: "BoardUpdated", channel: "EMAIL", enabled: false }, prefs.version));
    await drain();
    assert.equal(sent.length, 1);
    assert(sent.every((text) => !text.includes("Texto confidencial")));
    assert.deepEqual((await f.deliveries("BoardUpdated", secondBoard)).map((r) => [r.channel, r.state]).sort(), [
      ["EMAIL", "SUPPRESSED"], ["IN_APP", "DELIVERED"],
    ]);
  } finally {
    await f.close();
  }
});
import { isolatedAgentFixture } from "./isolated-agent-fixture.js";
test("circle journey keeps links, reviews and notifications through lock, replay and revocation", async (t) => {
  const gateway = isolatedAgentFixture();
  gateway.release();
  const f = await fixture(gateway.directory);
  const mail: string[] = [];
  t.mock.method(
    LocalSmtpTransport.prototype,
    "send",
    async (input: Parameters<LocalSmtpTransport["send"]>[0]) => {
      mail.push(input.content!.text);
    },
  );
  try {
    const { app, owner, person, base, member, org } = f;
    const root = base + "/collaboration",
      room = root + "/rooms/",
      circleId = org.rootCircle.id;
    const put = async (path: string, data: any, status = 200) =>
      ok(await call(app, owner, "POST", path, data), status);
    const read = async (path: string) =>
      ok(await call(app, person, "GET", path));
    const create = async (kind: string) =>
      (
        await put(
          root + "/rooms",
          { title: "Oficina " + kind, kind, circleId },
          201,
        )
      ).id;
    await put(
      base + "/circles/" + circleId + "/memberships",
      { memberId: member.id, startsAt: "2026-01-01T00:00:00Z" },
      201,
    );
    await put(root + "/settings", { enabled: ["pages", "boards", "chat"] });
    const channel = await historicalChannel(f, "Oficina channel", circleId),
      page = await create("page"),
      board = await create("board");
    for (const id of [page, board])
      await f.follow(person, "collaboration-room", id);
    const msg = await historicalMessage(f, channel, "Pergunta original reservada");
    const capture = room + channel + "/message-page",
      payload = { pageId: page, messages: [msg.id] };
    await put(room + page + "/lock", { locked: true });
    assert.equal(
      (await call(app, owner, "POST", capture, payload)).statusCode,
      403,
    );
    assert.equal((await read(room + page)).updates.length, 0);
    assert.equal((await f.deliveries("KnowledgePageUpdated", page)).length, 0);
    await put(room + page + "/lock", { locked: false });
    assert.equal((await put(capture, payload, 201)).added, 1);
    assert.equal((await put(capture, payload, 201)).added, 0);
    assert.equal((await f.deliveries("KnowledgePageUpdated", page)).length, 2);
    const doc = new Y.Doc(),
      cardId = randomUUID();
    doc.getMap("cards").set(
      cardId,
      new Y.Map<unknown>([
        ["x", 14],
        ["y", 25],
        ["pageId", page],
      ]),
    );
    const packet = {
      update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
    };
    await put(room + board + "/updates", packet, 201);
    const sources = async (id: string) =>
      (await read(room + id + "/backlinks")).sources.map(
        (s: { id: string }) => s.id,
      );
    assert.deepEqual(await sources(channel), [page]);
    assert.deepEqual(await sources(page), [board]);
    await put(room + page + "/rename", { title: "Decisões da oficina" });
    assert.deepEqual(await sources(page), [board]);
    await put(room + board + "/archive", { archived: true });
    assert.deepEqual(await sources(page), []);
    assert.equal(
      (await call(app, person, "POST", room + board + "/updates", packet))
        .statusCode,
      404,
    );
    const worker = await createPlatformWorker();
    const drain = async () => {
      for (let i = 0; i < 6; i++)
        await worker.runDelivery(org.organization.id, member.id);
    };
    await drain();
    assert.equal(mail.length, 2);
    assert.equal(
      mail.filter((text) => text.includes("/circles/" + circleId)).length,
      1,
    );
    assert.equal(
      mail.filter(
        (text) =>
          text.includes("/knowledge/" + page) &&
          text.includes("Decisões da oficina"),
      ).length,
      1,
    );
    assert(
      mail.every(
        (text) =>
          !text.includes("Pergunta original reservada") &&
          !text.includes("/boards/" + board),
      ),
    );
    assert(
      (await f.deliveries("BoardUpdated", board)).every(
        (x) => x.state === "SUPPRESSED",
      ),
    );
    await put(room + board + "/archive", { archived: false });
    assert.deepEqual(await sources(page), [board]);
    await f.follow(f.other, "collaboration-room", page);
    const jobs = room + page + "/agent-jobs";
    const instruction = "Organize apenas as perguntas da oficina";
    const task = await put(jobs, { agentId: "oa_facilita", instruction }, 201),
      job = jobs + "/" + task.id;
    for (const run of [{}, { onlyPending: true }, {}, { onlyPending: true }])
      await put(job + "/advance", run);
    assert.deepEqual(gateway.sent, [instruction]);
    const approved = "Facilitação da oficina";
    assert.equal(
      (
        await call(app, person, "POST", job + "/apply", {
          reviewedText: approved,
        })
      ).statusCode,
      404,
    );
    const thirdPartyNotices = async () =>
      (await f.deliveries("KnowledgePageUpdated", page)).filter(
        (row) => row.recipient_id === f.otherMember.id,
      );
    assert.equal((await thirdPartyNotices()).length, 0);
    await put(job + "/apply", { reviewedText: approved });
    assert.deepEqual(
      (await thirdPartyNotices()).map((row) => row.channel).sort(),
      ["EMAIL", "IN_APP"],
    );
    const after = new Y.Doc();
    for (const update of (await read(room + page)).updates)
      Y.applyUpdate(after, Buffer.from(update, "base64"));
    const content = after.getXmlFragment("default").toString();
    assert(content.includes(msg.id) && content.includes(approved));
    const proposal = await put(
      base + "/proposals",
      {
        title: approved,
        kind: "GOVERNANCE",
        circleId,
        payload: {
          changes: [
            {
              kind: "CREATE",
              entityId: randomUUID(),
              entityKind: "ROLE",
              parentCircleId: circleId,
              name: approved,
              purpose: "Cuidar do processo",
            },
          ],
        },
      },
      201,
    );
    ok(
      await call(
        app,
        owner,
        "POST",
        base + "/proposals/" + proposal.id + "/actions/submit",
        {},
        proposal.version,
      ),
    );
    await drain();
    assert(
      mail.some((text) => text.includes("/structure/proposals/" + proposal.id)),
    );
    assert.deepEqual(await sources(channel), [page]);
    assert.deepEqual(await sources(page), [board]);
  } finally {
    await f.close();
  }
});
test("native drawing merges concurrent changes without touching classic boards and checks access before replay", async () => {
  const f = await fixture();
  try {
    const { app, owner, person, base } = f;
    const root = base + "/collaboration",
      rooms = root + "/rooms/";
    ok(
      await call(app, owner, "POST", root + "/settings", {
        enabled: ["boards", "pages"],
      }),
    );
    const create = async (kind: string, personal = false) =>
      ok(
        await call(app, owner, "POST", root + "/rooms", {
          title: "Teste " + kind + randomUUID(),
          kind,
          personal,
        }),
        201,
      ).id;
    const board = await create("board"),
      room = rooms + board,
      url = room + "/drawing";

    const read = async () => ok(await call(app, person, "GET", url));
    assert.deepEqual(await read(), { revision: "0", snapshot: null });
    assert.equal(
      (
        await call(
          app,
          person,
          "GET",
          rooms + (await create("page")) + "/drawing",
        )
      ).statusCode,
      422,
    );
    assert.equal(
      (
        await call(
          app,
          person,
          "GET",
          rooms + (await create("board", true)) + "/drawing",
        )
      ).statusCode,
      404,
    );
    const encode = (doc: Y.Doc, against?: Y.Doc) =>
      Buffer.from(
        Y.encodeStateAsUpdate(
          doc,
          against ? Y.encodeStateVector(against) : undefined,
        ),
      ).toString("base64");
    const draw = (doc: Y.Doc, id: string) =>
      doc
        .getMap("elements")
        .set(id, { id, type: "rect", x: 1, y: 2, w: 3, h: 4 });
    const classic = new Y.Doc();
    const pageId = await create("page");
    classic.getMap("cards").set(
      randomUUID(),
      new Y.Map<unknown>([
        ["x", 20],
        ["y", 40],
        ["pageId", pageId],
      ]),
    );
    ok(await call(app, owner, "POST", room + "/updates", { update: encode(classic) }), 201);
    const readClassic = async () => ok(await call(app, person, "GET", room));
    const original = await readClassic();
    assert.equal(original.updates.length, 1);
    await f.follow(person, "collaboration-room", board);
    const bad = new Y.Doc();
    bad.getMap("elements").set("a", { id: "a", type: "rect" });
    const secret = new Y.Doc();
    secret.getMap("private").set("x", 1);
    for (const update of ["!", encode(bad), encode(secret)])
      assert.equal(
        (await call(app, owner, "POST", url, { revision: "0", sourceRevision: original.revision, update }))
          .statusCode,
        422,
      );
    const seed = new Y.Doc();
    draw(seed, "a");
    assert.equal(
      (await call(app, owner, "POST", url, { revision: "0", update: encode(seed) })).statusCode,
      428,
    );
    const key = randomUUID(),
      first = () =>
        call(
          app,
          owner,
          "POST",
          url,
          { revision: "0", sourceRevision: original.revision, update: encode(seed) },
          undefined,
          key,
        );
    assert.deepEqual(ok(await first(), 201), { revision: "1" });
    assert.deepEqual(ok(await first(), 201), { revision: "1" });
    assert.deepEqual(ok(await call(app, person, "GET", url + "?since=1")), {
      revision: "1",
      unchanged: true,
    });
    const load = async () => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, Buffer.from((await read()).snapshot, "base64"));
      return doc;
    };
    const left = await load(),
      right = await load();
    draw(left, "b");
    draw(right, "c");
    assert.deepEqual(
      ok(
        await call(app, owner, "POST", url, {
          revision: "1",
          update: encode(left, seed),
        }),
        201,
      ),
      { revision: "2" },
    );
    assert.equal(
      (
        await call(app, person, "POST", url, {
          revision: "1",
          update: encode(right, seed),
        })
      ).statusCode,
      409,
    );
    const remote = await load();
    Y.applyUpdate(right, Y.encodeStateAsUpdate(remote));
    assert.deepEqual(
      ok(
        await call(app, person, "POST", url, {
          revision: "2",
          update: encode(right, remote),
        }),
        201,
      ),
      { revision: "3" },
    );
    const inspect = async () =>
      assert.deepEqual([...(await load()).getMap("elements").keys()].sort(), [
        "a",
        "b",
        "c",
      ]);
    await inspect();
    assert.deepEqual(
      ok(
        await call(app, owner, "POST", url, {
          revision: "3",
          update: encode(right),
        }),
        201,
      ),
      { revision: "3" },
    );
    assert.deepEqual(await readClassic(), original);
    assert.deepEqual(
      (await f.deliveries("BoardUpdated", board)).map((x) => x.channel).sort(),
      ["EMAIL", "IN_APP"],
    );
    const archive = async (archived: boolean) =>
      ok(await call(app, owner, "POST", room + "/archive", { archived }));
    await archive(true);
    assert.equal(
      (await call(app, person, "GET", url + "?since=3")).statusCode,
      404,
    );
    assert.equal((await first()).statusCode, 404);
    await archive(false);
    assert.deepEqual(await readClassic(), original);
    await inspect();
    ok(
      await call(app, owner, "POST", root + "/settings", {
        enabled: ["pages"],
      }),
    );
    assert.equal((await call(app, person, "GET", url)).statusCode, 403);
  } finally {
    await f.close();
  }
});
test("each plugin can be switched independently without erasing sources or revoking a separately published copy", async () => {
  const f = await fixture();
  try {
    const { app, owner, person, base } = f;
    const root = base + "/collaboration",
      rooms = root + "/rooms/";
    const post = async (
      path: string,
      value: object,
      expected = 200,
      version?: number,
    ) => ok(await call(app, owner, "POST", path, value, version), expected);
    const get = async (path: string) =>
      ok(await call(app, person, "GET", path));
    const plugins = ["chat", "pages", "boards"];
    await post(root + "/settings", { enabled: plugins });
    const ids: string[] = [];
    ids.push(await historicalChannel(f, "Oficina channel"));
    for (const kind of ["page", "board"])
      ids.push((await post(root + "/rooms", { kind, title: "Oficina " + kind }, 201)).id);
    const [channel, page, board] = ids;
    const msg = await historicalMessage(f, channel, "Pergunta interna");
    await post(
      rooms + channel + "/message-page",
      { messages: [msg.id], pageId: page },
      201,
    );
    const canvas = new Y.Doc();
    canvas.getMap("cards").set(
      randomUUID(),
      new Y.Map<unknown>([
        ["x", 20],
        ["y", 50],
        ["pageId", page],
      ]),
    );
    const packet = {
      update: Buffer.from(Y.encodeStateAsUpdate(canvas)).toString("base64"),
    };
    await post(rooms + board + "/updates", packet, 201);
    const original = await Promise.all(ids.map((id) => get(rooms + id)));
    const publicPages = base + "/administration/pages";
    const draft = await call(app, owner, "POST", publicPages, {
      value: {
        title: "Oficina aberta",
        slug: "oficina",
        sections: [{ heading: "Guia", text: "Versão aprovada", link: null }],
      },
    });
    assert([200, 201].includes(draft.statusCode));
    const target = publicPages + "/" + draft.json().data.id;
    const preview = await post(target + "/preview", {}, 200, 1);
    const published = await post(
      target + "/publish",
      { approvedRevision: preview.revision },
      200,
      1,
    );
    let previous = 7;
    for (const mask of [6, 4, 5, 1, 0, 2, 3, 7]) {
      const enabled = (index: number) => Boolean(mask & (1 << index));
      const changed = Math.log2(previous ^ mask);
      await post(root + "/settings", {
        plugin: plugins[changed],
        active: enabled(changed),
      });
      previous = mask;
      const catalog = await get(root);
      assert.deepEqual(
        catalog.rooms.map((row: { id: string }) => row.id).sort(),
        ids.filter((_, i) => enabled(i)).sort(),
      );
      for (const [i, id] of ids.entries()) {
        const path = rooms + id;
        if (enabled(i)) {
          const detail = await get(path);
          if (!i) assert.equal(detail.messages[0].id, msg.id);
          else assert.deepEqual(detail.updates, original[i].updates);
        } else {
          const read = await call(app, person, "GET", path);
          const responses = [read];
          if (i) responses.push(await call(app, person, "POST", path + "/updates", packet));
          for (const response of responses) {
            assert.equal(response.statusCode, 403);
            assert.equal(response.json().error.code, "MODULE_DISABLED");
          }
        }
      }
      if (mask === 4) {
        const anonymous = await app.inject({ url: published.apiUrl });
        assert.equal(anonymous.statusCode, 200);
        assert.equal(anonymous.json().data.sections[0].text, "Versão aprovada");
        await post(target + "/unpublish", {}, 200, 2);
      }
    }
    assert.equal((await app.inject({ url: published.apiUrl })).statusCode, 404);
    for (const [id, source] of [
      [page, board],
      [channel, page],
    ])
      assert.deepEqual(
        (await get(rooms + id + "/backlinks")).sources.map(
          (row: { id: string }) => row.id,
        ),
        [source],
      );
    assert.equal(
      (
        await call(app, person, "POST", root + "/settings", {
          plugin: "pages",
          active: false,
        })
      ).statusCode,
      403,
    );
  } finally {
    await f.close();
  }
});

test("global room search scopes titles before filtering and follows live plugin settings", async () => {
  const f = await fixture();
  try {
    const { app, owner, person, base } = f;
    const root = base + "/collaboration";
    const enable = async (enabled: string[]) =>
      ok(await call(app, owner, "POST", root + "/settings", { enabled }));
    const create = async (kind: string, personal = false) =>
      ok(await call(app, owner, "POST", root + "/rooms",
        { kind, personal, title: "Encontro " + kind + (personal ? " pessoal" : "") }), 201).id;
    await enable(["chat", "boards", "pages"]);
    const page = await create("page"), board = await create("board"), channel = await historicalChannel(f, "Encontro channel");
    const ownPage = await create("page", true), ownBoard = await create("board", true);
    const search = async (who: typeof person, q = "enCONTRO", type = "") => {
      const params = new URLSearchParams({ q, type });
      const result = ok(await call(app, who, "GET", base + "/platform/search?" + params));
      return result.items.map((row: {id: string}) => row.id).sort();
    };
    const catalog = async (who: typeof person) =>
      ok(await call(app, who, "GET", root)).rooms as Array<{id: string; createdAt?: string; pageEditedAt?: string}>;
    const initial = await catalog(person);
    const created = initial.find(r => r.id === page)!;
    assert(Number.isFinite(Date.parse(created.createdAt!)));
    assert.equal(created.pageEditedAt, undefined);
    assert(!initial.some(r => r.id === ownPage));
    const doc = new Y.Doc();
    doc.getXmlFragment("default").push([new Y.XmlElement("paragraph")]);
    ok(await call(app, owner, "POST", root + "/rooms/" + page + "/updates",
      {update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64")}), 201);
    const history = ok(await call(app, person, "GET", root + "/rooms/" + page + "/versions"));
    const after = await catalog(person);
    assert.equal(after.find(r => r.id === page)?.pageEditedAt, history.at);
    assert(Date.parse(history.at) >= Date.parse(created.createdAt!));
    assert(!after.some(r => r.id !== page && r.pageEditedAt));
    assert.equal((await catalog(owner)).find(r => r.id === page)?.pageEditedAt, history.at);
    const personalHits = ok(await call(app, owner, "GET", base + "/platform/search?q=Encontro"));
    assert.deepEqual(personalHits.items.filter((x: {personal?: boolean}) => x.personal)
      .map((x: {id: string}) => x.id).sort(), [ownPage, ownBoard].sort());
    assert.deepEqual(await search(person), [page, board, channel].sort());
    assert.deepEqual(await search(owner), [page, board, channel, ownPage, ownBoard].sort());
    assert.deepEqual(await search(person, "Encontro", "workspace-board"), [board]);
    assert.deepEqual(await search(person, "%", "knowledge-page"), []);
    assert.deepEqual(await search(person, "pessoal"), []);
    await enable(["chat", "pages"]);
    assert.deepEqual(await search(owner), [page, channel, ownPage].sort());
    ok(await call(app, owner, "POST", root + "/rooms/" + channel + "/archive", { archived: true }));
    assert.deepEqual(await search(person), [page]);
    assert.deepEqual(await search(owner), [page, ownPage].sort());
    await enable([]);
    assert.deepEqual(await search(owner), []);
  } finally {
    await f.close();
  }
});

test("drawing history restores as a mergeable revision, isolates private boards and fences replay",async()=>{
 const f=await fixture();
 try{
 const {app,owner,person,base}=f;
 const root=base+"/collaboration";
 const enable=async(enabled:string[])=>ok(await call(app,owner,"POST",root+"/settings",{enabled}));
 await enable(["boards"]);
 const create=async(personal=false)=>root+"/rooms/"+ok(await call(app,owner,"POST",root+"/rooms",{title:"Histórico "+randomUUID(),kind:"board",personal}),201).id+"/drawing";
 const url=await create(),history=url+"/history",priv=await create(true);
 const get=async(path:string,as=owner)=>ok(await call(app,as,"GET",path));
 assert.deepEqual(await get(history),{revision:"0",canRestore:true,items:[]});
 assert.equal((await call(app,person,"GET",priv+"/history")).statusCode,404);
 const doc=new Y.Doc(),elements=doc.getMap("elements");
 const add=(id:string)=>elements.set(id,{id,type:"rect",x:1,y:2,w:3,h:4});
 const save=async(revision:string,as=owner,path=url)=>ok(await call(app,as,"POST",path,{revision,update:Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64")}),201).revision;
 add("one");assert.equal(await save("0"),"1");await save("0",owner,priv);
 add("two");assert.equal(await save("1",person),"2");await save("1",owner,priv);
 assert.equal((await call(app,person,"GET",priv+"/history/1")).statusCode,404);
 const list=await get(history,person);
 assert.equal(list.canRestore,false);assert.equal(list.items.length,1);assert.equal(list.items[0].revision,"1");
 assert(list.items[0].authorId);assert(Number.isFinite(Date.parse(list.items[0].at)));assert(!("snapshot" in list.items[0]));
 const load=async(path:string,into=new Y.Doc())=>{
 const result=await get(path,person);
 Y.applyUpdate(into,Buffer.from(result.snapshot,"base64"));return [...into.getMap("elements").keys()].sort()
 };
 assert.deepEqual(await load(history+"/1"),["one"]);
 const target=history+"/1/restore",key=randomUUID();
 const restore=()=>call(app,owner,"POST",target,{revision:"2"},undefined,key);
 assert.equal((await call(app,person,"POST",target,{revision:"2"})).statusCode,403);
 assert.equal((await call(app,owner,"POST",target,{revision:"1"})).statusCode,409);
 assert.equal(ok(await restore(),201).revision,"3");
 assert.equal(ok(await restore(),201).revision,"3");
 assert.deepEqual(await load(url),["one"]);
 assert.deepEqual(await load(url,doc),["one"]);
 assert.deepEqual(await load(history+"/2"),["one","two"]);
 assert.equal((await get(history)).items[0].authorId,f.member.id);
 assert.equal(ok(await call(app,owner,"POST",history+"/2/restore",{revision:"3"}),201).revision,"4");
 assert.deepEqual(await load(url,doc),["one","two"]);
 for(let i=4;i<14;i++){add(String(i));assert.equal(await save(String(i)),String(i+1))}
 assert.deepEqual((await get(history)).items.map((x:{revision:string})=>x.revision),["13","12","11","10","9","8","7","6"]);
 assert.equal((await call(app,person,"GET",history+"/5")).statusCode,404);
 assert.equal((await call(app,person,"GET",history+"/06")).statusCode,400);
 await enable([]);
 assert.equal((await restore()).statusCode,403);
 assert.equal((await call(app,owner,"GET",history)).statusCode,403);
 await enable(["boards"]);
 assert.equal((await get(history)).revision,"14");
 }finally{await f.close()}
});

async function historicalChannel(f: Awaited<ReturnType<typeof fixture>>, title: string, circleId?: string) {
 const roomId = randomUUID();
 await f.admin.query("INSERT INTO collaboration_rooms (organization_id,id,kind,title,circle_id) VALUES ($1,$2,'channel',$3,$4)", [f.org.organization.id, roomId, title, circleId ?? null]);
 return roomId;
}

async function historicalMessage(f: Awaited<ReturnType<typeof fixture>>, roomId: string, text: string) {
 const id = randomUUID();
 await f.admin.query("INSERT INTO collaboration_messages (organization_id,room_id,id,author_id,text) VALUES ($1,$2,$3,$4,$5)", [f.org.organization.id,roomId,id,f.org.membership.id,text]);
 return {id};
}

test("Fluxer source uses native subscriptions, resumes atomically and suppresses revoked bindings",async t=>{
 const sent:string[]=[];
 t.mock.method(LocalSmtpTransport.prototype,"send",async(input:Parameters<LocalSmtpTransport["send"]>[0])=>{sent.push(input.content!.text)});
 let allowed=true,broken=false;
 const subject="1000000000000001",channelId="1000000000000002",author="1000000000000003";
 const messages:{id:string;channelId:string;author:string;mentions:string[]}[]=[];
 const add=(mentioned=false,own=false)=>messages.push({id:String(1000000000001000+messages.length),channelId,author:own?subject:author,mentions:mentioned?[subject]:[]});
 const bridge:import("../../server/modules/collaboration/fluxer-bridge.js").FluxerBridge={
 routes:"",
 identity:()=>({subject,port:{
 canReadChannel:async()=>allowed,
 readMessages:async(_binding,after)=>{
 if(broken)throw Error("upstream unavailable");
 return messages.filter(m=>!after||m.id>after).slice(0,50).reverse();
 }
 }})};
 const f=await fixture(undefined,bridge);
 try{
 const {app,owner,person,base,member,org}=f, organizationId=org.organization.id;
 const root=base+"/collaboration";
 ok(await call(app,owner,"POST",root+"/settings",{enabled:["chat"]}));
 const room=await historicalChannel(f,"Oficina Fluxer");
 bridge.routes=JSON.stringify({org:organizationId,guild:"1000000000000004",members:[member.id],channels:{[room]:channelId}});
 // Even the owner cannot start a parallel local chat after cutover.
 for (const [path, payload] of [
   ["/rooms", {kind:"channel", title:"Outro canal"}],
   ["/rooms", {kind:"dm", title:"Conversa", peerId:member.id}],
 ] as const) {
   assert.equal((await call(app,owner,"POST",root+path,payload)).statusCode,403);
 }
 assert.equal((await call(app,owner,"POST",root+"/rooms/"+room+"/messages",{text:"Mensagem fora do Fluxer"})).statusCode,404);
 assert.ok([403,422].includes((await call(app,owner,"POST",root+"/rooms/"+room+"/assistants",{assistantId:"relator"})).statusCode));
 const worker=await createPlatformWorker({fluxer:bridge});
 const sync=()=>worker.runFluxerChannel(organizationId,member.id,room);
 const drain=async()=>{for(let i=0;i<6;i++)await worker.runDelivery(organizationId,member.id)};
 const notices=async(user=person)=>ok(await call(app,user,"GET",base+"/platform/notifications")).items.filter((x:any)=>x.resourceType==="fluxer-channel");
 const rows=async()=>(await f.deliveries("ChannelMessagePosted")).filter(x=>x.resource_type==="fluxer-channel");
 add(true);await sync();assert.equal((await rows()).length,0);
 add();add(true,true);await sync();assert.equal((await rows()).length,0);
 add(true);broken=true;await assert.rejects(sync(),/upstream unavailable/);broken=false;
 await sync();await sync();
 assert.equal((await rows()).length,2);
 await drain();assert.equal(sent.length,1);assert.equal((await notices()).length,1);
 assert.equal((await notices(f.other)).length,0);
 const first=(await notices())[0];
 assert.equal(first.resourceTitle,"Oficina Fluxer");
 assert(first.presentation.destination.startsWith("/channels/"+room+"?"));
 assert(!JSON.stringify(first).includes(subject));assert(!sent[0].includes(subject));
 await f.follow(person,"collaboration-room",room);
 await sync();add();await sync();await sync();
 assert.equal((await rows()).length,4);
 allowed=false;
 await drain();
 assert.equal(sent.length,1);
 assert.equal((await notices()).length,0);
 assert.equal((await rows()).filter(x=>x.state==="SUPPRESSED").length,2);
 await assert.rejects(sync());
 allowed=true;
 bridge.routes=bridge.routes.replace(channelId,"1000000000000005");
 assert.equal((await notices()).length,0);
 messages.length=0;await sync();
 bridge.routes=bridge.routes.replace("1000000000000005",channelId);
 await sync();assert.equal((await notices()).length,0);
 assert.equal(sent.length,1);
 }finally{await f.close()}
});


test("TRA-03 routes Fluxer mentions, page comments and Freero changes through preferences and current access", async t => {
  const sent: Parameters<LocalSmtpTransport["send"]>[0][] = [];
  t.mock.method(LocalSmtpTransport.prototype, "send", async (input: typeof sent[number]) => { sent.push(input); });
  const channelId = "1000000000000002";
  const subjects = new Map<string, string>();
  const messages: import("../../server/modules/collaboration/fluxer-events.js").FluxerMessageRef[] = [];
  let fluxerReadable = true;
  const bridge: import("../../server/modules/collaboration/fluxer-bridge.js").FluxerBridge = {
    routes: "",
    identity: (_org, _account, memberId) => {
      const subject = subjects.get(memberId);
      if (!subject) return;
      return { subject, port: {
        canReadChannel: async () => fluxerReadable,
        readMessages: async (_binding, after) => messages.filter(m => !after || m.id > after).reverse(),
      } };
    },
  };
  const f = await fixture(undefined, bridge);
  try {
    const { app, owner, person, other, base, member, otherMember, org } = f;
    const orgId = org.organization.id;
    const root = base + "/collaboration";
    const post = async (path: string, payload: object, status = 201, key?: ReturnType<typeof randomUUID>) =>
      ok(await call(app, owner, "POST", root + path, payload, undefined, key), status);
    await post("/settings", { enabled: ["chat", "pages", "boards"] }, 200);
    const room = async (kind: string, title: string) => (await post("/rooms", { kind, title })).id as string;
    const channel = await historicalChannel(f, "Canal de Planejamento");
    const page = await room("page", "Página de Acordos");
    const board = await room("board", "Quadro Freero");
    const boardToRevoke = await room("board", "Quadro Freero restrito");
    const actorId = org.membership.id;
    subjects.set(actorId, "1000000000000003");
    subjects.set(member.id, "1000000000000001");
    subjects.set(otherMember.id, "1000000000000005");
    bridge.routes = JSON.stringify({ org: orgId, guild: "1000000000000004", members: [...subjects.keys()], channels: { [channel]: channelId } });
    const worker = await createPlatformWorker({ fluxer: bridge });
    const sync = async () => {
      for (const recipientId of subjects.keys()) await worker.runFluxerChannel(orgId, recipientId, channel);
    };
    const drain = async () => {
      for (const recipientId of subjects.keys())
        for (let i = 0; i < 9; i++) await worker.runDelivery(orgId, recipientId);
    };
    const addMention = () => {
      const id = String(1000000000001000 + messages.length);
      messages.push({ id, channelId, author: subjects.get(actorId)!, mentions: [...subjects.values()] });
      return id;
    };
    const pageDoc = new Y.Doc();
    const canvas = new Y.Doc();
    const encode = (y: Y.Doc) => ({ update: Buffer.from(Y.encodeStateAsUpdate(y)).toString("base64") });
    const comment = async (...texts: string[]) => {
      const ids = texts.map(text => {
        const id = randomUUID();
        pageDoc.getMap("pageReviews").set(id, JSON.stringify({
          author: actorId, time: Date.now(), kind: "comment", thread: id, text, quote: "", start: "", end: "",
        }));
        return id;
      });
      const payload = encode(pageDoc);
      const path = "/rooms/" + page + "/updates";
      const key = randomUUID();
      const first = await post(path, payload, 201, key);
      assert.deepEqual(await post(path, payload, 201, key), first);
      await post(path, payload); // A CRDT replay with a fresh command id must also be harmless.
      return ids;
    };
    canvas.getMap("elements").set("tra03", { id: "tra03", type: "rect", x: 20, y: 40, w: 60, h: 80 });
    const draw = async (id: string) => {
      const path = "/rooms/" + id + "/drawing";
      const payload = { ...encode(canvas), revision: "0" };
      const key = randomUUID();
      assert.deepEqual(await post(path, payload, 201, key), { revision: "1" });
      assert.deepEqual(await post(path, payload, 201, key), { revision: "1" });
    };
    const eventNames = ["ChannelMessagePosted", "KnowledgePageUpdated", "BoardUpdated"] as const;
    const prefPath = base + "/platform/preferences";
    for (const event of eventNames) {
      const prefs = ok(await call(app, other, "GET", prefPath));
      ok(await call(app, other, "POST", prefPath, { event, channel: "EMAIL", enabled: false }, prefs.version));
    }
    for (const id of [page, board, boardToRevoke])
      for (const user of [owner, person, other]) await f.follow(user, "collaboration-room", id);
    addMention();
    await sync();
    const firstMessage = addMention();
    await sync();
    await sync();
    const firstComments = await comment("Comentário sintético reservado", "Outro comentário no mesmo lote");
    await draw(board);
    await drain();
    await drain();
    const notices = async (user: User) => ok(await call(app, user, "GET", base + "/platform/notifications")).items;
    assert.equal((await notices(owner)).length, 0);
    const firstBells = await notices(person);
    assert.equal(firstBells.length, 3, JSON.stringify({
      bells: firstBells.map((row: any) => row.event),
      queue: (await Promise.all(eventNames.map(event => f.deliveries(event)))).flat().map(row =>
        [row.event, row.recipient_id, row.channel, row.state]),
    }));
    const otherBells = await notices(other);
    assert.equal(otherBells.length, 3);
    assert.equal(sent.length, 3);
    const evidence: {
      event: string; eventId: string; resourceId: string; destination: string;
      recipients: { memberId: string; channel: string; deliveryId: string; resourceId: string; state: string }[];
    }[] = [];
    const expected = [
      [eventNames[0], channel, "/channels/" + channel, firstMessage],
      [eventNames[1], page, "/knowledge/" + page, undefined],
      [eventNames[2], board, "/boards/" + board, undefined],
    ] as const;
    const visible = (bell: any) => [bell.event, bell.presentation.destination];
    assert.deepEqual(otherBells.map(visible).sort(), firstBells.map(visible).sort());
    for (const [event, resourceId, path, messageId] of expected) {
      const rows = messageId
        ? (await f.deliveries(event)).filter(r => r.context.fluxerMessage === messageId)
        : await f.deliveries(event, resourceId);
      assert.deepEqual(rows.map(r => [r.recipient_id, r.channel, r.state]).sort(), [
        [member.id, "EMAIL", "DELIVERED"], [member.id, "IN_APP", "DELIVERED"], [otherMember.id, "IN_APP", "DELIVERED"],
      ].sort());
      assert.equal(new Set(rows.map(r => r.event_id)).size, 1);
      const bell = firstBells.find((item: any) => item.id === rows.find(r => r.recipient_id === member.id && r.channel === "IN_APP").id);
      const mail = sent.find(item => item.id === rows.find(r => r.channel === "EMAIL").id);
      assert.equal(mail?.event, event);
      const destination = new URL(bell.presentation.destination, origin);
      assert.equal(destination.pathname, path);
      assert.equal(destination.searchParams.get("organizationId"), orgId);
      assert.equal(destination.searchParams.get("fluxerMessage"), messageId ?? null);
      assert(mail?.content?.text.includes(destination.href));
      assert(!mail?.content?.text.includes("Comentário sintético reservado"));
      if (!messageId) assert.equal(bell.presentation.actorName, "Responsável");
      evidence.push({ event, eventId: rows[0].event_id, resourceId, destination: destination.href,
        recipients: rows.map(r => ({ memberId: r.recipient_id, channel: r.channel, deliveryId: r.id, resourceId: r.resource_id, state: r.state })) });
    }

    await sync();
    const deniedMessage = addMention();
    await sync();
    const [deniedComment] = await comment("Comentário sintético sem acesso");
    await draw(boardToRevoke);
    const denied = async () => [
      ...(await f.deliveries(eventNames[0])).filter(r => r.context.fluxerMessage === deniedMessage),
      ...(await f.deliveries(eventNames[1], page)).filter(r => r.event_id !== evidence[1].eventId),
      ...await f.deliveries(eventNames[2], boardToRevoke),
    ];
    const pending = await denied();
    assert.equal(pending.length, 9);
    assert(pending.every(r => r.state === "PENDING"));
    fluxerReadable = false;
    const archive = (id: string, archived: boolean) => post("/rooms/" + id + "/archive", { archived }, 200);
    await archive(page, true);
    await archive(boardToRevoke, true);
    for (const user of [person, other]) {
      assert.equal((await call(app, user, "GET", root + "/rooms/" + page)).statusCode, 404);
      assert.equal((await call(app, user, "GET", root + "/rooms/" + boardToRevoke + "/drawing")).statusCode, 404);
      assert.deepEqual((await notices(user)).map((item: any) => item.resourceId), [board]);
    }
    await drain();
    assert.equal(sent.length, 3);
    fluxerReadable = true;
    await archive(page, false);
    await archive(boardToRevoke, false);
    await sync();
    await drain();
    assert.equal(sent.length, 3);
    const bellIds = (items: { id: string }[]) => items.map(item => item.id).sort();
    assert.deepEqual(bellIds(await notices(person)), bellIds(firstBells));
    assert.deepEqual(bellIds(await notices(other)), bellIds(otherBells));
    const suppressed = await denied();
    assert.equal(suppressed.length, 9);
    assert(suppressed.every(r => r.state === "SUPPRESSED"));
    assert.equal(new Set(suppressed.map(r => r.event_id)).size, 3);
    t.diagnostic(JSON.stringify({ organizationId: orgId, actorId, firstMessage, firstComments, deniedMessage, deniedComment,
      delivered: evidence, suppressed: suppressed.map(r => ({ event: r.event, eventId: r.event_id, resourceId: r.resource_id,
        memberId: r.recipient_id, channel: r.channel, deliveryId: r.id, state: r.state })), interceptedEmails: sent.length }));
    pageDoc.destroy();
    canvas.destroy();
  } finally {
    await f.close();
  }
});
test("a slow event source never blocks native delivery, overlaps polls or outlives shutdown", async () => {
  const { PlatformDispatcher } = await import("../../server/modules/platform/dispatcher.js");
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let polls = 0, delivered = 0, released = 0;
  const dispatcher = new PlatformDispatcher(
    {
      async claim() { return { organizationId: randomUUID(), memberId: randomUUID(), token: randomUUID() }; },
      async heartbeat() { return true; },
      async release(_scope, failed) { assert.equal(failed, false); released++; return true; },
    },
    {
      async runJob() { return false; },
      async runDelivery() { delivered++; return true; },
    } as unknown as import("../../server/modules/platform/worker.js").PlatformWorker,
    [],
    async () => { polls++; await blocked; },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const watchdog = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Native queue stalled behind the source")), 3000);
    });
    for (let i = 0; i < 2; i++)
      assert.equal(await Promise.race([dispatcher.runOnce({ backgroundSource: true }), watchdog]), true);
    assert.equal(delivered, 2);
    assert.equal(released, 2);
    assert.equal(polls, 1);
    let drained = false;
    const shutdown = dispatcher.drainSource().then(() => { drained = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(drained, false);
    release();
    await shutdown;
    assert.equal(drained, true);
    await dispatcher.runOnce();
    assert.equal(polls, 2);
  } finally {
    clearTimeout(timer);
    release();
    await dispatcher.drainSource();
  }
});

test("personal library layouts fence stale writes, enforce member RLS and retain hidden shortcuts", async () => {
  const f = await fixture();
  try {
    const { app, owner, person, other, base, member, otherMember, org } = f;
    const root = base + "/collaboration";
    const path = root + "/library-layout/all";
    const enable = async (enabled: string[]) =>
      ok(await call(app, owner, "POST", root + "/settings", { enabled }));
    await enable(["pages", "boards"]);
    const board = ok(await call(app, owner, "POST", root + "/rooms",
      { kind: "board", title: "Encontro" }), 201).id;
    const links = [{ id: board, icon: "board" }];
    const section = { id: randomUUID(), label: "Meus encontros", links };
    const layout = { active: "home", compact: false,
      books: [{ id: "home", label: "Atalhos", sections: [section] }] };
    const save = () => call(app, person, "POST", path, { version: 0, layout });
    const results = await Promise.all([save(), save()]);
    assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409]);
    assert.equal(ok(await call(app, other, "GET", path)).layout, null);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const visible = async (tenant: string, actor: string) => {
        await client.query("SELECT set_config('orgmap.organization_id',$1,true), set_config('orgmap.collaboration_member_id',$2,true)", [tenant, actor]);
        return (await client.query("SELECT layout FROM collaboration_library_layouts WHERE member_id=$1", [member.id])).rows;
      };
      assert.deepEqual(await visible(org.organization.id, member.id), [{ layout }]);
      assert.deepEqual(await visible(org.organization.id, otherMember.id), []);
      assert.deepEqual(await visible(randomUUID(), member.id), []);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    const prior = ok(await call(app, person, "GET", path));
    await enable(["pages"]);
    const filtered = ok(await call(app, person, "GET", path));
    assert.equal(filtered.version, prior.version);
    assert.notEqual(filtered.visibility, prior.visibility);
    assert(!JSON.stringify(filtered).includes(board));
    filtered.layout.books[0].label = "Atalhos pessoais";
    const edit = { version: filtered.version, layout: filtered.layout };
    assert.equal((await call(app, person, "POST", path, edit)).statusCode, 409);
    assert.equal((await call(app, person, "POST", path, { ...edit, visibility: prior.visibility })).statusCode, 409);
    ok(await call(app, person, "POST", path, { ...edit, visibility: filtered.visibility }));
    await enable([]);
    assert.equal((await call(app, person, "GET", path)).statusCode, 403);
    await enable(["pages", "boards"]);
    const restored = ok(await call(app, person, "GET", path));
    assert.equal(restored.version, 2);
    assert.equal(restored.layout.books[0].label, "Atalhos pessoais");
    assert.deepEqual(restored.layout.books[0].sections[0].links, links);
  } finally {
    await f.close();
  }
});
