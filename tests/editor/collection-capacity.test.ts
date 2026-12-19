import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import * as Y from "yjs";
import {
  childMap,
  collectionNode,
  collectionStore,
  parseCollection,
  readCollection,
  writeCollection,
  type CollectionData,
  type Field,
  type Row,
} from "../../packages/content/collection-data.js";
import { mergeSnapshot } from "../../server/modules/collaboration/documents.js";

function uid(number: number) {
  return "00000000-0000-4000-8000-" + number.toString(16).padStart(12, "0");
}

const collectionId = uid(1);
const secondId = uid(2);
const memberId = uid(3);
const fields: Field[] = Array.from({ length: 12 }, (_, rank) => ({
  id: uid(10 + rank),
  rank,
  label: "",
}));
const fullValue = "ã".repeat(100);
const invalidRequest = { status: 400, code: "INVALID_REQUEST" };

function row(rank: number, columns: Field[], value = fullValue): Row {
  return {
    id: uid(100 + rank),
    name: value,
    rank,
    status: "todo",
    cells: Object.fromEntries(columns.map(({ id }) => [id, value])),
  };
}

function collection(count: number, columns = fields): CollectionData {
  return {
    title: "",
    fields: columns,
    rows: Array.from({ length: count }, (_, rank) => row(rank, columns)),
  };
}

function createDoc(t: TestContext, snapshot?: Buffer) {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  if (snapshot) Y.applyUpdate(doc, snapshot);
  return doc;
}

function addCollection(doc: Y.Doc, id: string, data: CollectionData) {
  writeCollection(doc, id, data);
  const node = new Y.XmlElement<{ id: string }>(collectionNode);
  node.setAttribute("id", id);
  doc.getXmlFragment("default").push([node]);
}

function apply(doc: Y.Doc, current: Buffer | null = null, vector?: Uint8Array) {
  const update = Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString(
    "base64",
  );
  return mergeSnapshot("page", current, update, memberId);
}

function storedRows(doc: Y.Doc, id = collectionId) {
  const rows = childMap(collectionStore(doc).get(id), "rows");
  assert.ok(rows);
  return rows;
}

function addRow(doc: Y.Doc, entry: Row) {
  storedRows(doc).set(
    entry.id,
    new Y.Map<unknown>(
      Object.entries({
        name: entry.name,
        rank: entry.rank,
        status: entry.status,
        ...entry.cells,
      }),
    ),
  );
}

test("accepts 200 records with all 12 fields and rejects record 201", (t) => {
  const data = collection(200);
  assert.deepEqual(parseCollection(data), data);
  const doc = createDoc(t);
  addCollection(doc, collectionId, data);
  const saved = apply(doc);
  const restored = createDoc(t, saved);
  assert.deepEqual(
    readCollection(collectionStore(restored).get(collectionId)),
    data,
  );

  const vector = Y.encodeStateVector(restored);
  const extra = row(200, fields);
  assert.equal(parseCollection({ ...data, rows: [...data.rows, extra] }), null);
  addRow(restored, extra);
  assert.throws(() => apply(restored, saved, vector), invalidRequest);
});

test("enforces a 300,000 character budget across collections on the page", (t) => {
  const doc = createDoc(t);
  // 200 × 1,300 + 30 × 1,300 + 1,000, including the name of each row.
  addCollection(doc, collectionId, collection(200));
  const second = collection(30);
  second.rows.push(row(30, fields.slice(0, 9)));
  addCollection(doc, secondId, second);
  const saved = apply(doc);
  const restored = createDoc(t, saved);
  assert.deepEqual(
    readCollection(collectionStore(restored).get(secondId)),
    second,
  );

  const vector = Y.encodeStateVector(restored);
  storedRows(restored, secondId).get(uid(130))!.set(fields[9].id, "x");
  assert.throws(() => apply(restored, saved, vector), invalidRequest);
});

test("concurrent row updates converge at capacity and reject overflow from another replica", (t) => {
  const base = createDoc(t);
  addCollection(base, collectionId, collection(198));
  const saved = apply(base);
  const vector = Y.encodeStateVector(base);

  const first = createDoc(t, saved);
  const second = createDoc(t, saved);
  const third = createDoc(t, saved);
  addRow(first, row(198, fields));
  addRow(second, row(199, fields));
  addRow(third, row(200, fields));
  const firstThenSecond = apply(second, apply(first, saved, vector), vector);
  const secondThenFirst = apply(first, apply(second, saved, vector), vector);
  const read = (snapshot: Buffer) =>
    readCollection(collectionStore(createDoc(t, snapshot)).get(collectionId));

  assert.deepEqual(read(firstThenSecond), collection(200));
  assert.deepEqual(read(secondThenFirst), collection(200));
  assert.throws(() => apply(third, firstThenSecond, vector), invalidRequest);
  assert.deepEqual(read(firstThenSecond), collection(200));
});

