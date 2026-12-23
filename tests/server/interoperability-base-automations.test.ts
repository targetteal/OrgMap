import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import * as Y from "yjs";
import { childMap, collectionStore, writeCollection } from "../../packages/content/collection-data.js";
import { pagePropertiesRoot } from "../../packages/contracts/page-properties.js";
import { createOrgMapIntegration } from "../../server/integration/index.js";
import { presentBaseAutomation } from "../../server/modules/collaboration/automation-payload.js";
import { InteroperabilityDeliveryWorker } from "../../server/modules/interoperability/delivery-worker.js";
import type { DeliveryConfigurations } from "../../server/modules/interoperability/delivery.js";
import { verifyWebhook } from "../../server/modules/interoperability/webhook.js";
import { buildApp } from "../../server/src/app.js";
import { pool } from "../../server/src/db.js";
import type { ModuleRuntime } from "../../server/src/runtime.js";

const directory = await mkdtemp(join(tmpdir(), "orgmap-base-webhook-"));
const configuration: DeliveryConfigurations = {};
const managedCalls: Array<{ endpoint: string; secret: string; eventId: string; payload: Buffer; headers?: Record<string, string> }> = [];
const baseWebhookTransport = async (endpoint: string, secret: string, eventId: string, payload: Buffer, headers?: Record<string, string>) => {
  managedCalls.push({ endpoint, secret, eventId, payload, headers });
  return { ok: true, status: 204, durationMs: 3, error: null, notSent: false };
};
process.env.ORGMAP_BASE_WEBHOOK_KEY_FILE = join(directory, "base-webhook.key");
let core!: ModuleRuntime;
const app = await buildApp(
  [
    createOrgMapIntegration({ deliveries: configuration, blobsDirectory: directory, baseWebhookTransport }),
    async (_app, runtime) => { core = runtime; },
  ],
  { migrationMaxPrefix: 999 },
);

after(async () => {
  await app.close();
  await pool.end();
  await rm(directory, { recursive: true, force: true });
});

type Actor = { cookie: string; csrf: string };

function request(
  method: "GET" | "POST",
  path: string,
  actor?: Actor,
  payload?: Record<string, unknown>,
  idempotencyKey: string = randomUUID(),
) {
  return app.inject({
    method,
    url: "/api/v1" + path,
    headers: {
      origin: "http://localhost:5173",
      "idempotency-key": idempotencyKey,
      ...(actor && { cookie: actor.cookie, "x-csrf-token": actor.csrf }),
    },
    payload,
  });
}

function data(response: Awaited<ReturnType<typeof request>>, status = 200) {
  assert.equal(response.statusCode, status, response.body);
  return response.json().data;
}

async function register(displayName: string): Promise<Actor & { accountId: string }> {
  const response = await request("POST", "/auth/register", undefined, {
    email: randomUUID() + "@example.test",
    password: "base-webhook-synthetic-test-123",
    displayName,
  });
  const { account, csrfToken } = data(response, 201);
  const session = response.cookies.find((cookie) => cookie.name === "orgmap_session");
  assert.ok(session);
  return {
    accountId: account.id,
    cookie: session.name + "=" + session.value,
    csrf: csrfToken,
  };
}

async function expectStatus(
  response: ReturnType<typeof request>,
  expected: number,
) {
  const result = await response;
  assert.equal(result.statusCode, expected, result.body);
}

