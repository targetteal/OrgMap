import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { searchPage } from "../../../../packages/content/page-search";
import { summarizeDocument } from "../../../../packages/content/page-preview";
import { mergeSnapshot } from "../../../../server/modules/collaboration/documents";
import {
  childMap,
  collectionNode,
  collectionStore,
  writeCollection,
} from "./CollectionData";

test("trash removes names from search and board previews, keeping the Yjs row for restore", (t) => {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const key = crypto.randomUUID(),
    row = crypto.randomUUID(),
    actor = crypto.randomUUID();
  const block = new Y.XmlElement(collectionNode);
  block.setAttribute("id", key);
  doc.getXmlFragment("default").push([block]);
  writeCollection(doc, key, {
    title: "Oficinas",
    fields: [],
    rows: [{ id: row, name: "Território", status: "todo", rank: 0, cells: {} }],
  });
  const entry = childMap(collectionStore(doc).get(key), "rows")!.get(row)!;
  const merge = (prior: Buffer | null) =>
    mergeSnapshot(
      "page",
      prior,
      Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
      actor,
    );
  const initial = merge(null);
  assert.match(searchPage(initial, "territorio")!, /Território/);
  assert.equal(summarizeDocument(doc).collection?.count, 1);
  entry.set("trashed", true);
  const hidden = merge(initial);
  assert.equal(searchPage(hidden, "territorio"), undefined);
  assert.deepEqual(summarizeDocument(doc).collection, {
    count: 0,
    entries: [],
  });
  entry.set("trashed", "true");
  assert.throws(() => merge(hidden));
  entry.delete("trashed");
  assert.match(searchPage(merge(hidden), "territorio")!, /Território/);
  assert.equal(summarizeDocument(doc).collection?.count, 1);
});
