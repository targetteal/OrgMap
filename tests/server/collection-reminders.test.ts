import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  writeCollection,
  collectionNode,
  collectionStore,
  childMap,
} from "../../packages/content/collection-data.js";
import { reminderTime } from "../../packages/contracts/date-reminder.js";
import {
  dateSource,
  reminderCurrent,
} from "../../server/modules/collaboration/date-reminders.js";
import { personalReminders } from "../../server/modules/platform/personal-reminders.js";
import { notificationStillFollowed } from "../../server/modules/platform/notifications.js";
import { ResourceRegistry } from "../../server/modules/platform/ports.js";
import type { Ctx } from "../../server/src/runtime.js";
const roomId = crypto.randomUUID(),
  collectionId = crypto.randomUUID(),
  fieldId = crypto.randomUUID(),
  rowId = crypto.randomUUID(),
  value = "2034-06-17T12:40";
const source = { collectionId, rowId, fieldId, value };
const member = crypto.randomUUID(),
  org = crypto.randomUUID();
function fixture() {
  const doc = new Y.Doc();
  const node = new Y.XmlElement(collectionNode);
  node.setAttribute("id", collectionId);
  doc.getXmlFragment("default").insert(0, [node]);
  writeCollection(doc, collectionId, {
    title: "Editorial",
    fields: [
      { id: fieldId, label: "Entrega", rank: 0, spec: { kind: "date" } },
    ],
    rows: [
      {
        id: rowId,
        name: "Pauta",
        status: "todo",
        period: "2034-06-16/2034-06-18",
        rank: 0,
        cells: { [fieldId]: value },
      },
    ],
  });
  return doc;
}
test("horário local, antecedência, fuso, data civil e transição do horário de verão", () => {
  const timing = {
    startsAt: "2034-06-17T15:40:00.000Z",
    timeZone: "America/Sao_Paulo",
    minutes: 15,
  };
  assert.equal(
    reminderTime(value, timing, 0)?.toISOString(),
    "2034-06-17T15:25:00.000Z",
  );
  assert.equal(
    reminderTime(value, { ...timing, timeZone: "UTC" }, 0),
    undefined,
  );
  assert.equal(reminderTime(value, { ...timing, minutes: 11 }, 0), undefined);
  assert.equal(
    reminderTime(value, timing, Date.parse(timing.startsAt)),
    undefined,
  );
  assert.equal(
    reminderTime(
      "2034-06-17/2034-06-20",
      { ...timing, startsAt: "2034-06-17T12:00:00.000Z" },
      0,
    )?.toISOString(),
    "2034-06-17T11:45:00.000Z",
  );
  assert.equal(
    reminderTime(
      "2026-03-08T02:30",
      {
        timeZone: "America/New_York",
        startsAt: "2026-03-08T07:30:00.000Z",
        minutes: 0,
      },
      0,
    ),
    undefined,
  );
});
test("só entrega ao próprio membro com acesso, à data vigente e ao item que continua na base", async () => {
  const doc = fixture();
  try {
    const snapshot = () => Buffer.from(Y.encodeStateAsUpdate(doc));
    const registry = new ResourceRegistry();
    registry.registerResourceAdapter("collaboration-room", {
      authorize: async () => true,
      reminderCurrent,
    });
    let access = true;
    const ctx = {
      org: { id: org },
      member: { id: member, member_type: "MEMBER" },
      c: {
        query: async () => ({ rows: access ? [{ snapshot: snapshot() }] : [] }),
      },
    } as unknown as Ctx;
    const delivery = {
      event: "KnowledgeDateReminder",
      resource_type: "collaboration-room",
      resource_id: roomId,
      recipient_id: member,
      nominal: true,
      channel: "IN_APP",
      context: { reminderSource: source },
    };
    assert.equal(
      dateSource(snapshot(), { ...source, fieldId: "period" })?.value,
      "2034-06-16/2034-06-18",
    );
    assert.ok(await notificationStillFollowed(ctx, delivery, registry));
    assert.ok(
      !(await notificationStillFollowed(
        ctx,
        { ...delivery, recipient_id: crypto.randomUUID() },
        registry,
      )),
    );
    assert.ok(
      !(await notificationStillFollowed(
        ctx,
        { ...delivery, channel: "EMAIL" },
        registry,
      )),
    );
    access = false;
    assert.ok(!(await notificationStillFollowed(ctx, delivery, registry)));
    access = true;
    const row = childMap(collectionStore(doc).get(collectionId), "rows")!.get(
      rowId,
    )!;
    row.set(fieldId, "2035-01-01");
    assert.ok(!(await notificationStillFollowed(ctx, delivery, registry)));
    row.set(fieldId, value);
    row.set("trashed", true);
    assert.ok(!(await notificationStillFollowed(ctx, delivery, registry)));
    row.delete("trashed");
    doc.getXmlFragment("default").delete(0, 1);
    assert.ok(!(await notificationStillFollowed(ctx, delivery, registry)));
  } finally {
    doc.destroy();
  }
});
test("agendamento e remoção se limitam a IN_APP no escopo da pessoa, organização, sala e campo", async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  let optOut = false;
  const ctx = {
    org: { id: org },
    member: { id: member },
    c: {
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        return {
          rows:
            optOut && sql.includes("platform_preferences")
              ? [{ enabled: false }]
              : [],
        };
      },
    },
  } as unknown as Ctx;
  const port = personalReminders(new ResourceRegistry());
  const target = { roomId, key: [collectionId, rowId, fieldId].join("/") };
  const next = {
    minutes: 15,
    availableAt: new Date("2034-06-17T15:25:00Z"),
    source,
    context: { excerpt: "Pauta" },
  };
  assert.ok(await port.replace(ctx, target, next));
  const insert = calls.find((c) =>
    c.sql.includes("INSERT INTO platform_deliveries"),
  )!;
  assert.match(insert.sql, /'IN_APP'/);
  assert.doesNotMatch(insert.sql, /EMAIL/);
  assert.equal(insert.params[0], org);
  assert.equal(insert.params[3], member);
  assert.equal(insert.params[4], roomId);
  assert.equal(insert.params[6], next.availableAt);
  calls.length = 0;
  assert.ok(await port.replace(ctx, target, null));
  assert.deepEqual(calls.at(-1)?.params, [org, member, roomId, target.key]);
  assert.match(calls.at(-1)!.sql, /state='PENDING'/);
  calls.length = 0;
  optOut = true;
  assert.ok(!(await port.replace(ctx, target, next)));
  assert.ok(!calls.some((c) => /INSERT|UPDATE/.test(c.sql)));
});