test("an edit to a shared Base page delivers a signed webhook and records delivery in history", async (t) => {
  const secret = "base-webhook-test-synthetic-secret";
  const received: { eventId: string; body: unknown }[] = [];
  const rejected: unknown[] = [];
  const receiver = createServer(async (req, res) => {
    try {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/receive");
      const chunks = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const bytes = Buffer.concat(chunks);
      const eventId = String(req.headers["x-orgmap-event-id"]);
      verifyWebhook(
        secret,
        eventId,
        Number(req.headers["x-orgmap-timestamp"]),
        bytes,
        String(req.headers["x-orgmap-signature"]),
      );
      received.push({ eventId, body: JSON.parse(bytes.toString("utf8")) });
      res.writeHead(204).end();
    } catch (error) {
      rejected.push(error);
      res.writeHead(400).end();
    }
  }).listen(0, "127.0.0.1");
  await once(receiver, "listening");
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      receiver.close((error) => error ? reject(error) : resolve()),
    );
  });
  const address = receiver.address();
  assert.ok(address && typeof address === "object");

  const owner = await register("Base webhook owner");
  const organization = data(await request("POST", "/organizations", owner, {
    name: "Synthetic Base automations",
  }), 201);
  const orgId = organization.organization.id;
  const memberId = organization.membership.id;
  const root = "/organizations/" + orgId;
  const base = root + "/collaboration";

  const { connection } = data(await request("POST", root + "/interoperability/connections", owner, {
    provider: "LOCAL",
    label: "Loopback receiver",
  }));
  configuration[orgId + ":" + connection.id] = {
    endpoint: "http://127.0.0.1:" + address.port + "/receive",
    secret,
    baseAutomations: true,
    allowLocalHttp: true,
  };

  data(await request("POST", base + "/settings", owner, {
    plugin: "pages",
    active: true,
  }));
  const title = "Synthetic page";
  const { id: pageId } = data(await request("POST", base + "/rooms", owner, {
    kind: "page",
    title,
  }), 201);
  const automationPath = base + "/automations";
  const history = async () => data(await request("GET", automationPath, owner));
  const createRule = (rule: Record<string, unknown>, actor: Actor = owner) =>
    request("POST", automationPath, actor, { action: "create", rule });
  const changeRule = async (action: "pause" | "resume" | "remove", ruleId: string) =>
    data(await request("POST", automationPath, owner, { action, ruleId }));
  const rename = async (id: string, before: string, after: string) =>
    data(await request("POST", base + "/rooms/" + id + "/rename", owner, {
      title: after,
      expectedTitle: before,
    }));
  const pageRule = {
    scope: "page",
    roomId: pageId,
    targetId: pageId,
    event: "page.updated",
    condition: "any",
    action: "webhook",
    destinationId: connection.id,
  };

  await t.test("configured connections must opt into Base automation delivery", async () => {
    const { connection: noOptIn } = data(await request("POST", root + "/interoperability/connections", owner, {
      provider: "LOCAL",
      label: "Local connection without Base opt-in",
    }));
    configuration[orgId + ":" + noOptIn.id] = {
      endpoint: "http://127.0.0.1:" + address.port + "/receive",
      secret,
      allowLocalHttp: true,
    };
    const initial = await history();
    assert.deepEqual(initial.destinations, [{ id: connection.id, label: connection.label }]);
    await expectStatus(createRule({ ...pageRule, destinationId: noOptIn.id }), 404);
    assert.deepEqual((await history()).rules, []);
  });

  await t.test("an organization member cannot read or create automations", async () => {
    const member = await register("Base webhook member");
    data(await request("POST", root + "/members", owner, { accountId: member.accountId }), 201);
    await expectStatus(request("GET", automationPath, member), 403);
    await expectStatus(createRule(pageRule, member), 403);
  });

  const { rule } = data(await createRule(pageRule));
  const worker = new InteroperabilityDeliveryWorker({
    withContext: core.withWorkerContext,
    configuration,
  });

  await t.test("a paused rule ignores a shared page edit and resumes explicitly", async () => {
    assert.equal((await changeRule("pause", rule.id)).rule.state, "paused");
    await rename(pageId, title, "Edit while paused");
    assert.deepEqual((await history()).runs, []);
    assert.equal(await worker.runDelivery(orgId, memberId), false);
    assert.deepEqual(received, []);
    assert.equal((await changeRule("resume", rule.id)).rule.state, "active");
  });

  await rename(pageId, "Edit while paused", "Edited synthetic title");
  const queued = data(await request("GET", automationPath, owner));
  assert.equal(queued.runs.length, 1);
  const [run] = queued.runs;
  assert.equal(run.ruleId, rule.id);
  assert.equal(run.event, "page.updated");
  assert.equal(run.status, "pending");
  assert.ok(run.deliveryId);
  assert.deepEqual(received, []);

  assert.equal(await worker.runDelivery(orgId, memberId), true);
  assert.deepEqual(rejected, []);
  assert.deepEqual(received, [{
    eventId: "base.automation:" + run.id,
    body: {
      event: "page.updated",
      runId: run.id,
      ruleId: rule.id,
      occurredAt: run.occurredAt,
      pageId,
    },
  }]);

  const completed = data(await request("GET", automationPath, owner));
  assert.deepEqual(completed.runs, [{ ...run, status: "delivered" }]);
  assert.equal(await worker.runDelivery(orgId, memberId), false);
  assert.equal(received.length, 1);

  await t.test("personal pages reject scoped rules and do not activate organization rules", async () => {
    await changeRule("remove", rule.id);
    const privateTitle = "Synthetic personal page";
    const { id: privateId } = data(await request("POST", base + "/rooms", owner, {
      kind: "page",
      title: privateTitle,
      personal: true,
    }), 201);
    await expectStatus(createRule({ ...pageRule, roomId: privateId, targetId: privateId }), 404);
    const { rule: organizationRule } = data(await createRule({
      scope: "organization",
      event: "page.updated",
      action: "webhook",
      destinationId: connection.id,
    }));

    await rename(privateId, privateTitle, "Edited synthetic personal page");
    assert.deepEqual((await history()).runs, completed.runs);
    assert.equal(await worker.runDelivery(orgId, memberId), false);
    assert.equal(received.length, 1);

    // A shared edit proves that the same organization rule is active.
    await rename(pageId, "Edited synthetic title", "Edited shared control");
    const organizationRun = (await history()).runs.find(
      (candidate: { ruleId: string }) => candidate.ruleId === organizationRule.id,
    );
    assert.ok(organizationRun);
    assert.equal(organizationRun.status, "pending");
    assert.equal(await worker.runDelivery(orgId, memberId), true);
    assert.deepEqual(rejected, []);
    assert.deepEqual(received[1], {
      eventId: "base.automation:" + organizationRun.id,
      body: {
        event: "page.updated",
        runId: organizationRun.id,
        ruleId: organizationRule.id,
        occurredAt: organizationRun.occurredAt,
        pageId,
      },
    });
    const final = await history();
    assert.equal(final.runs.length, 2);
    assert.equal(final.runs.find((candidate: { id: string }) => candidate.id === organizationRun.id)?.status, "delivered");
  });
});

test("named automations replace triggers and actions atomically and retain run history", async () => {
  const owner = await register("Rules owner");
  const {organization} = data(await request("POST", "/organizations", owner, {name:"Grouped automation test"}), 201);
  const root = "/organizations/" + organization.id;
  const base = root + "/collaboration";
  const path = base + "/automations";
  const read = async () => data(await request("GET", path, owner));
  data(await request("POST", base + "/settings", owner, {plugin:"pages",active:true}));
  const {id:roomId} = data(await request("POST",base+"/rooms",owner,{kind:"page",title:"Draft"}),201);
  const {connection} = data(await request("POST",root+"/interoperability/connections",owner,{provider:"LOCAL",label:"For grouping only"}));
  configuration[organization.id+":"+connection.id]={baseAutomations:true,secret:"fixture-only",endpoint:"https://example.invalid/no-delivery"};
  const draft = {
    name:"Review changes",events:["page.updated","record.created"],destinations:[null,connection.id],
    rule:{scope:"page",event:"page.updated",condition:"self",roomId,targetId:roomId,action:"history",destinationId:null}
  };
  const {rule}=data(await request("POST",path,owner,{action:"create",...draft}));
  const group = async (count:number, state:string) => {
    const {rules}=await read();
    assert.equal(rules.length,count);
    for(const r of rules){assert.equal(r.groupId,rule.groupId);assert.equal(r.state,state)}
  };
  await group(4,"active");
  data(await request("POST",base+"/rooms/"+roomId+"/rename",owner,{title:"Ready",expectedTitle:"Draft"}));
  const first = await read();
  assert.equal(first.runs.length,2);
  for(const run of first.runs)assert.equal(run.groupId,rule.groupId);
  data(await request("POST",path,owner,{action:"pause",ruleId:rule.id}));
  await group(4,"paused");
  await expectStatus(request("POST",path,owner,{action:"edit",ruleId:rule.id,...draft,destinations:[null,randomUUID()]}),404);
  await group(4,"paused");
  const {rule:next}=data(await request("POST",path,owner,{...draft,action:"edit",name:"Renamed",ruleId:rule.id,destinations:[null]}));
  await group(2,"paused");
  assert.equal(next.name,"Renamed");
  assert.deepEqual((await read()).runs,first.runs);
  await expectStatus(request("POST",path,owner,{action:"resume",ruleId:rule.id}),404);
  data(await request("POST",path,owner,{action:"resume",ruleId:next.id}));
  await group(2,"active");
  data(await request("POST",path,owner,{action:"remove",ruleId:next.id}));
  await group(0,"removed");
});

