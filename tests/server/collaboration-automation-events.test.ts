import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { collectionNode, collectionRoot } from "../../packages/content/collection-data.js";
import { automationEvents, hasAutomationDatabase } from "../../server/modules/collaboration/automation-events.js";

function collectionFixture(doc: Y.Doc, databaseId: string, attached = true) {
  const block = new Y.XmlElement(collectionNode);
  block.setAttribute("id", databaseId);
  if (attached) doc.getXmlFragment("default").push([block]);
  const rows = new Y.Map<Y.Map<unknown>>();
  const database = new Y.Map();
  doc.getMap(collectionRoot).set(databaseId, database);
  database.set("rows", rows);
  return rows;
}

test("only attached database records contribute lifecycle events with canonical database IDs", () => {
  const doc = new Y.Doc();
  const snapshot = () => Buffer.from(Y.encodeStateAsUpdate(doc));
  const databaseId = randomUUID();
  const hiddenDatabase = randomUUID();
  const rowId = randomUUID();
  const rows = collectionFixture(doc, databaseId.toUpperCase());
  const hidden = collectionFixture(doc, hiddenDatabase, false);
  const before = snapshot();
  assert.equal(hasAutomationDatabase(before, databaseId), true);
  assert.equal(hasAutomationDatabase(before, hiddenDatabase), false);
  const record = new Y.Map([["name", "confidential row title"]]);
  rows.set(rowId, record);
  hidden.set(randomUUID(), new Y.Map([["name", "detached row"]]));
  const created = snapshot();
  const target = { databaseId, recordId: rowId, nested: false };
  assert.deepEqual(automationEvents(before, created), [
    { event: "page.updated" },
    { event: "record.created", ...target },
  ]);

  record.set("name", "changed title");
  const updated = snapshot();
  assert.deepEqual(automationEvents(created, updated), [
    { event: "page.updated" },
    { event: "record.updated", ...target },
  ]);
  assert.deepEqual(automationEvents(updated, updated), []);

  (record as Y.Map<unknown>).set("trashed", true);
  const trashed = snapshot();
  assert.deepEqual(automationEvents(updated, trashed), [
    { event: "page.updated" },
    { event: "record.deleted", ...target },
  ]);
  rows.delete(rowId);
  assert.deepEqual(automationEvents(trashed, snapshot()), [{ event: "page.updated" }]);
  doc.destroy();
});

test("editing a record document identifies the parent and distinguishes its nested database", () => {
  const doc = new Y.Doc();
  const parent = { databaseId: randomUUID(), recordId: randomUUID(), nested: false };
  const databaseId = randomUUID();
  const recordId = randomUUID();
  collectionFixture(doc, databaseId).set(recordId, new Y.Map([["name", "nested record"]]));
  const snapshot = Buffer.from(Y.encodeStateAsUpdate(doc));
  assert.deepEqual(automationEvents(null, snapshot, parent), [
    { event: "page.updated" },
    { event: "record.updated", ...parent },
    { event: "record.created", databaseId, recordId, nested: true },
  ]);
  doc.destroy();
});
