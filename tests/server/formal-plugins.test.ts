import * as Y from "yjs";
import {
  collectionStore,
  readCollection,
} from "../../packages/content/collection-data.js";
import { encodeWorkbook } from "../../server/modules/platform/workbook.js";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { buildApp } from "../../server/src/app.js";
import { pool } from "../../server/src/db.js";
import {
  createOrgMapIntegration,
  createPlatformWorker,
} from "../../server/integration/index.js";
import { fromPlainText } from "../../packages/content/index.js";

const origin = "http://formal-plugins.localhost:5368";
process.env.ALLOWED_ORIGINS = origin;
after(() => pool.end());

test("formal plugins preserve tenant scope, interoperable goal types and aggregate-only practice", async () => {
  const directory = await mkdtemp(join(tmpdir(), "orgmap-formal-"));
  const app = await buildApp(
    [createOrgMapIntegration({ blobsDirectory: directory })],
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
    const responsibility = randomUUID();
    const definition = {
      purpose: fromPlainText("Atender solicitações"),
      requirements: fromPlainText("Conhecer o fluxo"),
      responsibilities: [{ id: responsibility, text: "Resolver solicitações" }],
    };
    ok(await call("POST", "/collaboration/settings", { enabled: ["pages"] }));
    const reference = ok(
      await call("POST", "/collaboration/rooms", {
        kind: "page",
        title: "Manual do atendimento",
      }),
      201,
    );
    const profile = ok(
      await call("POST", "/positions/profiles", {
        title: "Analista",
        family: "Atendimento",
        definition,
        basePageId: reference.id,
        salary: { minimum: 2000, maximum: 4000, currency: "BRL" },
      }),
    );
    assert.equal(
      ok(await call("GET", "/positions/profiles/" + profile.id)).basePage.id,
      reference.id,
    );
    ok(await call("POST", "/collaboration/settings", { enabled: [] }));
    assert.equal(
      ok(await call("GET", "/positions/profiles/" + profile.id)).basePage,
      null,
    );
    ok(await call("POST", "/collaboration/settings", { enabled: ["pages"] }));
    const publishedCatalog = ok(
      await call("POST", "/positions/base-catalog", {}),
    );
    const page = publishedCatalog.pages[0];
    assert.equal(page.records, 1);
    const catalog = ok(await call("GET", "/collaboration"));
    assert.equal(
      catalog.rooms.find((room: any) => room.id === page.id).managedBy,
      "positions",
    );
    const recordPath =
      "/collaboration/rooms/" +
      page.id +
      "/records/" +
      page.collectionId +
      "." +
      profile.id;
    const previousRecord = ok(await call("GET", recordPath));
    assert.equal(
      (
        await call("POST", "/collaboration/rooms/" + page.id + "/lock", {
          locked: false,
        })
      ).statusCode,
      403,
    );
    async function catalogRows() {
      const snapshot = ok(await call("GET", "/collaboration/rooms/" + page.id));
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, Buffer.from(snapshot.updates[0], "base64"));
        return readCollection(collectionStore(doc).get(page.collectionId));
      } finally {
        doc.destroy();
      }
    }
    const initialRows = await catalogRows();
    assert.deepEqual(
      initialRows?.rows.map((row) => [row.id, row.name]),
      [[profile.id, "Analista"]],
    );
    assert.doesNotMatch(JSON.stringify(initialRows), /2000|4000|sal.r/i);
    const baseRule = ok(
      await call("POST", "/collaboration/automations", {
        action: "create",
        name: "Alteração de ficha",
        rule: {
          scope: "database",
          event: "record.updated",
          condition: "any",
          roomId: page.id,
          targetId: page.collectionId,
          action: "history",
          destinationId: null,
        },
      }),
    ).rule;
    const head = ok(
      await call("POST", "/organogram/positions", {
        label: "Gestão",
        unitId: unit.id,
        head: true,
      }),
    );
    const seat = ok(
      await call("POST", "/organogram/positions", {
        label: "Analista de atendimento",
        unitId: unit.id,
        profileId: profile.id,
        reportsTo: head.id,
      }),
    );
    assert.equal(
      ok(await call("GET", "/organogram")).positions.find(
        (p: any) => p.id === seat.id,
      ).memberId,
      null,
    );
    async function currentRevision() {
      return Number(ok(await call("GET", "/organogram")).revision);
    }
    ok(
      await call(
        "POST",
        "/organogram/positions/" + seat.id + "/occupancy",
        { memberId: org.membership.id },
        await currentRevision(),
      ),
    );
    assert.equal(
      ok(await call("GET", "/positions/profiles/" + profile.id)).occupancy
        .occupied,
      1,
    );
    const invalid = await call(
      "PATCH",
      "/organogram/positions/" + head.id,
      { label: "Gestão", unitId: unit.id, reportsTo: seat.id, head: true },
      await currentRevision(),
    );
    assert.equal(invalid.statusCode, 422, invalid.body);
    const transferRevision = await currentRevision();
    ok(
      await call(
        "POST",
        "/organogram/positions/" + head.id + "/transfer",
        { source: seat.id },
        transferRevision,
      ),
    );
    assert.equal(
      (
        await call(
          "POST",
          "/organogram/positions/" + seat.id + "/transfer",
          { source: head.id },
          transferRevision,
        )
      ).statusCode,
      409,
    );
    ok(
      await call(
        "POST",
        "/organogram/positions/" + seat.id + "/transfer",
        { source: head.id },
        await currentRevision(),
      ),
    );

    const capture = ok(
      await call("POST", "/organogram/captures", { label: "Antes da mudança" }),
    );
    assert.equal(
      ok(await call("GET", "/organogram/captures/" + capture.id)).data.units[0]
        .name,
      "Operações",
    );

    const period = ok(
      await call("POST", "/goal-periods", {
        title: "Ciclo fictício",
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
      }),
      201,
    );
    const root = {
      ownerType: "MEMBER",
      ownerId: org.membership.id,
      periodIds: [period.id],
    };
    const okr = ok(
      await call("POST", "/goals", { ...root, title: "OKR preservado" }),
      201,
    );
    assert.equal(okr.goalKind, "OKR");
    const measure = {
      indicator: "Atendimentos",
      unit: "chamados",
      initialValue: "0",
      targetValue: "100",
    };
    const metric = ok(
      await call("POST", "/goals", {
        ...root,
        title: "Meta tradicional",
        goalKind: "METRIC",
        measure,
        formalUnitId: unit.id,
        parentId: okr.id,
      }),
      201,
    );
    const milestone = ok(
      await call("POST", "/goals", {
        ...root,
        title: "Concluir etapa",
        goalKind: "MILESTONE",
      }),
      201,
    );
    const checklist = ok(
      await call("POST", "/goals", {
        ...root,
        title: "Lista de entregas",
        goalKind: "CHECKLIST",
        steps: ["Entregar primeira parte", "Entregar segunda parte"],
      }),
      201,
    );
    assert.equal(checklist.keyResults.length, 2);
    const first = checklist.keyResults[0];
    assert.equal(
      ok(
        await call(
          "POST",
          "/goals/" + checklist.id + "/key-results/" + first.id + "/progress",
          { value: true },
          first.version,
        ),
      ).progress.display,
      50,
    );
    assert.equal(metric.goalKind, "METRIC");
    assert.equal(metric.formalUnitId, unit.id);
    assert.equal(metric.parentId, okr.id);
    const [indicator] = metric.keyResults;
    const updated = ok(
      await call(
        "POST",
        "/goals/" + metric.id + "/key-results/" + indicator.id + "/progress",
        { value: "37", comment: "Medição fictícia" },
        indicator.version,
      ),
    );
    assert.equal(updated.progress.display, 37);
    assert.equal(
      ok(
        await call(
          "POST",
          "/goals/" +
            milestone.id +
            "/key-results/" +
            milestone.keyResults[0].id +
            "/progress",
          { value: true },
          milestone.keyResults[0].version,
        ),
      ).progress.display,
      100,
    );
    assert.deepEqual(
      ok(await call("GET", "/goals?formalUnitId=" + unit.id)).items.map(
        (m: any) => m.id,
      ),
      [metric.id],
    );
    const pattern = ok(
      await call("POST", "/goals/patterns", {
        title: "Padrão do analista",
        profileId: profile.id,
        measure,
      }),
    );
    const assignment = { memberId: org.membership.id, periodId: period.id };
    const instance = ok(
      await call(
        "POST",
        "/goals/patterns/" + pattern.id + "/instantiate",
        assignment,
      ),
    );
    assert.equal(instance.goalKind, "METRIC");
    assert.equal(instance.patternOrigin.version, 1);
    assert.equal(
      ok(
        await call(
          "POST",
          "/goals/patterns/" + pattern.id + "/instantiate",
          assignment,
        ),
      ).id,
      instance.id,
    );
    await toggle({ organogram: false, positions: false });
    assert.equal((await call("GET", "/positions")).statusCode, 403);
    assert.equal(
      ok(await call("GET", "/goals/" + metric.id)).formalUnitId,
      null,
    );
    assert.equal(
      ok(await call("GET", "/goals/" + instance.id)).patternOrigin,
      null,
    );
    await toggle({ organogram: true, positions: true });
    assert.equal(
      ok(await call("GET", "/goals/" + metric.id)).formalUnitId,
      unit.id,
    );
    const persisted = ok(await call("GET", "/administration/settings"));
    ok(
      await call(
        "PUT",
        "/administration/settings",
        {
          settings: {
            ...persisted.settings,
            goalModes: { cascade: false, formalUnit: false, patterns: true },
          },
        },
        persisted.version,
      ),
    );
    assert.equal(
      (
        await call("POST", "/goals", {
          ...root,
          title: "Novo vínculo bloqueado",
          parentId: okr.id,
        })
      ).statusCode,
      422,
    );
    assert.equal(ok(await call("GET", "/goals/" + metric.id)).parentId, okr.id);

    const workbook = encodeWorkbook(
      {
        sheets: [
          {
            name: "Organograma",
            columns: ["nivel", "unidade", "posicao", "chave", "reporte"],
            rows: [
              ["Diretoria", "Atendimento", "Liderança", "001", null],
              ["Diretoria", "Atendimento", "Analista", "002", "001"],
            ],
          },
        ],
      },
      "XLSX",
    );
    const tabular = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "estrutura.xlsx",
        workbookBase64: workbook.toString("base64"),
      }),
    );
    assert.deepEqual(tabular.plan.conflicts, []);
    assert.equal(tabular.rows[0].positionKey, "001");
    assert.equal(tabular.rows[1].reportsTo, "001");
    const row = {
      level: "Diretoria",
      unit: "Comercial",
      position: "Gestão comercial",
      positionKey: "comercial",
    };
    const draft = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "ficcao.csv",
        rows: [row, { ...row, position: "Duplicada" }],
      }),
    );
    assert.equal(draft.plan.conflicts.length, 1);
    assert.equal(
      (
        await call(
          "POST",
          "/organogram/imports/" + draft.id + "/publish",
          {},
          draft.version,
        )
      ).statusCode,
      422,
    );
    const corrected = ok(
      await call(
        "PATCH",
        "/organogram/imports/" + draft.id,
        [row],
        draft.version,
      ),
    );
    const draftUrl = "/organogram/imports/" + draft.id + "/publish";
    const initialPublish = ok(
      await call("POST", draftUrl, {}, corrected.version),
    );
    assert.equal(initialPublish.stage, "PUBLISHED");
    assert.equal(
      ok(await call("POST", draftUrl, {}, corrected.version)).stage,
      "PUBLISHED",
    );
    assert.equal(
      ok(await call("GET", "/organogram")).units.filter(
        (u: any) => u.name === "Comercial",
      ).length,
      1,
    );
    const legacyName = { ...row, unit: "comercial legado" };
    const namedDraft = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "departamentos.csv",
        rows: [legacyName],
      }),
    );
    const fixed = ok(
      await call(
        "PATCH",
        "/organogram/imports/" + namedDraft.id,
        { rows: [{ ...legacyName, unit: "Comercial" }], remember: true },
        namedDraft.version,
      ),
    );
    ok(
      await call(
        "POST",
        "/organogram/imports/" + namedDraft.id + "/publish",
        {},
        fixed.version,
      ),
    );
    const recurring = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "departamentos.csv",
        rows: [legacyName],
      }),
    );
    assert.deepEqual(recurring.plan.suggestions, [
      { field: "unit", from: "comercial legado", to: "Comercial" },
    ]);
    assert.equal(recurring.rows[0].unit, "comercial legado");
    const positionsBefore = ok(await call("GET", "/organogram")).positions;
    const stable = initialPublish.positionBindings[row.positionKey];
    assert.ok(positionsBefore.some((p: any) => p.id === stable));
    const reimport = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "ficcao.csv",
        rows: [
          {
            ...row,
            position: "Coordenação comercial",
            memberId: org.membership.id,
            profileId: profile.id,
            unit: "Atendimento comercial",
          },
        ],
      }),
    );
    assert.equal(reimport.plan.updates, 1);
    ok(
      await call(
        "POST",
        "/organogram/imports/" + reimport.id + "/publish",
        {},
        reimport.version,
      ),
    );
    const afterImport = ok(await call("GET", "/organogram")).positions;
    const newValues = afterImport.find((p: any) => p.id === stable);
    assert.equal(afterImport.length, positionsBefore.length);
    assert.equal(newValues.label, "Coordenação comercial");
    assert.equal(newValues.memberId, org.membership.id);
    assert.equal(newValues.profileId, profile.id);
    const noMemberColumn = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "ficcao.csv",
        rows: [
          {
            ...row,
            position: "Coordenação regional",
            unit: "Atendimento comercial",
          },
        ],
      }),
    );
    ok(
      await call(
        "POST",
        "/organogram/imports/" + noMemberColumn.id + "/publish",
        {},
        noMemberColumn.version,
      ),
    );
    assert.equal(
      ok(await call("GET", "/organogram")).positions.find(
        (p: any) => p.id === stable,
      ).memberId,
      org.membership.id,
    );
    const fromDocument = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "estrutura.pdf",
        rows: [{ ...row, sourcePage: 3 }],
        evidence: {
          name: "estrutura.pdf",
          format: "PDF",
          pages: [
            {
              number: 3,
              lines: ["Unidade: Comercial", "Posição: Gestão comercial"],
            },
          ],
        },
      }),
    );
    const docEdit = ok(
      await call(
        "PATCH",
        "/organogram/imports/" + fromDocument.id,
        [{ ...row, sourcePage: 3 }],
        fromDocument.version,
      ),
    );
    assert.equal(docEdit.plan.evidence.pages[0].number, 3);
    assert.equal(
      docEdit.plan.evidence.pages[0].lines[1],
      "Posição: Gestão comercial",
    );
    const retry = ok(
      await call("POST", "/organogram/imports", {
        sourceName: "job.csv",
        rows: [{ ...row, unit: "Planejamento" }],
      }),
    );
    const queuedInput = {
      resourceId: retry.id,
      document: {
        schemaVersion: "orgmap-transfer-v1",
        resourceType: "organogram-draft",
        kind: "FORMAL_STRUCTURE",
        records: [{ id: retry.id, version: retry.version }],
        manifest: {
          coverage: "Rascunho de organograma",
          estimated: false,
          recordCount: 1,
        },
      },
    };
    const preview = ok(
      await call("POST", "/platform/imports/preview", queuedInput),
    );
    const queued = ok(
      await call("POST", "/platform/imports", {
        ...queuedInput,
        planHash: preview.planHash,
      }),
      202,
    );
    const worker = await createPlatformWorker({ blobsDirectory: directory });
    assert.equal(
      await worker.runJob(org.organization.id, org.membership.id),
      true,
    );
    const completed = ok(await call("GET", "/platform/jobs/" + queued.id));
    assert.equal(completed.state, "COMPLETED", JSON.stringify(completed));
    assert.ok(
      ok(await call("GET", "/organogram")).units.some(
        (u: any) => u.name === "Planejamento",
      ),
    );

    const other = await actor("Outra organização");
    const otherOrg = ok(
      await other.call("POST", "/organizations", {
        name: "Outro espaço fictício",
      }),
      201,
    );
    assert.equal(
      (await other.call("GET", base + "/organogram")).statusCode,
      404,
    );
    const otherBase = "/organizations/" + otherOrg.organization.id;
    const otherSettings = ok(
      await other.call("GET", otherBase + "/administration/settings"),
    );
    ok(
      await other.call(
        "PUT",
        otherBase + "/administration/settings",
        {
          settings: {
            ...otherSettings.settings,
            modules: { ...otherSettings.settings.modules, positions: true },
          },
        },
        otherSettings.version,
      ),
    );
    assert.equal(
      (await other.call("GET", otherBase + "/positions/profiles/" + profile.id))
        .statusCode,
      404,
    );

    const participants = [{ person: owner, memberId: org.membership.id }];
    for (let index = 0; index < 4; index++) {
      const person = await actor("Participante fictício " + index),
        memberId = randomUUID();
      await admin.query(
        "INSERT INTO members(organization_id,id,account_id,org_role) SELECT $1,$2,id,'MEMBER' FROM accounts WHERE email=$3",
        [org.organization.id, memberId, person.email],
      );
      const position = ok(
        await call("POST", "/organogram/positions", {
          label: "Posição " + index,
          unitId: unit.id,
          profileId: profile.id,
        }),
      );
      ok(
        await call(
          "POST",
          "/organogram/positions/" + position.id + "/occupancy",
          { memberId },
          await currentRevision(),
        ),
      );
      participants.push({ person, memberId });
    }
    const delegation = ok(
      await call("POST", "/administration/grants", {
        memberId: participants[1].memberId,
        action: "organogram.manage",
      }),
      201,
    );
    assert.equal(
      ok(await participants[1].person.call("GET", base + "/organogram"))
        .capabilities.manage,
      true,
    );
    ok(
      await call(
        "POST",
        "/administration/grants/" + delegation.id + "/revoke",
        {},
        delegation.version,
      ),
    );
    assert.equal(
      ok(await participants[1].person.call("GET", base + "/organogram"))
        .capabilities.manage,
      false,
    );
    assert.equal(
      ok(
        await participants[1].person.call(
          "GET",
          base + "/positions/profiles/" + profile.id,
        ),
      ).salary,
      undefined,
    );
    const sparse = ok(
      await call("POST", "/positions/practice", {
        profileId: profile.id,
        title: "Amostra insuficiente",
      }),
    );
    ok(
      await call("POST", "/positions/practice/" + sparse.id + "/answer", {
        answers: { [responsibility]: 2 },
      }),
    );
    ok(await call("POST", "/positions/practice/" + sparse.id + "/close", {}));
    assert.equal(
      ok(await call("GET", "/positions/practice/" + sparse.id + "/result"))
        .available,
      false,
    );
    const cycle = ok(
      await call("POST", "/positions/practice", {
        profileId: profile.id,
        title: "Escuta do cargo",
      }),
    );
    for (const [index, { person }] of participants.entries()) {
      const answer = await person.call(
        "POST",
        base + "/positions/practice/" + cycle.id + "/answer",
        {
          answers: { [responsibility]: 2 },
          otherTopics: [
            "Treinar colegas",
            ...(index === 0 ? ["Observação rara"] : []),
          ],
        },
      );
      assert.equal(ok(answer).accepted, true);
    }
    ok(await call("POST", "/positions/practice/" + cycle.id + "/close", {}));
    const result = ok(
      await call("GET", "/positions/practice/" + cycle.id + "/result"),
    );
    assert.equal(result.available, true);
    assert.deepEqual(result.items, [{ id: responsibility, frequency: "100" }]);
    assert.deepEqual(result.otherTopics, ["treinar colegas"]);
    for (const participant of participants)
      assert.ok(!JSON.stringify(result).includes(participant.memberId));
    assert.equal(
      (
        await participants[1].person.call(
          "GET",
          base + "/positions/practice/" + cycle.id + "/result",
        )
      ).statusCode,
      403,
    );
    const { rootCircleId } = ok(await call("GET", "/bootstrap"));
    const amended = {
      ...definition,
      requirements: fromPlainText("Conhecer os fluxos formal e vivo"),
    };
    const revision = ok(
      await call("POST", "/positions/practice/" + cycle.id + "/proposals", {
        circleId: rootCircleId,
        definition: amended,
        reason:
          "O agregado indica uma responsabilidade que precisa ser esclarecida.",
      }),
    );
    const proposalPath = "/proposals/" + revision.proposalId;
    const pendingApply = await call(
      "POST",
      "/positions/revisions/" + revision.id + "/apply",
      {},
    );
    assert.equal(pendingApply.statusCode, 409, pendingApply.body);
    async function consent(proposalPath: string) {
      ok(await call("POST", proposalPath + "/actions/submit", {}, 1));
      ok(await call("POST", proposalPath + "/votes", { choice: "CONSENT" }, 2));
      for (const phase of ["CLARIFY", "REACT", "OBJECT", "DECIDE"]) {
        ok(
          await call(
            "POST",
            proposalPath + "/actions/step",
            { step: phase },
            2,
          ),
        );
      }
      ok(
        await call(
          "POST",
          proposalPath + "/actions/decide",
          { verdict: "ADOPT", reason: "Consentimento em teste" },
          2,
        ),
      );
      ok(await call("POST", proposalPath + "/actions/apply", {}, 3));
    }
    await consent(proposalPath);
    assert.equal(
      ok(
        await call(
          "POST",
          "/positions/revisions/" + revision.id + "/apply",
          {},
        ),
      ).applied,
      true,
    );
    assert.equal(
      ok(await call("GET", "/positions/profiles/" + profile.id)).version,
      2,
    );
    const runs = ok(await call("GET", "/collaboration/automations")).runs;
    assert.ok(
      runs.some(
        (run: any) =>
          run.ruleId === baseRule.id && run.event === "record.updated",
      ),
    );
    const record = ok(await call("GET", recordPath));
    const recordDoc = new Y.Doc();
    try {
      Y.applyUpdate(
        recordDoc,
        Buffer.from(previousRecord.updates[0], "base64"),
      );
      Y.applyUpdate(recordDoc, Buffer.from(record.updates[0], "base64"));
      assert.match(
        recordDoc.getXmlFragment("default").toString(),
        /fluxos formal e vivo/,
      );
      assert.doesNotMatch(
        recordDoc.getXmlFragment("default").toString(),
        /2000|4000|Conhecer o fluxo</,
      );
    } finally {
      recordDoc.destroy();
    }
    const planned = ok(
      await call(
        "POST",
        "/organogram/scenarios",
        {
          label: "Estrutura prevista para atendimento",
          plannedFor: "2027-02-01",
          reason: "Reorganizar a coordenação",
          circleId: rootCircleId,
          units: [{ id: unit.id, name: "Operações integradas" }],
          positions: [{ id: seat.id, label: "Analista de operações" }],
        },
        await currentRevision(),
      ),
    );
    const scenarioPath = "/organogram/scenarios/" + planned.id;
    const model = ok(await call("GET", scenarioPath));
    assert.equal(
      model.data.before.units.find((u: any) => u.id === unit.id).name,
      "Operações",
    );
    assert.equal(
      model.data.after.units.find((u: any) => u.id === unit.id).name,
      "Operações integradas",
    );
    assert.equal(
      ok(await call("GET", "/organogram")).units.find(
        (u: any) => u.id === unit.id,
      ).name,
      "Operações",
    );
    assert.equal(
      (await call("POST", scenarioPath + "/apply", {})).statusCode,
      409,
    );
    assert.equal(
      (await call("GET", "/organogram/captures/" + planned.id)).statusCode,
      404,
    );
    assert.equal(
      (await other.call("GET", base + scenarioPath)).statusCode,
      404,
    );
    const alternative = ok(
      await call(
        "POST",
        "/organogram/scenarios",
        {
          label: "Arranjo alternativo",
          previousScenarioId: planned.id,
          plannedFor: "2027-03-05",
          circleId: rootCircleId,
          reason: "Comparar outra organização do trabalho.",
          positions: [{ id: seat.id, label: "Analista de processos" }],
        },
        await currentRevision(),
      ),
    );
    const alternativePath = "/organogram/scenarios/" + alternative.id;
    const alternateBefore = ok(await call("GET", alternativePath));
    assert.equal(alternateBefore.previous.id, planned.id);
    assert.equal(alternateBefore.data.previousScenarioId, undefined);
    assert.notEqual(alternateBefore.proposal.id, model.proposal.id);
    assert.equal((await call("POST", alternativePath + "/apply", {})).statusCode, 409);
    await consent("/proposals/" + model.proposal.id);
    const applied = ok(await call("POST", scenarioPath + "/apply", {}));
    assert.ok(applied.appliedAt);
    assert.equal(
      ok(await call("POST", scenarioPath + "/apply", {})).appliedAt,
      applied.appliedAt,
    );
    const current = ok(await call("GET", "/organogram"));
    assert.equal(
      current.units.find((u: any) => u.id === unit.id).name,
      "Operações integradas",
    );
    assert.equal(
      current.positions.find((p: any) => p.id === seat.id).label,
      "Analista de operações",
    );
    await consent("/proposals/" + alternateBefore.proposal.id);
    assert.equal(ok(await call("GET", alternativePath)).stale, true);
    const stale = await call("POST", alternativePath + "/apply", {});
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().error.code, "ORGANOGRAM_SCENARIO_STALE");

    const levelsBefore = ok(await call("GET", "/organogram")).levels;
    const spare = ok(
      await call("POST", "/organogram/levels", {
        name: "Núcleo auxiliar",
        depth: 15,
      }),
    );
    const order = [spare.id, ...levelsBefore.map((item: any) => item.id)];
    ok(
      await call(
        "POST",
        "/organogram/levels/order",
        { ids: order },
        await currentRevision(),
      ),
    );
    assert.deepEqual(
      ok(await call("GET", "/organogram")).levels.map((item: any) => item.id),
      order,
    );
    assert.equal(
      (
        await call(
          "DELETE",
          "/organogram/levels/" + level.id,
          undefined,
          await currentRevision(),
        )
      ).statusCode,
      409,
    );
    ok(
      await call(
        "DELETE",
        "/organogram/levels/" + spare.id,
        undefined,
        await currentRevision(),
      ),
    );

    const scheduledSeat = ok(
      await call("POST", "/organogram/positions", {
        label: "Apoio previsto",
        unitId: unit.id,
      }),
    );
    const future = new Date(Date.now() + 86_400_000).toISOString();
    ok(
      await call(
        "POST",
        "/organogram/positions/" + scheduledSeat.id + "/occupancy",
        {
          memberId: org.membership.id,
          effectiveAt: future,
        },
        await currentRevision(),
      ),
    );
    assert.equal(
      ok(await call("GET", "/organogram")).positions.find(
        (p: any) => p.id === scheduledSeat.id,
      ).memberId,
      null,
    );
    assert.equal(
      ok(
        await call(
          "GET",
          "/organogram/positions/" + scheduledSeat.id + "/occupancies",
        ),
      ).items[0].startsAt,
      future,
    );
    const conflicting = await call(
      "POST",
      "/organogram/positions/" + scheduledSeat.id + "/occupancy",
      {
        memberId: participants[1].memberId,
      },
      await currentRevision(),
    );
    assert.equal(conflicting.json().error.code, "OCCUPANCY_SCHEDULE_CONFLICT");

    const numericField = ok(
      await call("POST", "/positions/fields", {
        label: "Jornada semanal",
        type: "TEXT",
      }),
    );
    const legacy = ok(
      await call("POST", "/positions/profiles", {
        title: "Apoio legado",
        family: "Atendimento",
        definition,
        fields: { [numericField.id]: "24,5" },
      }),
    );
    const fieldPath = "/positions/fields/" + numericField.id;
    const changeField = {
      definition: { label: "Horas semanais", type: "NUMBER" },
    };
    const fieldPreview = ok(
      await call("POST", fieldPath + "/preview", changeField),
    );
    assert.deepEqual(
      fieldPreview.items.map((row: any) => [row.before, row.after]),
      [["24,5", 24.5]],
    );
    ok(await call("PATCH", fieldPath, changeField));
    assert.equal(
      ok(await call("GET", "/positions/profiles/" + legacy.id)).fieldValues[
        numericField.id
      ],
      24.5,
    );
  } finally {
    await admin.end();
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