test("organization owner manages a private destination with signed delivery and atomic revocation", async () => {
  managedCalls.length = 0;
  const owner = await register("Managed webhook owner");
  const member = await register("Managed webhook member");
  const { organization, membership } = data(await request("POST", "/organizations", owner, {
    name: "Managed webhook fixture",
  }), 201);
  const root = "/organizations/" + organization.id;
  const base = root + "/collaboration";
  const path = base + "/automations/destinations";
  const rules = base + "/automations";
  data(await request("POST", base + "/settings", owner, { plugin: "pages", active: true }));
  data(await request("POST", root + "/members", owner, { accountId: member.accountId }), 201);
  await expectStatus(request("GET", path, member), 403);
  await expectStatus(request("POST", path, member, {
    action: "create", label: "Forbidden", url: "https://receiver.example/hidden",
  }), 403);
  await expectStatus(request("POST", path, owner, {
    action: "create", label: "Internal", url: "https://127.0.0.1/hidden",
  }), 400);

  const receiver = "https://receiver.example/hidden?token=synthetic-private-token";
  const creation = { action: "create", label: "Receiver", url: receiver,
    headers: [{ name: "Authorization", value: "Bearer synthetic" }] };
  await expectStatus(request("POST", path, owner, {
    ...creation, headers: [{ name: "X-OrgMap-Signature", value: "invalid" }],
  }), 400);
  const key = randomUUID();
  const { destination, signingSecret } = data(await request("POST", path, owner, creation, key));
  assert.equal(typeof signingSecret, "string");
  assert.deepEqual(destination, {
    id: destination.id, label: "Receiver", maskedUrl: "https://receiver.example/…", state: "active", managed: true,
  });
  const replay = data(await request("POST", path, owner, creation, key));
  const listed = data(await request("GET", path, owner));
  assert.deepEqual(replay, { destination });
  assert.deepEqual(listed, { destinations: [destination] });
  assert.equal(data(await request("GET", root + "/interoperability", owner)).connections.length, 0);

  const result = data(await request("POST", path, owner, { action: "test", destinationId: destination.id }));
  assert.deepEqual(result, { result: { ok: true, status: 204, durationMs: 3, error: null } });
  const [probe] = managedCalls;
  assert.equal(probe.endpoint, receiver);
  assert.equal(probe.secret, signingSecret);
  assert.deepEqual(probe.headers, { Authorization: "Bearer synthetic" });
  assert.match(probe.eventId, /^base\.webhook\.test:/);
  const probePayload = JSON.parse(probe.payload.toString());
  assert.deepEqual(probePayload, { event: "webhook.test", test: true, occurredAt: probePayload.occurredAt });

  const { organization: other } = data(await request("POST", "/organizations", member, { name: "Isolation fixture" }), 201);
  const otherBase = "/organizations/" + other.id + "/collaboration";
  data(await request("POST", otherBase + "/settings", member, { plugin: "pages", active: true }));
  await expectStatus(request("POST", otherBase + "/automations/destinations", member, {
    action: "test", destinationId: destination.id,
  }), 404);
  assert.deepEqual(data(await request("GET", otherBase + "/automations/destinations", member)), { destinations: [] });

  const { id: roomId } = data(await request("POST", base + "/rooms", owner, { kind: "page", title: "Draft" }), 201);
  data(await request("POST", rules, owner, {
    action: "create", name: "Delivery and history", destinations: [null, destination.id],
    rule: { scope: "page", roomId, targetId: roomId, event: "page.updated", action: "history" },
  }));
  const rename = async (title: string, expectedTitle: string) =>
    data(await request("POST", base + "/rooms/" + roomId + "/rename", owner, { title, expectedTitle }));
  await rename("Ready", "Draft");
  const worker = new InteroperabilityDeliveryWorker({
    withContext: core.withWorkerContext, configuration, managedTransport: baseWebhookTransport,
  });
  assert.equal(await worker.runDelivery(organization.id, membership.id), true);
  const [testCall, delivery] = managedCalls;
  assert.equal(testCall, probe);
  assert.equal(delivery.endpoint, receiver);
  assert.equal(delivery.secret, signingSecret);
  assert.deepEqual(delivery.headers, probe.headers);
  assert.match(delivery.eventId, /^base\.automation:/);
  assert.equal(JSON.parse(delivery.payload.toString()).pageId, roomId);

  await rename("Queued", "Ready");
  data(await request("POST", path, owner, { action: "revoke", destinationId: destination.id }));
  assert.equal(await worker.runDelivery(organization.id, membership.id), false);
  assert.equal(managedCalls.length, 2);
  assert.deepEqual(data(await request("GET", path, owner)), { destinations: [{ ...destination, state: "revoked" }] });
  const automation = data(await request("GET", rules, owner));
  assert.equal(automation.rules.length, 2);
  assert.ok(automation.rules.every((rule: { state: string }) => rule.state === "paused"));
  assert.deepEqual(automation.destinations, []);
  assert.ok(automation.runs.some((run: { status: string }) => run.status === "revoked"));
  await expectStatus(request("POST", path, owner, { action: "test", destinationId: destination.id }), 404);
});

