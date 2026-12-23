import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import {
  bounds,
  cellText,
  inRange,
  insertSlot,
  tableText,
  tileText,
} from "./TableRange";
import { parseDelimited, planPaste, applyPaste } from "./TablePaste";
import {
  writeCollection,
  readCollection,
  collectionStore,
  childMap,
  type CollectionData,
  type Field,
  type Row,
} from "./CollectionData";

const tag: Field = {
  id: randomUUID(),
  label: "Canal",
  rank: 0,
  spec: { kind: "select", options: ["Site", "Blog"] },
};
const events: Field = {
  id: randomUUID(),
  label: "Edição",
  rank: 1,
  spec: { kind: "multiSelect", options: ["Verão", "Inverno"] },
};
const makeRow = (name: string, rank: number): Row => ({
  id: randomUUID(),
  name,
  status: "todo",
  rank,
  cells: {},
});
function fixture() {
  const data: CollectionData = {
    title: "Pautas",
    fields: [tag, events],
    rows: [makeRow("Ana", 0), makeRow("Beto", 1)],
  };
  const doc = new Y.Doc(),
    id = randomUUID();
  writeCollection(doc, id, data);
  const collection = collectionStore(doc).get(id)!;
  return { data, collection, read: () => readCollection(collection)! };
}
test("seleção invertida conserva o intervalo e não atravessa vistas", () => {
  const {
    data: { rows },
  } = fixture();
  const columns = ["name", "status", tag.id];
  const s = {
    from: { row: rows[1].id, column: tag.id },
    to: { row: rows[0].id, column: "status" },
    scope: "vista",
  };
  const b = bounds(s, rows, columns, "vista");
  assert.deepEqual(b, { top: 0, bottom: 1, left: 1, right: 2 });
  assert.ok(inRange(b, 0, 2));
  assert.equal(inRange(b, 1, 0), false);
  assert.equal(bounds(s, rows, columns, "outra"), undefined);
  assert.equal(bounds(s, rows, columns.slice(0, 2), "vista"), undefined);
});
test("o clipboard mantém aspas, tabulações, quebras de linha e vazios ao preencher", () => {
  const sample = [
    ["A\tB", '"texto"'],
    ["A\nB", ""],
  ];
  const text = tableText(sample);
  assert.deepEqual(parseDelimited(text), sample);
  assert.deepEqual(
    parseDelimited(tileText(text, { top: 0, bottom: 3, left: 0, right: 1 })),
    [...sample, ...sample],
  );
});
test("colar por rótulo ignora colunas ocultas, preserva status e permite desfazer e refazer", () => {
  const { data, collection, read } = fixture();
  const columns = ["name", tag.id, events.id];
  const plan = planPaste(
    data,
    data.rows,
    data.rows[0].id,
    1,
    "Blog\tVerão; Inverno\nSite\tInverno",
    "todo",
    undefined,
    columns,
  );
  const undo = applyPaste(collection, plan, data.rows);
  const row = read().rows[0];
  assert.equal(row.status, "todo");
  assert.equal(row.cells[tag.id], "1");
  assert.equal(row.cells[events.id], "0,1");
  assert.equal(
    cellText(row, events.id, data, new Map(), () => ""),
    "Verão; Inverno",
  );
  assert.ok(undo());
  assert.deepEqual(read().rows[0].cells, {});
  const again = applyPaste(collection, plan, data.rows);
  childMap(collection, "rows")!.get(row.id)!.set(tag.id, "0");
  assert.equal(again(), false);
  assert.equal(read().rows[0].cells[tag.id], "0");
  assert.throws(() =>
    planPaste(data, data.rows, row.id, 1, "Blog", "todo", undefined, [
      "name",
      "removida",
    ]),
  );
});
test("inserção entre posições consecutivas é reversível e respeita uma edição concorrente", () => {
  const { data, collection, read } = fixture();
  const slot = insertSlot(collection, data, data.rows[0].id, true, {
    kind: "rows",
    status: "todo",
  });
  assert.deepEqual(
    read().rows.map((r) => r.name),
    ["Ana", "", "Beto"],
  );
  assert.ok(slot.undo());
  assert.deepEqual(
    read().rows.map((r) => r.rank),
    [0, 1],
  );
  assert.ok(slot.redo());
  childMap(collection, "rows")!
    .get(slot.id)!
    .set("name", "Texto de outra pessoa");
  assert.equal(slot.undo(), false);
  assert.equal(read().rows[1].name, "Texto de outra pessoa");
  slot.dispose();
});
test("inserção relativa de propriedade e proteção de colunas preenchidas", () => {
  const { data, collection, read } = fixture();
  const slot = insertSlot(collection, data, events.id, false, {
    kind: "fields",
    label: "Notas",
  });
  assert.deepEqual(
    read().fields.map((f) => f.label),
    ["Canal", "Notas", "Edição"],
  );
  assert.ok(slot.undo());
  assert.ok(slot.redo());
  childMap(collection, "rows")!.get(data.rows[1].id)!.set(slot.id, "Rascunho");
  assert.equal(slot.undo(), false);
  slot.dispose();
});
test("colagem de pessoas exige nome inequívoco e a prévia não exibe IDs", () => {
  const first = randomUUID(),
    second = randomUUID();
  const person: Field = {
    id: randomUUID(),
    label: "Responsável",
    rank: 0,
    spec: { kind: "person" },
  };
  const data = { ...fixture().data, fields: [person] };
  const plan = (names: Map<string, string>) =>
    planPaste(
      data,
      data.rows,
      data.rows[0].id,
      3,
      "Ana",
      "todo",
      undefined,
      undefined,
      names,
    );
  assert.throws(
    () =>
      plan(
        new Map([
          [first, "Ana"],
          [second, "Ana"],
        ]),
      ),
    /pessoa/,
  );
  assert.throws(() => plan(new Map()), /pessoa/);
  assert.equal(plan(new Map([[first, "Ana"]])).preview[0].after, "Ana");
});
test("relações múltiplas são conferidas uma por uma antes de escrever", () => {
  const { data } = fixture();
  const relation: Field = {
    id: randomUUID(),
    rank: 0,
    label: "Pautas",
    spec: { kind: "relation", multiple: true },
  };
  data.rows.push(makeRow("Cris", 2));
  data.fields = [relation];
  const id = randomUUID(),
    doc = new Y.Doc();
  writeCollection(doc, id, data);
  const map = collectionStore(doc).get(id)!;
  const plan = planPaste(
    data,
    data.rows,
    data.rows[2].id,
    3,
    "Ana; Beto",
    "todo",
  );
  assert.equal(plan.preview[0].after, "Ana; Beto");
  childMap(map, "rows")!.get(data.rows[0].id)!.set("name", "Alterado");
  assert.throws(() => applyPaste(map, plan), /relacionado/);
  assert.equal(readCollection(map)!.rows[2].cells[relation.id], undefined);
  doc.destroy();
});
