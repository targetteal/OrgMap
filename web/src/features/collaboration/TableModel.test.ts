import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  childMap,
  collectionStore,
  readCollection,
  writeCollection,
  type CollectionData,
} from "./CollectionData";
import {
  ambiguousOrder,
  confirmOrder,
  moveRank,
  reordered,
  summarize,
} from "./TableModel";

function fixture() {
  const doc = new Y.Doc(),
    id = crypto.randomUUID();
  const fields: CollectionData["fields"] = [
    {
      id: crypto.randomUUID(),
      rank: 0,
      label: "Custo",
      spec: { kind: "number" },
    },
    { id: crypto.randomUUID(), rank: 1, label: "Responsável" },
  ];
  const rows: CollectionData["rows"] = ["10.5", "-2", "0", ""].map(
    (value, rank) => ({
      id: crypto.randomUUID(),
      rank,
      name: String(rank),
      status: "todo",
      cells: { [fields[0].id]: value },
    }),
  );
  const data = { title: "Oficinas", fields, rows };
  writeCollection(doc, id, data);
  const collection = collectionStore(doc).get(id)!;
  return { data, collection, doc, ids: rows.map((r) => r.id) };
}

test("rank movement preserves hidden positions, concurrent cell edits and one Yjs transaction", () => {
  const { data, collection, doc, ids } = fixture();
  const [a, b, c, d] = ids;
  childMap(collection, "rows")!.get(a)!.set("name", "Editado");
  let writes = 0;
  doc.on("update", () => writes++);
  assert.equal(moveRank(collection, "rows", data, [a, c, d], d, a), true);
  assert.equal(writes, 1);
  const live = readCollection(collection)!;
  assert.deepEqual(
    live.rows.map((r) => r.id),
    [d, b, a, c],
  );
  assert.equal(live.rows[2].name, "Editado");
  assert.equal(moveRank(collection, "rows", data, ids, a, b), false);
  assert.equal(writes, 1);
  assert.equal(reordered(live.rows, [a, d], a, d), undefined);
  doc.destroy();
});
test("tied ranks, property identity and column aggregates", () => {
  const { data, collection, doc } = fixture();
  const [cost, person] = data.fields;
  childMap(collection, "fields")!.get(person.id)!.set("rank", 0);
  const live = readCollection(collection)!;
  const ids = live.fields.map((f) => f.id);
  assert.equal(moveRank(collection, "fields", live, ids, ids[1], ids[0]), true);
  const result = readCollection(collection)!;
  assert.deepEqual(
    result.fields.map((f) => f.id),
    ids.reverse(),
  );
  assert.equal(summarize(result.rows, cost, "sum"), "8,5");
  assert.equal(summarize(result.rows, cost, "empty"), "1");
  assert.equal(summarize(result.rows, cost, "min"), "-2");
  assert.equal(summarize(result.rows.slice(0, 2), cost, "mean"), "4,25");
  assert.equal(summarize([], cost, "mean"), "—");
  assert.equal(summarize(result.rows, person, "count"), "0");
  doc.destroy();
});

test("offline moves into the same gap converge and signal a position conflict until reviewed", () => {
  const { doc, collection, ids } = fixture();
  const [a, b, c, d] = ids;
  ids.forEach((key, i) =>
    childMap(collection, "rows")!
      .get(key)!
      .set("rank", (i + 1) * 1024),
  );
  const snapshot = readCollection(collection)!;
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  const replica = Array.from(collectionStore(other).values())[0];
  assert.ok(moveRank(collection, "rows", snapshot, ids, a, b));
  assert.ok(moveRank(replica, "rows", snapshot, ids, d, c));
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  const live = readCollection(collection)!;
  assert.deepEqual(readCollection(replica), live);
  assert.equal(ambiguousOrder(live.rows), true);
  assert.equal(confirmOrder(collection, snapshot), false);
  assert.ok(confirmOrder(collection, live));
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  const final = readCollection(replica)!;
  assert.equal(ambiguousOrder(final.rows), false);
  assert.deepEqual(
    final.rows.map((r) => r.id),
    live.rows.map((r) => r.id),
  );
  doc.destroy();
  other.destroy();
});