test("webhook content is opt-in, scoped, and projected at dispatch from the shared root", async t => {
  managedCalls.length = 0;
  const owner = await register("Automation fields owner");
  const { organization, membership } = data(await request("POST", "/organizations", owner, {
    name: "Webhook field fixture",
  }), 201);
  const base = "/organizations/" + organization.id + "/collaboration";
  const rules = base + "/automations";
  data(await request("POST", base + "/settings", owner, { plugin: "pages", active: true }));
  const { destination } = data(await request("POST", rules + "/destinations", owner, {
    action: "create", label: "Fields receiver", url: "https://receiver.example/test",
  }));
  const { id: pageId } = data(await request("POST", base + "/rooms", owner, {
    kind: "page", title: "Shared title",
  }), 201);
  const { id: privatePage } = data(await request("POST", base + "/rooms", owner, {
    kind: "page", title: "Personal page title", personal: true,
  }), 201);
  const databaseId = randomUUID(), recordId = randomUUID(), protectedId = randomUUID(), linkedId = randomUUID(), fieldId = randomUUID();
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const root = doc.getXmlFragment("default");
  const paragraph = new Y.XmlElement("paragraph");
  const rich = new Y.XmlText();
  const fold = new Y.XmlElement("pageFold");
  const collapsed = new Y.XmlElement("paragraph");
  const embed = new Y.XmlElement("htmlEmbed");
  const collection = new Y.XmlElement("knowledgeCollection");
  root.push([paragraph, fold, embed, collection]);
  paragraph.push([rich]);
  rich.insert(0, "Visible main text", { link: { href: "https://receiver.example/hidden-href" }, bold: {} });
  fold.push([collapsed]);
  collapsed.push([new Y.XmlText("Hidden folded body")]);
  embed.setAttribute("code", "<p>Unsafe embedded contents</p>");
  embed.setAttribute("prompt", "Hidden embed prompt");
  collection.setAttribute("id", databaseId);
  writeCollection(doc, databaseId, {
    title: "Visible database",
    fields: [{ id: fieldId, label: "Private property label", rank: 0 }],
    rows: [
      { id: recordId, name: "Visible row", status: "todo", rank: 0, cells: { [fieldId]: "Private custom cell" } },
      { id: protectedId, name: "Row to be protected", status: "todo", rank: 1, cells: {} },
      { id: linkedId, name: "Linked private row", status: "todo", rank: 2, cells: {} },
    ],
  });
  const pageReferenceId = randomUUID();
  const memberReferenceId = randomUUID();
  const pageFieldsMap = doc.getMap<Y.Map<string>>(pagePropertiesRoot);
  pageFieldsMap.set(pageReferenceId, new Y.Map<string>([
    ["label", "Página vinculada"], ["kind", "page"], ["value", privatePage], ["mode", "normal"],
  ]));
  pageFieldsMap.set(memberReferenceId, new Y.Map<string>([
    ["label", "Pessoa"], ["kind", "member"], ["value", membership.id], ["mode", "normal"],
  ]));
  const records = childMap(collectionStore(doc).get(databaseId), "rows")!;
  const room = base + "/rooms/" + pageId;
  const write = async (protectionRevision = 0) => data(await request("POST", room + "/updates", owner, {
    update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"), protectionRevision,
  }), 201);
  await write();
  const recordText = "Detalhes completos do registro " + "r".repeat(5000);
  const protectedText = "Corpo reservado da linha protegida";
  const recordDocument = async (id: string, text: string) => {
    const record = new Y.Doc();
    try {
      const block = new Y.XmlElement("paragraph");
      record.getXmlFragment("default").push([block]);
      block.push([new Y.XmlText(text)]);
      data(await request("POST", room + "/records/" + databaseId + "." + id + "/updates", owner, {
        update: Buffer.from(Y.encodeStateAsUpdate(record)).toString("base64"),
      }));
    } finally {
      record.destroy();
    }
  };
  await recordDocument(recordId, recordText);
  await recordDocument(protectedId, protectedText);
  // The legacy body must predate linking. A linked page has its own access checks.
  await recordDocument(linkedId, "Corpo legado de linha vinculada");
  records.get(linkedId)!.set("pageId", privatePage);
  await write();
  await expectStatus(request("GET", room + "/records/" + databaseId + "." + linkedId, owner), 404);
  await expectStatus(request("POST", room + "/records/" + databaseId + "." + linkedId + "/updates", owner, {
    update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
  }), 404);
  const pageRule = {
    scope: "page", event: "page.updated", roomId: pageId, targetId: pageId,
    action: "webhook", destinationId: destination.id,
  };
  const databaseRule = {
    scope: "database", event: "record.updated", roomId: pageId, targetId: databaseId,
    action: "webhook", destinationId: destination.id,
  };
  const create = (rule: Record<string, unknown>, payloadFields?: string[], events?: string[]) =>
    request("POST", rules, owner, { action: "create", rule, payloadFields, events });
  for (const [source, fields] of [
    [pageRule, ["databaseTitle"]],
    [pageRule, ["pageText", "pageText"]],
    [databaseRule, ["pageText"]],
    [{ ...pageRule, scope: "organization", roomId: null, targetId: null }, ["pageTitle"]],
    [{ ...pageRule, action: "history", destinationId: null }, ["pageTitle"]],
  ] as const) {
    await expectStatus(create(source, [...fields]), 400);
  }
  await expectStatus(create({ ...pageRule, roomId: privatePage, targetId: privatePage }, ["pageTitle"]), 404);
  const pageCatalog = data(await request("GET", rules + "/properties?scope=page&pageId=" + pageId, owner));
  assert.deepEqual(pageCatalog.properties.find((field: { id: string }) => field.id === pageReferenceId).options,
    [{ value: pageId, label: "Shared title" }]);
  assert.deepEqual(pageCatalog.properties.find((field: { id: string }) => field.id === memberReferenceId).options,
    [{ value: membership.id, label: "Automation fields owner" }]);
  const pagePreview = data(await request("POST", rules + "/preview", owner, {
    scope: "page", pageId, event: "page.updated",
    payloadFields: [pageReferenceId, memberReferenceId, "pageText"],
  }));
  assert.deepEqual(pagePreview.payload.data, {
    [memberReferenceId]: membership.id, pageText: "Visible main text",
  });
  const catalog = data(await request("GET", rules + "/properties?" + new URLSearchParams({
    scope: "database", pageId, databaseId,
  }), owner));
  assert.ok(catalog.properties.some((field: { id: string; kind: string; source: string }) =>
    field.id === fieldId && field.kind === "text" && field.source === "record"));
  assert.deepEqual(catalog.records.map((record: { id: string }) => record.id), [recordId, protectedId]);
  const preview = (event: string, payloadFields: string[], selectedRecord = recordId) =>
    request("POST", rules + "/preview", owner,
      { scope: "database", pageId, databaseId, recordId: selectedRecord, event, payloadFields });
  const { payload: sample } = data(await preview("record.updated", ["databaseTitle", "recordStatus", fieldId]));
  assert.equal(sample.recordId, recordId);
  assert.deepEqual(sample.data, {
    databaseTitle: "Visible database", recordStatus: "todo", [fieldId]: "Private custom cell",
  });
  assert.deepEqual((data(await preview("record.updated", ["recordContent"]))).payload.data.recordContent, {
    text: recordText,
    blocks: [{ type: "paragraph", blocks: [{ type: "text", text: recordText }] }],
  });
  const { payload: deletion } = data(await preview("record.deleted", ["databaseTitle", "recordContent", fieldId]));
  assert.deepEqual(deletion.data, { databaseTitle: "Visible database" });
  await expectStatus(preview("record.updated", ["recordContent", fieldId], linkedId), 404);
  await expectStatus(request("GET", rules + "/properties?scope=page&pageId=" + privatePage, owner), 404);

  const { rule: pageFields } = data(await create(pageRule, ["pageTitle", "pageText"]));
  const { rule: defaultFields } = data(await create(pageRule));
  const { rule: databaseFields } = data(await create(databaseRule, ["databaseTitle", "recordName", "recordStatus"], ["record.updated", "record.deleted", "record.created"]));
  assert.deepEqual(pageFields.payloadFields, ["pageTitle", "pageText"]);
  assert.deepEqual(defaultFields.payloadFields, []);
  assert.deepEqual(databaseFields.payloadFields, ["databaseTitle", "recordName", "recordStatus"]);
  const withoutFieldOption = data(await request("POST", rules, owner, {
    action: "edit", ruleId: pageFields.id, rule: pageRule,
  })).rule;
  assert.deepEqual(withoutFieldOption.payloadFields, pageFields.payloadFields);

  const worker = new InteroperabilityDeliveryWorker({
    withContext: core.withWorkerContext, configuration, managedTransport: baseWebhookTransport, presentBaseAutomation,
  });
  async function collect() {
    while (await worker.runDelivery(organization.id, membership.id)) {}
    return managedCalls.splice(0).map(call => JSON.parse(call.payload.toString("utf8")));
  }
  records.get(recordId)!.set("status", "doing");
  records.get(linkedId)!.set("status", "doing");
  await write();
  await core.withWorkerContext(organization.id, membership.id, async ctx => {
    const { rows } = await ctx.c.query(
      "SELECT payload FROM interop_deliveries WHERE organization_id=$1 AND connection_id=$2",
      [organization.id, destination.id],
    );
    assert.equal(rows.length, 4);
    for (const { payload } of rows) assert.equal(payload.data, undefined);
  });
  const body = await collect();
  assert.equal(body.length, 4);
  assert.deepEqual(body.find(item => item.ruleId === withoutFieldOption.id).data, {
    pageTitle: "Shared title", pageText: "Visible main text",
  });
  assert.equal(body.find(item => item.ruleId === defaultFields.id).data, undefined);
  assert.deepEqual(body.find(item => item.recordId === recordId).data, {
    databaseTitle: "Visible database", recordName: "Visible row", recordStatus: "doing",
  });
  assert.deepEqual(body.find(item => item.recordId === linkedId).data, { databaseTitle: "Visible database" });

  const { rule: fullPage } = data(await create(pageRule, ["pageContent"]));
  const { rule: fullRecord } = data(await create(databaseRule, ["databaseTitle", "recordContent"],
    ["record.updated", "record.deleted"]));
  const longSuffix = " " + "x".repeat(4200);
  rich.insert(rich.length, longSuffix, {});
  records.get(recordId)!.set("status", "todo");
  await write();
  const deliveries = await collect();
  const bounded = deliveries.find(item => item.ruleId === withoutFieldOption.id);
  const exportedPage = deliveries.find(item => item.ruleId === fullPage.id).data.pageContent;
  assert.deepEqual(exportedPage, data(await request("POST", rules + "/preview", owner, {
    scope: "page", pageId, event: "page.updated", payloadFields: ["pageContent"],
  })).payload.data.pageContent);
  assert.equal(exportedPage.text, "Visible main text" + longSuffix + "\nHidden folded body");
  assert.deepEqual(exportedPage.blocks[0].blocks[0], { type: "text", text: "Visible main text", marks: ["bold"] });
  assert.equal(JSON.stringify(exportedPage).includes("hidden-href"), false);
  assert.equal(JSON.stringify(exportedPage).includes("Unsafe embedded contents"), false);
  assert.equal(JSON.stringify(exportedPage).includes("Linked private row"), false);
  const exportedRecord = deliveries.find(item => item.ruleId === fullRecord.id).data.recordContent;
  assert.deepEqual(exportedRecord, data(await preview("record.updated", ["recordContent"])).payload.data.recordContent);
  assert.equal(exportedRecord.text, recordText);
  assert.equal(bounded.data.pageText.length, 4000);
  assert.ok(bounded.data.pageText.startsWith("Visible main text "));

  records.get(recordId)!.set("name", "Deleted before delivery");
  records.get(protectedId)!.set("status", "done");
  await write();
  records.get(recordId)!.set("trashed", true);
  await write();
  const { revision: expectedRevision } = data(await request("GET", room, owner));
  data(await request("POST", room + "/protect-record", owner, {
    collectionId: databaseId, rowId: protectedId, confirmedAudience: "personal", expectedRevision,
  }));
  await expectStatus(preview("record.updated", ["recordContent", fieldId], protectedId), 404);
  const restrictedCatalog = data(await request("GET", rules + "/properties?" + new URLSearchParams({
    scope: "database", pageId, databaseId,
  }), owner));
  assert.deepEqual(restrictedCatalog.records, []);
  const afterRestriction = await collect();
  assert.ok(afterRestriction.some(item => item.event === "record.deleted" && item.recordId === recordId));
  for (const item of afterRestriction.filter(item => item.recordId)) {
    assert.deepEqual(item.data, { databaseTitle: "Visible database" });
  }
  assert.equal(JSON.stringify(afterRestriction).includes("Row to be protected"), false);
  assert.equal(JSON.stringify(afterRestriction).includes(protectedText), false);

  const { destination: replacement } = data(await request("POST", rules + "/destinations", owner, {
    action: "create", label: "Different receiver", url: "https://receiver.example/another",
  }));
  const edited = data(await request("POST", rules, owner, {
    action: "edit", ruleId: withoutFieldOption.id, rule: { ...pageRule, destinationId: replacement.id },
  })).rule;
  assert.deepEqual(edited.payloadFields, []);
});

