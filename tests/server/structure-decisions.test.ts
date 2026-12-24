import type { StructuralRef } from "../../server/modules/structure-decisions/ports.js";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { buildApp } from "../../server/src/app.js";
import { pool } from "../../server/src/db.js";
import { createOrgMapIntegration, createPlatformWorker } from "../../server/integration/index.js";

const origin = "http://formal-plugins.localhost:5368";
process.env.ALLOWED_ORIGINS = origin;
after(() => pool.end());

test("authority, consent, consult, transfer and tenant boundary with independent sessions", async () => {
  const blobs = await mkdtemp(join(tmpdir(), "orgmap-formal-"));
  const app = await buildApp(
    [createOrgMapIntegration({ blobsDirectory: blobs })],
    { migrationMaxPrefix: 999 },
  );
  const admin = new pg.Pool({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  });
  function ok(response: Awaited<ReturnType<typeof app.inject>>, status = 200) {
    assert.equal(response.statusCode, status, response.body);
    return response.json().data;
  }
  async function actor(name: string) {
    const email = randomUUID() + "@example.test";
    const registered = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email,
        displayName: name,
        password: "synthetic-formal-fixture-123",
      },
      headers: { origin },
    });
    const data = ok(registered, 201);
    const cookie =
      "orgmap_session=" +
      registered.cookies.find((c) => c.name === "orgmap_session")!.value;
    return {
      email,
      async call(
        method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
        url: string,
        payload?: any,
        version?: number,
        key = randomUUID(),
      ) {
        return app.inject({
          method,
          url: "/api/v1" + url,
          payload,
          headers: {
            origin,
            cookie,
            "x-csrf-token": data.csrfToken,
            "idempotency-key": key,
            ...(version !== undefined
              ? { "if-match": '"' + version + '"' }
              : {}),
          },
        });
      },
    };
  }
  try {
    const owner = await actor("Pessoa proprietária");
    const org = ok(
      await owner.call("POST", "/organizations", { name: "Vértice fictícia" }),
      201,
    );
    const base = "/organizations/" + org.organization.id;
    const call = (
      method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
      path: string,
      payload?: any,
      version?: number,
    ) => owner.call(method, base + path, payload, version);
    const settings = ok(await call("GET", "/administration/settings"));
    assert.equal(settings.settings.modules.organogram, false);
    assert.equal((await call("GET", "/organogram")).statusCode, 403);
    async function toggle(values: Record<string, boolean>) {
      const current = ok(await call("GET", "/administration/settings"));
      return ok(
        await call(
          "PUT",
          "/administration/settings",
          {
            settings: {
              ...current.settings,
              modules: { ...current.settings.modules, ...values },
            },
          },
          current.version,
        ),
      );
    }
    await toggle({ positions: true, goals: true, organogram: true });
    const level = ok(
      await call("POST", "/organogram/levels", { name: "Diretoria", depth: 0 }),
    );
    const unit = ok(
      await call("POST", "/organogram/units", {
        name: "Operações",
        levelId: level.id,
      }),
    );

    const other = ok(
      await owner.call("POST", "/organizations", { name: "Outro contexto" }),
      201,
    );
    const dest = ok(
      await call("POST", "/organogram/units", {
        name: "Destino",
        levelId: level.id,
      }),
    );
    const lower = ok(
      await call("POST", "/organogram/levels", { name: "Gerência", depth: 1 }),
    );
    const team = ok(
      await call("POST", "/organogram/units", {
        name: "Suporte",
        levelId: lower.id,
        parentId: unit.id,
      }),
    );
    const api = base + "/structure-decisions";
    type Session = Awaited<ReturnType<typeof actor>>;
    const directory = async (who = owner) => ok(await who.call("GET", api));
    async function join(name: string) {
      const person = await actor(name),
        memberId = randomUUID();
      await admin.query(
        "INSERT INTO members(organization_id,id,account_id,org_role) SELECT $1,$2,id,'MEMBER' FROM accounts WHERE email=$3",
        [org.organization.id, memberId, person.email],
      );
      return { person, memberId };
    }
    async function occupy(seat: string, memberId: string | null) {
      const map = ok(await call("GET", "/organogram"));
      ok(
        await call(
          "POST",
          "/organogram/positions/" + seat + "/occupancy",
          { memberId },
          map.revision,
        ),
      );
    }
    async function addSeat(
      label: string,
      unitId: string,
      head: boolean,
      memberId: string,
    ) {
      const seat = ok(
        await call("POST", "/organogram/positions", { unitId, head, label }),
      );
      await occupy(seat.id, memberId);
      return seat.id;
    }
    const first = await join("Titular"),
      second = await join("Sucessão"),
      adviser = await join("Escuta"),
      observer = await join("Avisos");
    const head = await addSeat("Direção", unit.id, true, first.memberId);
    const otherHead = await addSeat(
      "Direção comercial",
      dest.id,
      true,
      org.membership.id,
    );
    const support = await addSeat(
      "Representação",
      team.id,
      false,
      adviser.memberId,
    );
    const notice = await addSeat(
      "Facilitação",
      team.id,
      false,
      observer.memberId,
    );
    const capacity=api+"/capacity";
    const week={week:"2027-01-04",memberId:first.memberId};
    const getWeek=capacity+"?memberId="+week.memberId+"&week="+week.week;
    const assign={...week,action:"ASSIGN",groupId:unit.id,percent:60,version:0};
    assert.equal((await observer.person.call("POST",capacity,assign)).statusCode,403);
    assert.equal((await owner.call("POST",capacity,{...assign,groupId:other.rootCircle.id})).statusCode,422);
    ok(await owner.call("POST",capacity,assign));
    const secondShare={...assign,groupId:dest.id,percent:55};
    assert.equal((await owner.call("POST",capacity,secondShare)).statusCode,409);
    ok(await owner.call("POST",capacity,{...secondShare,version:1}));
    ok(await owner.call("POST",capacity,{...secondShare,week:"2027-01-11"}));
    assert.equal((await observer.person.call("GET",getWeek)).statusCode,403);
    ok(await observer.person.call("POST",capacity,{...secondShare,action:"SUGGEST",percent:40}));
    assert.equal(ok(await first.person.call("GET",getWeek)).total,115);
    ok(await first.person.call("POST",capacity,{...week,version:3,action:"CONTEST",note:"Dois plantões"}));
    ok(await owner.call("POST",capacity,{...secondShare,percent:40,version:4}));
    const corrected=ok(await first.person.call("GET",getWeek));
    assert.equal(corrected.total,100);
    assert.equal(corrected.review,"RECHECK");
    const check={...week,version:5,action:"CHECK",resolved:false,note:"Mesmo horário"};
    assert.equal((await owner.call("POST",capacity,check)).statusCode,403);
    ok(await first.person.call("POST",capacity,check));
    assert.equal(ok(await owner.call("GET",getWeek)).review,"CONTESTED");
    const batch=api+"/links/batch";
    const row={scopeId:unit.id,refId:dest.id,from:"Operações",to:"Destino",relation:"COOPERATION",subject:"Escala conjunta"};
    const invalid=await owner.call("POST",batch,{rows:[row,{...row,refId:other.rootCircle.id}]});
    assert.equal(invalid.statusCode,404);
    assert.equal((await directory()).rules.some((x:{subject:string})=>x.subject===row.subject),false);
    assert.equal((await observer.person.call("POST",batch,{rows:[row]})).statusCode,403);
    assert.equal((await owner.call("POST",batch,{rows:[{...row,from:"Desatualizado"}]})).statusCode,409);
    const pair=ok(await owner.call("POST",batch,{rows:[row]}));
    assert.equal(ok(await owner.call("POST",batch,{rows:[row]})).id,pair.id);
    ok(await owner.call("DELETE",api+"/rules/"+pair.id,{version:1}));
    const firstRead = await directory();
    assert.equal(
      firstRead.refs.find((x: StructuralRef) => x.id === unit.id).people[0].id,
      first.memberId,
    );
    assert.ok(firstRead.refs.some((x: StructuralRef) => x.kind === "CIRCLE"));
    const rule = {
      kind: "AUTHORITY",
      subject: "Contratos",
      description: "Até o limite do exercício",
      scopeId: team.id,
      refId: unit.id,
    };
    const saved = ok(await owner.call("POST", api + "/rules", rule));
    assert.equal(
      (await first.person.call("POST", api + "/rules", rule)).statusCode,
      403,
    );
    assert.equal(
      (
        await owner.call("POST", api + "/rules", {
          ...rule,
          refId: other.rootCircle.id,
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await owner.call("POST", api + "/rules", {
          ...rule,
          startsOn: "2026-03-02",
          endsOn: "2026-03-01",
        })
      ).statusCode,
      422,
    );
    const period = { ...rule, subject: "Avaliação de carreira", startsOn: "2026-01-01", endsOn: "2026-06-30" };
    const addPeriod = (patch: Partial<typeof period> | {scopeId: null}) => owner.call("POST", api + "/rules", {...period, ...patch});
    const career = ok(await addPeriod({}));
    const clash = await addPeriod({subject:" AVALIACAO   de carreira ", startsOn:"2026-06-30", refId:dest.id});
    assert.equal(clash.statusCode,409);
    assert.match(clash.body,/AUTHORITY_OVERLAP/);
    assert.equal((await addPeriod({scopeId:null})).statusCode,409);
    const parallel = ok(await addPeriod({scopeId:dest.id}));
    const later = ok(await addPeriod({startsOn:"2026-07-01",endsOn:"2026-12-31"}));
    const priorities = ok(await addPeriod({subject:"Prioridade de entregas", refId:dest.id}));
    assert.equal((await owner.call("PATCH", api + "/rules/" + priorities.id, {...period, version:1})).statusCode,409);
    for (const entry of [career,parallel,later,priorities])
      ok(await owner.call("DELETE", api + "/rules/" + entry.id, {version:1}));
    const updated = ok(
      await owner.call("PATCH", api + "/rules/" + saved.id, {
        ...rule,
        version: 1,
        subject: "Compras",
      }),
    );
    assert.equal(updated.version, 2);
    assert.equal(
      (
        await owner.call("PATCH", api + "/rules/" + saved.id, {
          ...rule,
          version: 1,
        })
      ).statusCode,
      409,
    );
    const linked = ok(
      await owner.call("POST", api + "/rules", {
        ...rule,
        kind: "LINK",
        refId: org.rootCircle.id,
        subject: "Atende",
      }),
    );
    ok(await owner.call("DELETE", api + "/rules/" + linked.id, { version: 1 }));
    assert.equal((await directory()).rules.length, 1);
    assert.equal(
      ok(
        await owner.call(
          "GET",
          "/organizations/" + other.organization.id + "/structure-decisions",
        ),
      ).rules.length,
      0,
    );
    for (const [relation, target, invalid] of [
      ["REPRESENTATION", head, unit.id],
      ["DEPENDENCY", unit.id, head],
    ]) {
      const link = { ...rule, kind: "LINK", relation, refId: target };
      const bad = await owner.call("POST", api + "/rules", {
        ...link,
        refId: invalid,
      });
      assert.equal(bad.statusCode, 422);
      assert.equal(bad.json().error.code, relation + "_TARGET");
      const row = ok(await owner.call("POST", api + "/rules", link));
      ok(
        await owner.call("PATCH", api + "/rules/" + row.id, {
          ...link,
          subject: "Assunto revisado",
          version: 1,
        }),
      );
      const live = (await directory()).rules.find(
        (x: { id: string }) => x.id === row.id,
      );
      assert.equal(live.relation, relation);
      assert.equal(live.refId, target);
      ok(await owner.call("DELETE", api + "/rules/" + row.id, { version: 2 }));
    }
    const connect = (scopeId: string, refId: string, relation = "ACCOUNTABILITY", extra = {}) =>
      owner.call("POST", api + "/rules", { kind: "LINK", relation, scopeId, refId, subject: "Prestação anual", ...extra });
    assert.equal((await connect(team.id, head)).statusCode, 422);
    const a = ok(await connect(team.id, unit.id, "ACCOUNTABILITY", { endsOn: "2027-04-30" }));
    const b = ok(await connect(unit.id, dest.id, "ACCOUNTABILITY", { startsOn: "2027-04-30" }));
    const cyclic = await connect(dest.id, team.id, "ACCOUNTABILITY", { subject: " PRESTACAO  ANUAL " });
    assert.equal(cyclic.json().error.code, "ACCOUNTABILITY_CYCLE");
    const next = ok(await connect(dest.id, team.id, "ACCOUNTABILITY", { startsOn: "2027-05-01" }));
    const distinct = ok(await connect(dest.id, team.id, "ACCOUNTABILITY", { subject: "Outro assunto" }));
    const report = ok(await connect(dest.id, team.id, "REPORTING"));
    const reverse = await connect(team.id, dest.id, "REPORTING", { subject: "Outro assunto" });
    assert.equal(reverse.json().error.code, "REPORTING_CYCLE");
    const edit = await owner.call("PATCH", api + "/rules/" + next.id, {
      kind: "LINK", relation: "ACCOUNTABILITY", scopeId: dest.id, refId: team.id, subject: "Prestação anual", version: 1,
    });
    assert.equal(edit.json().error.code, "ACCOUNTABILITY_CYCLE");
    for (const entry of [a, b, next, distinct, report])
      ok(await owner.call("DELETE", api + "/rules/" + entry.id, { version: 1 }));
    const retry = ok(await connect(team.id, dest.id, "REPORTING"));
    ok(await owner.call("DELETE", api + "/rules/" + retry.id, { version: 1 }));

    const exit = { ...rule, subject: "Saída", scopeId: unit.id, refId: head, subunitReview: "APPROVE" };
    const entry = { ...rule, subject: "Entrada", scopeId: dest.id, refId: otherHead, subunitReview: "CONSENT" };
    const out = ok(await owner.call("POST", api + "/rules", exit));
    const into = ok(await owner.call("POST", api + "/rules", entry));
    assert.equal((await owner.call("POST", api + "/rules", {...exit,subject:"Alternativa"})).statusCode,409);
    assert.equal((await owner.call("PATCH", api + "/rules/" + out.id, {...exit,subunitReview:undefined,version:1})).statusCode,409);
    const blocked = await call("PATCH","/organogram/units/"+team.id,
      {name:"Suporte",levelId:lower.id,parentId:dest.id},ok(await call("GET","/organogram")).revision);
    assert.equal(blocked.json().error.code,"AREA_REVIEW_REQUIRED");
    const across = { title:"Reunir equipes",scopeId:team.id,destinationId:dest.id,
      areaRules:[{id:out.id,version:1},{id:into.id,version:1}],
      participants:[{refId:head,mode:"APPROVE"},{refId:otherHead,mode:"CONSENT"}]};
    for (const override of [{areaRules:undefined},{participants:across.participants.slice(0,1)},
      {participants:across.participants.map(p=>({...p,mode:"APPROVE"}))}]) {
      const refused = await owner.call("POST",api+"/decisions",{...across,...override});
      assert.equal(refused.json().error.code,"AREA_REVIEW_REQUIRED");
    }
    const transfer = ok(await owner.call("POST",api+"/decisions",across));
    ok(await owner.call("PATCH",api+"/rules/"+into.id,{...entry,description:"Novo escopo",version:1}));
    const answer = api+"/decisions/"+transfer.id+"/actions";
    assert.equal((await first.person.call("POST",answer,{version:1,action:"AGREE"})).statusCode,409);
    assert.equal((await directory()).decisions.find((d:{id:string})=>d.id===transfer.id).holdReason,"AREA_CHANGED");
    ok(await owner.call("POST",answer,{version:1,action:"CANCEL"}));
    ok(await owner.call("DELETE",api+"/rules/"+out.id,{version:1}));
    ok(await owner.call("DELETE",api+"/rules/"+into.id,{version:2}));

    const ordered = {title:"Validar investimento",sequential:true,
      participants:[{refId:notice,mode:"APPROVE"},{refId:otherHead,mode:"APPROVE"}]};
    const repeated = await owner.call("POST",api+"/decisions",{...ordered,
      participants:[{refId:head,mode:"APPROVE"},{refId:unit.id,mode:"APPROVE"}]});
    assert.equal(repeated.json().error.code,"DISTINCT_STAGES_REQUIRED");
    const staged = ok(await owner.call("POST",api+"/decisions",ordered));
    const stages = api+"/decisions/"+staged.id+"/actions";
    for (const action of ["AGREE","OBJECT"]) {
      const early = await owner.call("POST",stages,{version:1,action,note:"Antes da primeira etapa"});
      assert.equal(early.json().error.code,"WAIT_FOR_PREVIOUS_STAGE");
    }
    ok(await observer.person.call("POST",stages,{version:1,action:"OBJECT",note:"Rever limite"}));
    assert.equal((await owner.call("POST",stages,{version:2,action:"AGREE"})).statusCode,409);
    ok(await owner.call("POST",stages,{version:2,action:"REVISE",note:"Limite revisto"}));
    assert.equal((await owner.call("POST",stages,{version:3,action:"AGREE"})).statusCode,409);
    ok(await observer.person.call("POST",stages,{version:3,action:"AGREE"}));
    ok(await owner.call("POST",stages,{version:4,action:"AGREE"}));
    assert.equal((await directory()).decisions.find((x:{id:string})=>x.id===staged.id).status,"APPROVED");

    const protectedRule = {
      ...rule,
      subject: "Transferir Suporte",
      enforceTransfer: true,
    };
    const policy = ok(await owner.call("POST", api + "/rules", protectedRule));
    assert.equal(
      (await owner.call("POST", api + "/rules", protectedRule)).statusCode,
      409,
    );
    assert.equal(
      (
        await owner.call("PATCH", api + "/rules/" + policy.id, {
          ...rule,
          version: 1,
        })
      ).statusCode,
      409,
    );
    const revision = ok(await call("GET", "/organogram")).revision;
    for (const parentId of [dest.id, null]) {
      const direct = await call(
        "PATCH",
        "/organogram/units/" + team.id,
        {
          name: "Suporte",
          levelId: lower.id,
          parentId,
        },
        revision,
      );
      assert.equal(direct.statusCode, 409);
      assert.equal(direct.json().error.code, "TRANSFER_REVIEW_REQUIRED");
    }
    assert.equal(ok(await call("GET", "/organogram")).revision, revision);
    const input = {
      basis: { id: policy.id, version: 1 },
      scopeId: team.id,
      destinationId: dest.id,
      title: "Reorganizar",
      description: "Mudar de área",
      participants: [
        { mode: "APPROVE", refId: head },
        { mode: "APPROVE", refId: unit.id },
        { mode: "CONSENT", refId: otherHead },
        { mode: "CONSULT", refId: support },
        { mode: "INFORM", refId: notice },
      ],
    };
    assert.equal(
      (await first.person.call("POST", api + "/decisions", input)).statusCode,
      403,
    );
    assert.equal(
      (
        await owner.call("POST", api + "/decisions", {
          ...input,
          basis: undefined,
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (
        await owner.call("POST", api + "/decisions", {
          ...input,
          participants: [{ refId: unit.id, mode: "CONSENT" }],
        })
      ).statusCode,
      409,
    );
    const wrong = {
      ...input,
      participants: [
        { refId: head, mode: "APPROVE", expectedMemberIds: [second.memberId] },
      ],
    };
    assert.equal(
      (await owner.call("POST", api + "/decisions", wrong)).statusCode,
      409,
    );
    const key = randomUUID();
    const d = ok(
      await owner.call("POST", api + "/decisions", input, undefined, key),
    );
    assert.deepEqual(
      ok(await owner.call("POST", api + "/decisions", input, undefined, key)),
      d,
    );
    const action = (
      who: Session,
      version: number,
      command: string,
      note = "",
    ) =>
      who.call("POST", api + "/decisions/" + d.id + "/actions", {
        version,
        action: command,
        note,
      });
    assert.equal((await directory(second.person)).decisions.length, 0);
    assert.equal((await action(second.person, 1, "AGREE")).statusCode, 404);
    assert.equal((await action(observer.person, 1, "AGREE")).statusCode, 403);
    assert.equal((await action(adviser.person, 1, "AGREE")).statusCode, 403);
    ok(await action(adviser.person, 1, "COMMENT", "Preservar atendimentos"));
    const attempts = await Promise.all([
      action(first.person, 2, "AGREE"),
      action(first.person, 2, "AGREE"),
    ]);
    assert.deepEqual(attempts.map((x) => x.statusCode).sort(), [200, 409]);
    ok(await action(owner, 3, "OBJECT", "Em aberto"));
    assert.equal((await directory()).decisions[0].status, "BLOCKED");
    await occupy(head, null);
    assert.equal((await directory()).decisions[0].status, "CHANGED");
    assert.equal((await action(owner, 4, "REVISE", "Rever")).statusCode, 422);
    await occupy(head, second.memberId);
    ok(await action(owner, 4, "REVISE", "Novas condições"));
    assert.deepEqual((await directory(first.person)).decisions.map((x:{id:string})=>x.id), [transfer.id]);
    assert.equal(
      (await directory(second.person)).decisions[0].responses.length,
      0,
    );
    ok(await action(second.person, 5, "AGREE"));
    ok(await action(owner, 6, "AGREE"));
    assert.equal((await directory()).decisions[0].status, "READY");
    assert.equal((await action(second.person, 7, "APPLY")).statusCode, 403);
    ok(await action(owner, 7, "APPLY"));
    const after = await directory();
    assert.equal(after.rules[0].history[0].people[0].id, first.memberId);
    assert.equal(
      after.refs.find((x: StructuralRef) => x.id === team.id).parentId,
      dest.id,
    );
    assert.equal(after.decisions[0].status, "APPROVED");
    assert.equal(
      after.decisions[0].events[0].participants[0].people[0].id,
      first.memberId,
    );
    assert.equal(after.decisions[0].round, 2);
    assert.equal((await action(owner, 8, "APPLY")).statusCode, 409);
    const side = ok(
      await call("POST", "/organogram/units", {
        name: "Outra equipe",
        levelId: lower.id,
        parentId: unit.id,
      }),
    );
    const third = ok(
      await call("POST", "/organogram/units", {
        name: "Nova diretoria",
        levelId: level.id,
      }),
    );
    const pending = ok(
      await owner.call("POST", api + "/decisions", {
        title: "Mudança concorrente",
        scopeId: side.id,
        destinationId: dest.id,
        participants: [{ refId: unit.id, mode: "APPROVE" }],
      }),
    );
    const reply = (
      who: Session,
      version: number,
      action: string,
      extra: object = {},
    ) =>
      who.call("POST", api + "/decisions/" + pending.id + "/actions", {
        version,
        action,
        ...extra,
      });
    ok(await reply(second.person, 1, "AGREE"));
    ok(
      await call(
        "PATCH",
        "/organogram/units/" + side.id,
        { name: "Outra equipe", levelId: lower.id, parentId: third.id },
        ok(await call("GET", "/organogram")).revision,
      ),
    );
    assert.equal((await reply(owner, 2, "APPLY")).statusCode, 409);
    for (const extra of [{}, { expectedSourceId: unit.id }])
      assert.equal(
        (await reply(owner, 2, "REVISE", { note: "Rever origem", ...extra }))
          .statusCode,
        409,
      );
    ok(
      await reply(owner, 2, "REVISE", {
        note: "Nova origem conferida",
        expectedSourceId: third.id,
      }),
    );
    const renewed = (await directory()).decisions.find(
      (x: { id: string }) => x.id === pending.id,
    );
    assert.equal(renewed.responses.length, 0);
    assert.equal(renewed.events[0].sourceId, unit.id);
    assert.equal(renewed.events.at(-1).sourceId, third.id);
    assert.equal((await reply(owner, 3, "APPLY")).statusCode, 409);
    ok(await reply(second.person, 3, "AGREE"));
    ok(await reply(owner, 4, "APPLY"));
    assert.equal(
      (await directory()).refs.find((x: StructuralRef) => x.id === side.id)
        .parentId,
      dest.id,
    );
    const pages = (active: boolean) =>
      call("POST", "/collaboration/settings", { plugin: "pages", active });
    ok(await pages(true));
    const page = async (personal: boolean, title: string) =>
      ok(
        await call("POST", "/collaboration/rooms", {
          kind: "page",
          personal,
          title,
        }),
        201,
      );
    const shared = await page(false, "Critérios de análise");
    const privatePage = await page(true, "Notas individuais");
    const purchase = {...ordered, pageId:shared.id, followUp:{task:"Emitir solicitação",amountCents:400000}};
    const record = ok(await owner.call("POST",api+"/decisions",purchase));
    const purchasePath = api+"/decisions/"+record.id+"/actions";
    ok(await observer.person.call("POST",purchasePath,{version:1,action:"AGREE"}));
    ok(await owner.call("POST",purchasePath,{version:2,action:"AGREE"}));
    ok(await owner.call("POST",purchasePath,{version:3,action:"REVISE",note:"Desconto",amountCents:350000}));
    const revisedPurchase = (await directory()).decisions.find((x:{id:string})=>x.id===record.id);
    assert.equal(revisedPurchase.responses.length,1);
    assert.equal(revisedPurchase.followUp.amountCents,350000);
    ok(await owner.call("POST",purchasePath,{version:4,action:"AGREE"}));
    ok(await pages(false));
    assert.equal((await owner.call("POST",purchasePath,{version:5,action:"APPLY"})).statusCode,403);
    ok(await pages(true));
    ok(await owner.call("POST",purchasePath,{version:5,action:"APPLY"}));
    assert.equal((await owner.call("POST",purchasePath,{version:6,action:"APPLY"})).statusCode,409);
    assert.equal((await owner.call("POST",api+"/decisions",{...purchase,pageId:privatePage.id})).statusCode,404);
    const sources = ok(await owner.call("GET", api + "/sources"));
    assert.deepEqual(sources.pages, [
      { id: shared.id, title: "Critérios de análise" },
    ]);
    const requestWithPage = (pageId: string) =>
      owner.call("POST", api + "/decisions", {
        title: "Aprovar critérios",
        pageId,
        participants: [{ refId: unit.id, mode: "APPROVE" }],
      });
    assert.equal((await requestWithPage(privatePage.id)).statusCode, 404);
    const withPage = ok(await requestWithPage(shared.id));
    const sourcePath = api + "/decisions/" + withPage.id + "/source";
    const readSource = () => second.person.call("GET", sourcePath);
    assert.equal(
      (await observer.person.call("GET", sourcePath)).statusCode,
      404,
    );
    assert.equal(ok(await readSource()).page.id, shared.id);
    ok(
      await second.person.call(
        "POST",
        api + "/decisions/" + withPage.id + "/actions",
        { action: "AGREE", version: 1 },
      ),
    );
    ok(await pages(false));
    assert.equal(ok(await readSource()).page, null);
    ok(await pages(true));
    assert.equal(ok(await readSource()).page.title, "Critérios de análise");
    ok(
      await call("POST", "/collaboration/rooms/" + shared.id + "/archive", {
        archived: true,
      }),
    );
    assert.equal(ok(await readSource()).page, null);
    assert.equal((await requestWithPage(shared.id)).statusCode, 404);
    const trace = JSON.stringify(await directory(second.person));
    assert(
      !trace.includes(shared.id) &&
        !trace.includes("Critérios de análise") &&
        trace.includes(withPage.id),
    );
    const capped = { ...rule, subject: "Compras regionais", maxCents: 250000 };
    const basis = ok(await owner.call("POST", api + "/rules", capped));
    const ask = (amountCents: number) =>
      owner.call("POST", api + "/decisions", {
        title: capped.subject,
        scopeId: capped.scopeId,
        basis: { id: basis.id, version: 1, amountCents },
        participants: [{ refId: unit.id, mode: "APPROVE" }],
      });
    ok(await ask(249900));
    const atLimit = ok(await ask(250000));
    assert.equal((await ask(250100)).statusCode, 409);
    ok(
      await owner.call("PATCH", api + "/rules/" + basis.id, {
        ...capped,
        version: 1,
        endsOn: "2000-01-01",
      }),
    );
    assert.equal(
      (
        await second.person.call(
          "POST",
          api + "/decisions/" + atLimit.id + "/actions",
          { action: "AGREE", version: 1 },
        )
      ).statusCode,
      409,
    );
    const held = (await directory()).decisions.find((item: {id: string}) => item.id === atLimit.id);
    assert.equal(held.holdReason, "EXPIRED");
    assert.equal(held.responses.length, 0);
    assert.equal(held.version, 1);
    ok(await owner.call("POST", api + "/decisions/" + atLimit.id + "/actions", {action:"CANCEL",version:1}));
    const cancelled = (await directory()).decisions.find((item: {id: string}) => item.id === atLimit.id);
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.holdReason, undefined);
    // A circle-based organization can negotiate without enabling the formal map.
    const root = "/organizations/" + other.organization.id;
    const invoke = async (
      method: "GET" | "POST",
      path: string,
      body?: unknown,
    ) => owner.call(method, root + path, body);
    const nativeRole = ok(
      await invoke("POST", "/roles", {
        name: "Curadoria",
        circleId: other.rootCircle.id,
        mode: "DIRECT",
      }),
      201,
    ).role;
    ok(
      await invoke("POST", "/roles/" + nativeRole.id + "/occupancies", {
        memberId: other.membership.id,
        kind: "DIRECT",
      }),
      201,
    );
    const initial = ok(await invoke("GET", "/structure-decisions"));
    assert.ok(
      !initial.refs.some(
        (r: StructuralRef) => r.kind === "UNIT" || r.kind === "POSITION",
      ),
    );
    assert.deepEqual(
      initial.refs
        .find((r: StructuralRef) => r.id === other.rootCircle.id)
        .people.map((p: { id: string }) => p.id),
      [other.membership.id],
    );
    const circleDecision = ok(
      await invoke("POST", "/structure-decisions/decisions", {
        title: "Ocupar o salão",
        description: "Abertura para a comunidade",
        scopeId: other.rootCircle.id,
        participants: [
          { refId: nativeRole.id, mode: "CONSENT" },
          { refId: other.rootCircle.id, mode: "APPROVE" },
        ],
      }),
    );
    ok(
      await invoke(
        "POST",
        "/structure-decisions/decisions/" + circleDecision.id + "/actions",
        { action: "AGREE", version: 1, note: "" },
      ),
    );
    const closed = ok(await invoke("GET", "/structure-decisions")).decisions[0];
    assert.equal(closed.status, "APPROVED");
    assert.equal(closed.responses.length, 1);
    // A structural review must cover both the organization and every protected
    // unit. It must not turn off a governance review in an organization using it.
    await toggle({ governance: false });
    const sceneRule = { kind: "AUTHORITY", subject: "Aprovar cenários",
      enforceScenario: true, refId: support };
    const scenes = "/organogram/scenarios";
    const plan = { label: "Suporte em Operações", plannedFor: "2027-03-15",
      reason: "Redistribuir a cobertura", units: [{ id: team.id, parentId: unit.id }] };
    const submit = async (approvals: object[]) => call("POST", scenes, { ...plan, approvals },
      ok(await call("GET", "/organogram")).revision);
    assert.equal((await submit([{ id: policy.id, version: 1, members: [second.memberId] }])).statusCode, 409);
    assert.equal((await adviser.person.call("POST", api + "/rules", sceneRule)).statusCode, 403);
    const global = ok(await owner.call("POST", api + "/rules", sceneRule));
    assert.equal((await owner.call("POST", api + "/rules", sceneRule)).statusCode, 409);
    const expected = [{ id: global.id, version: 1, members: [adviser.memberId] },
      { id: policy.id, version: 1, members: [second.memberId] }];
    assert.equal((await submit(expected.slice(0, 1))).statusCode, 409);
    assert.equal((await submit([{ ...expected[0], members: [first.memberId] }, expected[1]])).statusCode, 409);
    await toggle({ governance: true });
    assert.equal((await submit(expected)).statusCode, 409);
    await toggle({ governance: false });
    async function reviewPlan() {
      const path = scenes + "/" + ok(await submit(expected)).id;
      const { proposal } = ok(await call("GET", path));
      assert.equal(proposal.structural, true);
      assert.equal((await observer.person.call("GET", base + path)).statusCode, 404);
      const actions = api + "/decisions/" + proposal.id + "/actions";
      assert.equal((await owner.call("POST", actions, { action: "REVISE", note: "Substituir", version: 1 })).statusCode, 409);
      ok(await adviser.person.call("POST", actions, { action: "AGREE", version: 1 }));
      assert.equal((await call("POST", path + "/apply", {})).statusCode, 409);
      ok(await second.person.call("POST", actions, { action: "AGREE", version: 2 }));
      assert.equal((await owner.call("POST", actions, { action: "APPLY", version: 3 })).statusCode, 409);
      return path;
    }
    const outdated = await reviewPlan();
    await occupy(support, first.memberId);
    assert.equal((await call("POST", outdated + "/apply", {})).statusCode, 409);
    await occupy(support, adviser.memberId);
    // The dispatcher can be offline throughout suspension and reactivation.
    const suspendedPlan = await reviewPlan();
    const backupOwner = await join("Responsável de plantão");
    ok(await call("PATCH", "/members/" + backupOwner.memberId, {orgRole:"OWNER"}, 1));
    ok(await call("POST", suspendedPlan+"/schedule", {
      version:0,dueAt:new Date(Date.now()+3600000).toISOString(),
    }));
    const changeAccess = async (status:string) => {
      const roster = ok(await backupOwner.person.call("GET",base+"/members"));
      const current = roster.items.find((x:{id:string})=>x.id===org.membership.id);
      ok(await backupOwner.person.call("PATCH",base+"/members/"+current.id,{status},current.version));
    };
    const fixture = Buffer.from("Documento de teste de acesso").toString("base64");
    const file = ok(await call("POST","/platform/resources/circle/"+org.rootCircle.id+"/uploads",
      {name:"teste.txt",mime:"text/plain",base64:fixture}),201);
    const download = "/platform/files/"+file.id+"/download";
    assert.equal(ok(await call("GET",download)).base64,fixture);
    await changeAccess("SUSPENDED");
    assert.ok([403,404].includes((await call("GET",download)).statusCode));
    assert.equal(ok(await backupOwner.person.call("GET",base+download)).base64,fixture);
    assert.ok([403,404].includes((await call("GET", suspendedPlan)).statusCode));
    await changeAccess("ACTIVE");
    const paused = ok(await call("GET",suspendedPlan)).data;
    assert.equal(paused.schedule.reason,"SCHEDULER_SUSPENDED");
    assert.deepEqual(paused.scheduleHistory.map((e:{action:string})=>e.action),["SCHEDULED","BLOCKED"]);
    assert.equal(paused.appliedAt,undefined);
    const reviewed = await reviewPlan();
    await toggle({ governance: true });
    assert.equal((await call("POST", reviewed + "/apply", {})).statusCode, 409);
    await toggle({ governance: false });
    const competing = await reviewPlan();
    const worker = await createPlatformWorker({blobsDirectory: blobs});
    const run = () => worker.runScenarios(org.organization.id, org.membership.id);
    const schedule = (path: string, version: number, dueAt: string | null) =>
      call("POST", path + "/schedule", { version, dueAt });
    const future = new Date(Date.now() + 3600000).toISOString();
    assert.equal((await schedule(reviewed, 0, "2000-01-01T00:00:00.000Z")).statusCode, 422);
    assert.equal(ok(await schedule(reviewed, 0, future)).schedule.action, "SCHEDULED");
    assert.equal((await schedule(reviewed, 0, null)).statusCode, 409);
    assert.equal((await call("POST", reviewed + "/apply", {})).statusCode, 409);
    assert.equal(ok(await schedule(reviewed, 1, null)).schedule.action, "CANCELLED");
    await run();
    assert.equal(ok(await call("GET", reviewed)).data.appliedAt, undefined);
    ok(await schedule(reviewed, 2, future));
    const due = Date.now() + 1100;
    assert.equal(ok(await schedule(reviewed, 3, new Date(due).toISOString())).schedule.action, "RESCHEDULED");
    ok(await schedule(competing, 0, new Date(due + 100).toISOString()));
    await new Promise(resolve => setTimeout(resolve, Math.max(0, due + 175 - Date.now())));
    await Promise.all([run(), run()]);
    const effective = ok(await call("GET", reviewed)).data;
    assert.ok(effective.appliedAt);
    assert.deepEqual(effective.scheduleHistory.map((row: {action:string}) => row.action),
      ["SCHEDULED","CANCELLED","SCHEDULED","RESCHEDULED","APPLIED"]);
    const stopped = ok(await call("GET", competing)).data;
    assert.equal(stopped.appliedAt, undefined);
    assert.equal(stopped.schedule.reason, "ORGANOGRAM_SCENARIO_STALE");
    assert.equal(stopped.scheduleHistory.length, 2);
    await run();
    assert.deepEqual(ok(await call("GET", competing)).data.scheduleHistory, stopped.scheduleHistory);
    assert.equal(ok(await call("POST", reviewed + "/apply", {})).appliedAt, effective.appliedAt);
    assert.equal((await directory()).refs.find((x: StructuralRef) => x.id === team.id).parentId, unit.id);
    const guest = await actor("Visitante de teste");
    const guestId = randomUUID();
    await admin.query(
      "INSERT INTO members(organization_id,id,account_id,org_role,member_type) SELECT $1,$2,id,'MEMBER','GUEST' FROM accounts WHERE email=$3",
      [org.organization.id, guestId, guest.email],
    );
    assert.ok([403, 404].includes((await guest.call("GET", api)).statusCode));
    assert.ok(
      [403, 404].includes(
        (await guest.call("POST", api + "/decisions", input)).statusCode,
      ),
    );
    // RLS itself denies sibling-tenant data even when a SQL consumer omits the filter.
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT set_config('orgmap.organization_id',$1,true)", [
        other.organization.id,
      ]);
      const isolated = await db.query(
        "SELECT organization_id FROM structure_decisions",
      );
      assert.deepEqual(isolated.rows, [
        { organization_id: other.organization.id },
      ]);
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  } finally {
    await app.close();
    await admin.end();
    await rm(blobs, { recursive: true, force: true });
  }
});