test("notificação aponta para o item e mostra a hora agendada, sem expor os metadados internos", async () => {
  const { notificationPresentation } =
    await import("../../server/modules/platform/notification-presentation.js");
  const registry = new ResourceRegistry({
    notificationWorkspace: async () => ({
      locale: "pt-BR",
      name: "Redação",
      timeZone: "America/Sao_Paulo",
    }),
  });
  registry.registerResourceAdapter("collaboration-room", {
    authorize: async () => true,
    lookup: async () => ({
      id: roomId,
      title: "Redação",
      destination: "/knowledge/" + roomId,
    }),
  });
  const ctx = {
    org: { id: org },
    member: { id: member, member_type: "MEMBER" },
  } as unknown as Ctx;
  const available_at = "2034-06-17T15:25:00.000Z";
  const presentation = await notificationPresentation(ctx, registry, {
    event: "KnowledgeDateReminder",
    resource_type: "collaboration-room",
    resource_id: roomId,
    created_at: "2033-01-01T00:00:00Z",
    available_at,
    context: { reminderSource: source, excerpt: "Pauta" },
  });
  assert.equal(presentation.heading, "Lembrete da base");
  assert.equal(presentation.occurredAt, available_at);
  const link = new URL(presentation.destination, "https://example.test");
  assert.equal(link.pathname, "/knowledge/" + roomId);
  assert.equal(link.searchParams.get("record"), collectionId + "." + rowId);
  assert.equal(link.searchParams.get("organizationId"), org);
  assert.ok(!JSON.stringify(presentation).includes(fieldId));
});