test("typed Base rules fire from property transitions and evaluate the correct record version", async t => {
  managedCalls.length = 0;
  const owner = await register("Typed automation owner");
  const { organization, membership } = data(await request("POST", "/organizations", owner, {
    name: "Typed rules fixture",
  }), 201);
  const base = "/organizations/" + organization.id + "/collaboration";
  const rules = base + "/automations";
  data(await request("POST", base + "/settings", owner, { plugin: "pages", active: true }));
  const { destination } = data(await request("POST", rules + "/destinations", owner, {
    action: "create", label: "Typed changes receiver", url: "https://receiver.example/typed",
  }));
  const { id: pageId } = data(await request("POST", base + "/rooms", owner, {
    kind: "page", title: "Before",
  }), 201);
  const { id: personalId } = data(await request("POST", base + "/rooms", owner, {
    kind: "page", personal: true, title: "Personal",
  }), 201);
  const room = base + "/rooms/" + pageId;
  const databaseId = randomUUID(), recordId = randomUUID(), linkedId = randomUUID(), propertyId = randomUUID();
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const block = new Y.XmlElement("knowledgeCollection");
  block.setAttribute("id", databaseId);
  doc.getXmlFragment("default").push([block]);
  writeCollection(doc, databaseId, {
    title: "Thresholds",
    fields: [{ id: propertyId, label: "Score", rank: 0, spec: { kind: "number" } }],
    rows: [
      { id: recordId, name: "Common", status: "todo", rank: 0, cells: { [propertyId]: "5" } },
      { id: linkedId, name: "Linked", status: "doing", rank: 1, pageId: personalId, cells: { [propertyId]: "5" } },
    ],
  });
  const records = childMap(collectionStore(doc).get(databaseId), "rows")!;
  const write = async () => data(await request("POST", room + "/updates", owner, {
    update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
  }), 201);
  await write();

  const create = (rule: Record<string, unknown>, options: Record<string, unknown> = {}) =>
    request("POST", rules, owner, { action: "create", rule, ...options });
  const dbRule = {
    scope: "database", event: "property.changed", action: "webhook", roomId: pageId, targetId: databaseId, destinationId: destination.id,
    propertyTrigger: { propertyId, kind: "number", mode: "changedTo", value: 10 },
    propertyConditions: [
      { propertyId, kind: "number", operator: "greaterThan", value: 8 },
      { propertyId: "recordStatus", kind: "status", operator: "equals", value: "doing" },
    ],
  };
  await expectStatus(create({ ...dbRule, propertyTrigger: { ...dbRule.propertyTrigger, value: "10" } }), 400);
  await expectStatus(create({ ...dbRule, propertyTrigger: { ...dbRule.propertyTrigger, propertyId: randomUUID() } }), 400);
  await expectStatus(create({ ...dbRule, propertyConditions: [{ propertyId, kind: "number", operator: "contains", value: 8 }] }), 400);
  await expectStatus(create({ ...dbRule, event: "record.updated" }), 400);
  const { rule: triggered } = data(await create(dbRule, { payloadFields: [propertyId] }));
  const { rule: deletion } = data(await create({
    ...dbRule, event: "record.deleted", action: "history", destinationId: null, propertyTrigger: null,
  }));
  const { rule: title } = data(await create({
    scope: "page", event: "property.changed", action: "history", roomId: pageId, targetId: pageId,
    propertyTrigger: { propertyId: "pageTitle", kind: "text", mode: "changedTo", value: "After" },
  }));

  const runs = async () => data(await request("GET", rules, owner)).runs as Array<{ ruleId: string; event: string }>;
  records.get(recordId)!.set(propertyId, "10");
  records.get(linkedId)!.set(propertyId, "10");
  await write();
  assert.equal((await runs()).length, 0);
  records.get(recordId)!.set("status", "doing");
  records.get(recordId)!.set(propertyId, "10.0");
  await write();
  assert.equal((await runs()).length, 0);
  records.get(recordId)!.set(propertyId, "9");
  await write();
  assert.equal((await runs()).length, 0);
  records.get(recordId)!.set(propertyId, "10");
  await write();
  data(await request("POST", room + "/rename", owner, { title: "After" }));
  assert.deepEqual(new Set((await runs()).map(run => run.ruleId)), new Set([triggered.id, title.id]));

  const worker = new InteroperabilityDeliveryWorker({
    withContext: core.withWorkerContext, configuration, managedTransport: baseWebhookTransport, presentBaseAutomation,
  });
  while (await worker.runDelivery(organization.id, membership.id)) {}
  assert.equal(managedCalls.length, 1);
  const body = JSON.parse(managedCalls[0].payload.toString("utf8"));
  assert.equal(body.event, "property.changed");
  assert.equal(body.recordId, recordId);
  assert.equal(body.propertyId, propertyId);
  assert.deepEqual(body.data, { [propertyId]: 10 });

  records.get(recordId)!.set("trashed", true);
  await write();
  assert.deepEqual((await runs()).map(run => run.ruleId), [deletion.id, title.id, triggered.id]);

  const sourceId = randomUUID(), sourceRecord = randomUUID(), relation = randomUUID();
  const points = randomUUID(), total = randomUUID();
  const sourceBlock = new Y.XmlElement("knowledgeCollection");
  sourceBlock.setAttribute("id", sourceId);
  doc.getXmlFragment("default").push([sourceBlock]);
  writeCollection(doc, sourceId, {
    title: "Linked inputs",
    fields: [
      { id: relation, label: "Parent", rank: 0, spec: { kind: "relation", collectionId: databaseId } },
      { id: points, label: "Points", rank: 1, spec: { kind: "number" } },
    ],
    rows: [{ id: sourceRecord, name: "Input", status: "todo", rank: 0, cells: { [relation]: recordId, [points]: "3" } }],
  });
  const columns = childMap(collectionStore(doc).get(databaseId), "fields")!;
  columns.set(total, new Y.Map<unknown>([
    ["label", "Total"], ["rank", 1],
    ["spec", { kind: "rollup", operation: "sum", collectionId: sourceId, relationId: relation, fieldId: points }],
  ]));
  records.get(recordId)!.delete("trashed");
  await write();
  const { rule: computed } = data(await create({
    ...dbRule, action: "history", destinationId: null,
    propertyTrigger: { propertyId: total, kind: "rollup", mode: "changedTo", value: 7 },
    propertyConditions: [{ propertyId: total, kind: "rollup", operator: "greaterThan", value: 5 }],
  }));
  childMap(collectionStore(doc).get(sourceId), "rows")!.get(sourceRecord)!.set(points, "7");
  await write();
  assert.equal((await runs()).filter(run => run.ruleId === computed.id).length, 1);

  // An unrelated edit or renamed label must not retrigger a matching status.
  const review = randomUUID(), budget = randomUUID(), later = randomUUID();
  const properties = doc.getMap<Y.Map<string>>(pagePropertiesRoot);
  const prop = (label: string, kind: string, value: string) =>
    new Y.Map<string>(Object.entries({ label, kind, value, mode: "normal" }));
  properties.set(review, prop("Review", "status", "doing"));
  properties.set(budget, prop("Budget", "number", "2500"));
  await write();
  const { rule: pageRule } = data(await create({
    scope: "page", event: "property.changed", action: "webhook", roomId: pageId,
    targetId: pageId, destinationId: destination.id,
    propertyTrigger: { propertyId: review, kind: "status", mode: "changedTo", value: "done" },
    propertyConditions: [{ propertyId: budget, kind: "number", operator: "greaterThan", value: 5000 }],
  }, { payloadFields: [review, budget] }));
  const pageRuns = async () => (await runs()).filter(run => run.ruleId === pageRule.id);
  properties.get(review)!.set("value", "done");
  await write();
  properties.get(budget)!.set("value", "7500");
  await write();
  assert.equal((await pageRuns()).length, 0);
  properties.get(review)!.set("value", "doing");
  properties.get(budget)!.set("label", "Approved budget");
  properties.set(later, prop("Not selected", "text", "Private note"));
  await write();
  properties.get(review)!.set("value", "done");
  await write();
  properties.get(review)!.set("label", "Approval");
  await write();
  assert.equal((await pageRuns()).length, 1);
  while (await worker.runDelivery(organization.id, membership.id)) {}
  const payload = managedCalls.map(call => JSON.parse(call.payload.toString())).find(item => item.ruleId === pageRule.id);
  assert.equal(payload.propertyId, review);
  assert.deepEqual(payload.data, { [review]: "done", [budget]: 7500 });
});

