import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  collectionViewsRoot,
  type SavedView,
} from "../../../../packages/contracts/collection-views";
import { mergeSnapshot } from "../../../../server/modules/collaboration/documents";
import { validPropertyCell, validSpec, type PropertySpec } from "../../../../packages/contracts/collection-property";
import {
  childMap,
  collectionNode,
  collectionStore,
  parseCollection,
  readCollection,
  writeCollection,
  type CollectionData,
} from "./CollectionData";

const memberId = crypto.randomUUID();
const collectionId = crypto.randomUUID();
const fields = ["Pessoa responsável", "Local"].map((label, rank) => ({
  id: crypto.randomUUID(),
  label,
  rank,
}));
const row = {
  id: crypto.randomUUID(),
  name: "Reunião de abertura",
  status: "todo" as const,
  rank: 0,
  cells: { [fields[0].id]: "Ana", [fields[1].id]: "São Paulo" },
};
const legacy: CollectionData = { title: "Agenda", fields, rows: [row] };

test("propriedades novas sobrevivem à leitura do documento e recusam valores fora do tipo", () => {
  const entries: { spec: PropertySpec; value: string; invalid: string }[] = [
    { spec: { kind: "select", options: ["Editorial", "Pesquisa"] }, value: "1", invalid: "2" },
    { spec: { kind: "multiSelect", options: ["Editorial", "Pesquisa"] }, value: "0,1", invalid: "1,1" },
    { spec: { kind: "date" }, value: "2026-12-21/2026-12-24", invalid: "2026-12-24/2026-12-21" },
    { spec: { kind: "status" }, value: "doing", invalid: "other" },
    { spec: { kind: "place" }, value: "-23.55,-46.63", invalid: "-101,20" },
    { spec: { kind: "person" }, value: Array.from({ length: 4 }, () => crypto.randomUUID()).join(","), invalid: "Ana" },
    { spec: { kind: "url" }, value: "https://example.test", invalid: "https://example.test\n" },
  ];
  const list = entries.map(({ spec }, rank) => ({ id: crypto.randomUUID(), rank, label: spec.kind, spec }));
  const cells = Object.fromEntries(entries.map(({ value }, index) => [list[index].id, value]));
  const doc = new Y.Doc();
  try {
    const data = { ...legacy, fields: list, rows: [{ ...row, cells }] };
    writeCollection(doc, collectionId, data);
    assert.deepEqual(readCollection(collectionStore(doc).get(collectionId)), data);
    for (const { spec, invalid } of entries) {
      assert.ok(validSpec(spec));
      assert.ok(!validPropertyCell(spec, invalid));
    }
  } finally {
    doc.destroy();
  }
});
const savedView: SavedView = {
  collectionId,
  name: "Em andamento por data",
  layout: "calendar",
  status: "doing",
  sort: "start",
};

function fixture(period?: string) {
  const doc = new Y.Doc();
  writeCollection(doc, collectionId, {
    ...legacy,
    rows: [period ? { ...row, period } : row],
  });
  const node = new Y.XmlElement(collectionNode);
  node.setAttribute("id", collectionId);
  doc.getXmlFragment("default").push([node]);
  return doc;
}

function merge(
  doc: Y.Doc,
  previous: Buffer | null = null,
  vector?: Uint8Array,
) {
  const update = Y.encodeStateAsUpdate(doc, vector);
  return mergeSnapshot(
    "page",
    previous,
    Buffer.from(update).toString("base64"),
    memberId,
  );
}

function replica(snapshot: Buffer) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, snapshot);
  return doc;
}

function rowMap(doc: Y.Doc) {
  return childMap(collectionStore(doc).get(collectionId), "rows")!.get(row.id)!;
}

function setView(doc: Y.Doc, properties: Record<string, unknown>) {
  const entry = new Y.Map(Object.entries(properties));
  doc.getMap(collectionViewsRoot).set(crypto.randomUUID(), entry);
  return entry;
}

test("snapshot legado e extensão incremental preservam coleção, período e vista", (t) => {
  const author = fixture();
  const initial = merge(author);
  const oldReader = replica(initial);
  t.after(() => {
    author.destroy();
    oldReader.destroy();
  });
  assert.deepEqual(
    readCollection(collectionStore(oldReader).get(collectionId)),
    legacy,
  );
  assert.equal(oldReader.share.has(collectionViewsRoot), false);

  const vector = Y.encodeStateVector(author);
  const period = "2028-02-29/2028-03-05";
  rowMap(author).set("period", period);
  setView(author, savedView);
  const reader = replica(merge(author, initial, vector));
  t.after(() => reader.destroy());
  assert.equal(rowMap(reader).get("period"), period);
  assert.deepEqual(readCollection(collectionStore(reader).get(collectionId)), {
    ...legacy,
    rows: [{ ...row, period }],
  });
  const entry = Array.from(reader.getMap(collectionViewsRoot).values())[0];
  assert.ok(entry instanceof Y.Map);
  assert.deepEqual(entry.toJSON(), savedView);
});