test("preserves the former 40-record snapshot, typed fields, location and period", (t) => {
  const typedFields: Field[] = [
    {
      id: fields[0].id,
      rank: 0,
      label: "Quantidade",
      spec: { kind: "number" },
    },
    {
      id: fields[1].id,
      rank: 1,
      label: "Confirmado",
      spec: { kind: "checkbox" },
    },
  ];
  const data: CollectionData = {
    title: "Agenda anterior",
    fields: typedFields,
    rows: Array.from({ length: 40 }, (_, rank) => ({
      ...row(rank, [], "Encontro"),
      period: "2028-02-29/2028-03-01",
      location: "-23.55,-46.63",
      cells: { [typedFields[0].id]: "2.5", [typedFields[1].id]: "true" },
    })),
  };
  const doc = createDoc(t);
  addCollection(doc, collectionId, data);
  const legacy = Buffer.from(Y.encodeStateAsUpdate(doc));
  const vector = Y.encodeStateVector(doc);
  const oldRow = storedRows(doc).get(data.rows[0].id);
  assert.ok(oldRow);
  oldRow.set("status", "done");
  const restored = createDoc(t, apply(doc, legacy, vector));
  data.rows[0].status = "done";
  assert.deepEqual(
    readCollection(collectionStore(restored).get(collectionId)),
    data,
  );
});

test("preflight accounts for UTF-8, Yjs overhead and existing page text", async (t) => {
  const { fitsCollectionCopy } =
    await import("../../web/src/features/collaboration/CollectionCapacity.js");
  const { fitsCollectionText, collectionTextSize } =
    await import("../../packages/content/collection-data.js");
  const doc = createDoc(t);
  const dense = (count: number) => ({
    ...collection(count),
    rows: Array.from({ length: count }, (_, rank) =>
      row(rank, fields, "界".repeat(100)),
    ),
  });
  const first = { id: collectionId, data: dense(200), reuse: false };
  const second = { id: secondId, data: dense(30), reuse: false };
  assert.equal(collectionTextSize(first.data), 260000);
  assert.equal(fitsCollectionCopy(doc, [first], 100), true);
  assert.equal(fitsCollectionCopy(doc, [first, second], 100), false);
  assert.equal(collectionStore(doc).size, 0);
  addCollection(doc, collectionId, first.data);
  assert.equal(fitsCollectionText(doc, 40000), true);
  assert.equal(fitsCollectionText(doc, 40001), false);
  assert.equal(fitsCollectionCopy(doc, [second], 100), true);
});

test("recovery keeps the accepted 200, moves only unconfirmed rows and tolerates replay", async (t) => {
  const { overflowCount, planOverflow } =
    await import("../../web/src/features/collaboration/CollectionRecovery.js");
  const initial = createDoc(t);
  addCollection(initial, collectionId, collection(199, fields.slice(0, 2)));
  const saved = apply(initial);
  const confirmed = createDoc(t, saved),
    local = createDoc(t, saved);
  const vector = Y.encodeStateVector(initial);
  const extra = row(201, fields.slice(0, 2), "pendente");
  addRow(confirmed, row(200, fields.slice(0, 2), "confirmado"));
  addRow(local, extra);
  const rejected = Y.encodeStateAsUpdate(local, vector);
  const accepted = apply(confirmed, saved, vector);
  Y.applyUpdate(local, accepted);
  assert.equal(overflowCount(local), 1);
  const plan = planOverflow(local, confirmed);
  assert.deepEqual(plan.moved, ["pendente"]);
  assert.equal(overflowCount(local), 1);
  assert.equal(collectionStore(confirmed).size, 1);
  const repaired = mergeSnapshot(
    "page",
    accepted,
    Buffer.from(plan.update).toString("base64"),
    memberId,
  );
  const replay = mergeSnapshot(
    "page",
    repaired,
    Buffer.from(rejected).toString("base64"),
    memberId,
  );
  const result = createDoc(t, replay);
  assert.equal(overflowCount(result), 0);
  const root = collectionStore(result);
  assert.deepEqual(
    readCollection(root.get(collectionId)),
    readCollection(collectionStore(confirmed).get(collectionId)),
  );
  assert.equal(root.size, 2);
  const additional = [...root.keys()].find((k) => k !== collectionId)!;
  assert.deepEqual(readCollection(root.get(additional))?.rows, [extra]);
  Y.applyUpdate(local, plan.snapshot);
  assert.equal(overflowCount(local), 0);
  assert.deepEqual(
    readCollection(collectionStore(local).get(additional)),
    readCollection(root.get(additional)),
  );
});