test("cross-page writes trigger dependent totals once on the target record", async t => {
  managedCalls.length = 0;
  const owner = await register("Cross-page automation owner");
  const { organization, membership } = data(await request("POST", "/organizations", owner, {
    name: "Cross-page totals fixture",
  }), 201);
  const base = "/organizations/" + organization.id + "/collaboration";
  const rules = base + "/automations";
  const create = (rule: Record<string, unknown>, options: Record<string, unknown> = {}) =>
    request("POST", rules, owner, { action: "create", rule, ...options });
  data(await request("POST", base + "/settings", owner, { plugin: "pages", active: true }));
  const { destination } = data(await request("POST", rules + "/destinations", owner, {
    action: "create", label: "Cross-page totals receiver", url: "https://receiver.example/totals",
  }));
  const page = async (title: string, personal = false) =>
    data(await request("POST", base + "/rooms", owner, { kind: "page", title, personal }), 201).id as string;
  const sourcePage = await page("Inputs");
  const targetPage = await page("Totals");
  const newSource = await page("New inputs");
  const privateSource = await page("Private inputs", true);
  const unrelated = await page("Unrelated");
  const inputs = randomUUID(), totals = randomUUID(), targetRecord = randomUUID(), gatedRecord = randomUUID();
  const relation = randomUUID(), points = randomUUID(), rollup = randomUUID(), doubled = randomUUID();
  const setup = (id: string) => {
    const document = new Y.Doc();
    t.after(() => document.destroy());
    const block = new Y.XmlElement("knowledgeCollection");
    block.setAttribute("id", id);
    document.getXmlFragment("default").push([block]);
    return document;
  };
  const targetDoc = setup(totals);
  const sourceRef = (pageId: string) => "v1:" + pageId + ":" + inputs;
  writeCollection(targetDoc, totals, {
    title: "Totals",
    fields: [
      { id: rollup, label: "Sum", rank: 0, spec: { kind: "rollup", operation: "sum", collectionId: sourceRef(sourcePage), relationId: relation, fieldId: points } },
      { id: doubled, label: "Doubled", rank: 1, spec: { kind: "formula", left: rollup, right: rollup, operator: "+" } },
    ],
    rows: [
      { id: targetRecord, name: "Ready", status: "doing", rank: 0, cells: {} },
      { id: gatedRecord, name: "Pending", status: "todo", rank: 1, cells: {} },
    ],
  });
  const doc = setup(inputs), secondDoc = setup(inputs), privateDoc = setup(inputs), otherDoc = setup(inputs);
  const sourceRecord = randomUUID(), otherRecord = randomUUID();
  for (const input of [doc, secondDoc, privateDoc, otherDoc]) writeCollection(input, inputs, {
    title: "Inputs",
    fields: [
      { id: relation, label: "Total", rank: 0, spec: { kind: "relation", collectionId: "v1:" + targetPage + ":" + totals } },
      { id: points, label: "Points", rank: 1, spec: { kind: "number" } },
    ],
    rows: [
      { id: sourceRecord, name: "A", status: "todo", rank: 0, cells: { [relation]: targetRecord, [points]: "3" } },
      { id: otherRecord, name: "B", status: "todo", rank: 1, cells: { [relation]: gatedRecord, [points]: "3" } },
    ],
  });
  const write = async (pageId: string, document: Y.Doc) => {
    data(await request("POST", base + "/rooms/" + pageId + "/updates", owner, {
      update: Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64"),
    }), 201);
  };
  await write(targetPage, targetDoc);
  await write(sourcePage, doc);
  await write(newSource, secondDoc);
  await write(privateSource, privateDoc);
  await write(unrelated, otherDoc);

  const rule = {
    scope: "database", event: "property.changed", roomId: targetPage, targetId: totals,
    action: "webhook", destinationId: destination.id,
    propertyTrigger: { propertyId: rollup, kind: "rollup", mode: "changed" },
    propertyConditions: [{ propertyId: "recordStatus", kind: "status", operator: "equals", value: "doing" }],
  };
  const { rule: totalRule } = data(await create(rule, { payloadFields: [rollup] }));
  const { rule: formula } = data(await create({
    ...rule, propertyTrigger: { propertyId: doubled, kind: "formula", mode: "changedTo", value: 14 },
  }, { payloadFields: [doubled] }));
  const runRows = async () => data(await request("GET", rules, owner)).runs;
  const cells = (document: Y.Doc) => childMap(collectionStore(document).get(inputs), "rows")!;
  const fields = childMap(collectionStore(targetDoc).get(totals), "fields")!;
  const setSource = (pageId: string) => fields.get(rollup)!.set("spec", {
    kind: "rollup", operation: "sum", collectionId: sourceRef(pageId), relationId: relation, fieldId: points,
  });

  // The first post-upgrade edit indexes a legacy rule target automatically.
  await core.withWorkerContext(organization.id, membership.id, async ctx => {
    await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
    await ctx.c.query("UPDATE collaboration_rooms SET automation_dependency_pages=NULL WHERE organization_id=$1 AND id=$2",
      [organization.id, targetPage]);
  });
  cells(otherDoc).get(sourceRecord)!.set(points, "7");
  await write(unrelated, otherDoc);
  assert.equal((await runRows()).length, 0);
  cells(doc).get(sourceRecord)!.set(points, "7");
  cells(doc).get(otherRecord)!.set(points, "7");
  await write(sourcePage, doc);
  await write(sourcePage, doc);
  assert.equal((await runRows()).length, 2);
  const worker = new InteroperabilityDeliveryWorker({
    withContext: core.withWorkerContext, configuration, managedTransport: baseWebhookTransport, presentBaseAutomation,
  });
  while (await worker.runDelivery(organization.id, membership.id)) {}
  const results = managedCalls.splice(0).map(call => JSON.parse(call.payload.toString("utf8")));
  assert.equal(results.length, 2);
  for (const body of results) {
    assert.equal(body.pageId, targetPage);
    assert.equal(body.databaseId, totals);
    assert.equal(body.recordId, targetRecord);
    assert.deepEqual(body.data, body.propertyId === doubled ? { [doubled]: 14 } : { [rollup]: 7 });
  }

  cells(doc).get(sourceRecord)!.set("trashed", true);
  await write(sourcePage, doc);
  assert.equal((await runRows()).length, 3);

  data(await request("POST", rules, owner, { action: "pause", ruleId: formula.id }));
  setSource(newSource);
  await write(targetPage, targetDoc);
  const afterReconfiguration = (await runRows()).length;
  cells(secondDoc).get(sourceRecord)!.set(points, "7");
  await write(newSource, secondDoc);
  assert.equal((await runRows()).length, afterReconfiguration + 1);
  data(await request("POST", rules, owner, { action: "resume", ruleId: formula.id }));
  cells(secondDoc).get(sourceRecord)!.set(points, "9");
  await write(newSource, secondDoc);
  cells(secondDoc).get(sourceRecord)!.set(points, "7");
  await write(newSource, secondDoc);
  assert.equal((await runRows()).length, afterReconfiguration + 4);
  const previousSource = cells(doc).get(sourceRecord)!;
  previousSource.delete("trashed");
  previousSource.set(points, "9");
  await write(sourcePage, doc);
  assert.equal((await runRows()).length, afterReconfiguration + 4);

  setSource(privateSource);
  await write(targetPage, targetDoc);
  cells(privateDoc).get(sourceRecord)!.set(points, "7");
  await write(privateSource, privateDoc);
  assert.equal((await runRows()).length, afterReconfiguration + 4);

  for (const ruleId of [totalRule.id, formula.id])
    data(await request("POST", rules, owner, { action: "pause", ruleId }));
  setSource(sourcePage);
  await write(targetPage, targetDoc);
  data(await request("POST", rules, owner, { action: "resume", ruleId: formula.id }));
  previousSource.set(points, "7");
  await write(sourcePage, doc);
  assert.equal((await runRows()).length, afterReconfiguration + 5);
});