test("editores concorrentes preservam as alterações em duas propriedades e o período inteiro", (t) => {
  const base = fixture("2027-01-01/2027-01-31");
  const snapshot = merge(base);
  const vector = Y.encodeStateVector(base);
  const left = replica(snapshot);
  const right = replica(snapshot);
  t.after(() => {
    base.destroy();
    left.destroy();
    right.destroy();
  });

  const leftPeriod = "2027-02-01/2027-02-28";
  const rightPeriod = "2027-03-01/2027-03-31";
  rowMap(left).set(fields[0].id, "Bia");
  rowMap(left).set("period", leftPeriod);
  rowMap(right).set(fields[1].id, "Recife");
  rowMap(right).set("period", rightPeriod);
  const leftFirst = replica(
    merge(right, merge(left, snapshot, vector), vector),
  );
  const rightFirst = replica(
    merge(left, merge(right, snapshot, vector), vector),
  );
  t.after(() => {
    leftFirst.destroy();
    rightFirst.destroy();
  });

  const result = readCollection(collectionStore(leftFirst).get(collectionId));
  assert.deepEqual(
    result,
    readCollection(collectionStore(rightFirst).get(collectionId)),
  );
  assert.deepEqual(result?.rows[0].cells, {
    [fields[0].id]: "Bia",
    [fields[1].id]: "Recife",
  });
  assert.ok([leftPeriod, rightPeriod].includes(result?.rows[0].period ?? ""));
});

test("parser recusa propriedades duplicadas e valores fora do contrato", () => {
  assert.equal(
    parseCollection({ ...legacy, fields: [...fields, { ...fields[0] }] }),
    null,
  );
  assert.equal(parseCollection({ ...legacy, rows: [row, { ...row }] }), null);
  assert.equal(
    parseCollection({ ...legacy, rows: [{ ...row, period: "2027-02-29" }] }),
    null,
  );
  assert.equal(
    parseCollection({
      ...legacy,
      rows: [{ ...row, cells: { other: "inexistente" } }],
    }),
    null,
  );
});

test("servidor recusa alterações de coleção fora do contrato", async (t) => {
  const base = fixture();
  const snapshot = merge(base);
  const vector = Y.encodeStateVector(base);
  t.after(() => base.destroy());
  const cases: [string, (doc: Y.Doc) => void][] = [
    ["status fora do contrato", (doc) => rowMap(doc).set("status", "waiting")],
    [
      "propriedade desconhecida",
      (doc) => rowMap(doc).set(crypto.randomUUID(), "valor"),
    ],
    [
      "ordem inversa",
      (doc) => rowMap(doc).set("period", "2027-03-01/2027-02-28"),
    ],
    ["fora do globo", (doc) => rowMap(doc).set("location", "-90.001,31")],
    ["longitude inválida", (doc) => rowMap(doc).set("location", "-23,181")],
    ["coordenada parcial", (doc) => rowMap(doc).set("location", "-23,")],
    ["data impossível", (doc) => rowMap(doc).set("period", "2027-02-29")],
    [
      "período fracionado em campos",
      (doc) =>
        rowMap(doc).set("period", {
          start: "2027-04-01",
          end: "2027-04-07",
        }),
    ],
    [
      "vista órfã",
      (doc) =>
        setView(doc, { ...savedView, collectionId: crypto.randomUUID() }),
    ],
    [
      "vista com formato inválido",
      (doc) => setView(doc, { ...savedView, layout: "grid" }),
    ],
    [
      "vista com propriedade repetida em chave alternativa",
      (doc) =>
        setView(doc, {
          ...savedView,
          Name: savedView.name,
        }),
    ],
  ];
  for (const [name, edit] of cases) {
    await t.test(name, (caseTest) => {
      const candidate = replica(snapshot);
      caseTest.after(() => candidate.destroy());
      edit(candidate);
      assert.throws(() => merge(candidate, snapshot, vector), {
        status: 400,
        code: "INVALID_REQUEST",
      });
    });
  }
});

test("tipos, relações e fórmula preservam seus IDs na projeção e conferem valores no servidor", () => {
  const doc = fixture(),
    store = childMap(collectionStore(doc).get(collectionId), "fields")!;
  const record = rowMap(doc);
  const count = fields[0].id,
    related = fields[1].id;
  store.get(count)!.set("spec", { kind: "number" });
  store.get(related)!.set("spec", { kind: "relation" });
  record.set(count, "2.5");
  record.set(related, crypto.randomUUID());
  const calculated = crypto.randomUUID();
  const spec = { kind: "formula", operator: "*", left: count, right: count };
  store.set(
    calculated,
    new Y.Map<unknown>(Object.entries({ label: "Área", rank: 3, spec })),
  );
  setView(doc, { ...savedView, layout: "gallery", cover: calculated });
  const clone = replica(merge(doc));
  assert.deepEqual(
    readCollection(collectionStore(clone).get(collectionId))?.fields[2].spec,
    spec,
  );
  for (const [id, value] of [
    [count, "Infinity"],
    [related, "outra página"],
    [calculated, "100"],
  ]) {
    const invalid = replica(merge(doc));
    rowMap(invalid).set(id, value);
    assert.throws(() => merge(invalid));
    assert.equal(
      readCollection(collectionStore(invalid).get(collectionId)),
      null,
    );
  }
  store.get(calculated)!.set("spec", { ...spec, operator: "eval" });
  assert.throws(() => merge(doc));
});
