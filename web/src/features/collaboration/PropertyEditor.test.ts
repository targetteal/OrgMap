import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  childMap,
  collectionStore,
  writeCollection,
  readCollection,
  type Field,
} from "./CollectionData";
import { editProperty } from "../../../../packages/content/property-edit";
import { validDateProperty } from "../../../../packages/contracts/collection-period";
import { calculateRollup } from "./CollectionRollup";
import { incomingLinks } from "./RelationDirectory";

function fixture(spec: Field["spec"], values: string[]) {
  const doc = new Y.Doc(),
    id = crypto.randomUUID(),
    key = crypto.randomUUID();
  const field = { id: key, label: "Canal", rank: 1, ...(spec ? { spec } : {}) };
  const rows = values.map((value, i) => ({
    name: "Item " + i,
    id: crypto.randomUUID(),
    rank: i,
    status: "todo" as const,
    cells: value ? { [key]: value } : {},
  }));
  writeCollection(doc, id, { title: "Teste", fields: [field], rows });
  const base = collectionStore(doc).get(id)!;
  const read = () => readCollection(base)!;
  return { doc, id, base, key, field, rows, read };
}
test("Canal mantém índices, bloqueia conflitos e protege opções em uso", () => {
  const { base, read, field, rows, key } = fixture(
    { kind: "select", options: ["Blog", "Site"] },
    ["0", "1"],
  );
  const spec = {
    kind: "select" as const,
    options: ["Blog", "Site", "Podcast"],
  };
  assert.equal(
    editProperty(
      base,
      { before: field, spec, apply: { expected: "0", index: 2 } },
      rows[0].id,
    ),
    undefined,
  );
  assert.equal(read().rows[0].cells[key], "2");
  assert.ok(editProperty(base, { before: field, spec }));
  const before = read().fields[0];
  assert.ok(editProperty(base, { before, presentation: { hidden: [1] } }));
  assert.equal(
    editProperty(base, {
      before,
      presentation: { colors: ["blue", "amber", "green"], order: [2, 1, 0] },
    }),
    undefined,
  );
  assert.equal(read().rows[1].cells[key], "1");
  assert.equal(read().fields[0].presentation?.colors?.[1], "amber");
});
test("Conversão verifica inclusive lixeira e nunca aplica parcialmente", () => {
  const { base, read, key, field, rows } = fixture(undefined, ["1", "abc"]);
  childMap(base, "rows")!.get(rows[1].id)!.set("trashed", true);
  assert.ok(editProperty(base, { before: field, spec: { kind: "number" } }));
  assert.equal(read().fields[0].spec, undefined);
  assert.equal(read().rows[0].cells[key], "1");
  assert.ok(editProperty(base, { before: field, operation: "remove" }));
});
test("Seleção múltipla não perde opções ao tentar converter para única", () => {
  const { base, field, read, key } = fixture(
    { kind: "multiSelect", options: ["A", "B"] },
    ["0,1"],
  );
  assert.ok(
    editProperty(base, {
      before: field,
      spec: { kind: "select", options: ["A", "B"] },
    }),
  );
  assert.equal(editProperty(base, { before: field, spec: null }), undefined);
  assert.equal(read().rows[0].cells[key], "A, B");
});
test("Criar e vincular em relação múltipla alimenta referências e agregações", () => {
  const { base, field, read, key, rows, id } = fixture(
    { kind: "relation", multiple: true },
    [""],
  );
  for (const name of ["Um", "Dois"])
    assert.equal(
      editProperty(
        base,
        {
          before: field,
          link: { name, expected: read().rows[0].cells[key] ?? "" },
        },
        rows[0].id,
      ),
      undefined,
    );
  const data = read(),
    index = new Map([[id, data]]);
  assert.equal(data.rows.length, 3);
  for (const row of data.rows.slice(1)) {
    assert.equal(
      incomingLinks(index, { collectionId: id, rowId: row.id }).length,
      1,
    );
    assert.equal(
      calculateRollup(
        {
          kind: "rollup",
          collectionId: id,
          relationId: key,
          operation: "count",
        },
        index,
        id,
        row.id,
      )?.text,
      "1",
    );
  }
  assert.ok(editProperty(base, { before: field, spec: { kind: "relation" } }));
});
test("Alterar fase do status mantém o vínculo e atualiza o Kanban", () => {
  const { base, rows, read } = fixture(undefined, [""]);
  const status = {
    id: crypto.randomUUID(),
    label: "Em pauta",
    phase: "todo" as const,
  };
  assert.equal(editProperty(base, { status }), undefined);
  childMap(base, "rows")!.get(rows[0].id)!.set("stage", status.id);
  assert.ok(editProperty(base, { previous: status, status, remove: true }));
  assert.equal(
    editProperty(base, {
      previous: status,
      status: { ...status, phase: "doing" },
    }),
    undefined,
  );
  assert.equal(read().rows[0].status, "doing");
});
test("Data preserva datas civis, intervalos e hora local", () => {
  for (const value of [
    "2026-12-15",
    "2026-12-15/2026-12-18",
    "2026-12-15T11:00/2026-12-15T12:00",
  ])
    assert.ok(validDateProperty(value));
  for (const value of [
    "2026-02-29",
    "2026-12-01T24:01",
    "2026-12-01T11:00/2026-12-01T10:59",
  ])
    assert.ok(!validDateProperty(value));
});

test("Criar, configurar, duplicar e ordenar botão mantém a automação e confirmação", () => {
  const { base, read } = fixture(undefined, [""]);
  const spec = {
    kind: "button" as const,
    action: "automation" as const,
    automationId: crypto.randomUUID(),
  };
  assert.equal(
    editProperty(base, { create: { label: "Revisar", spec } }),
    undefined,
  );
  const before = read().fields[1];
  assert.equal(
    editProperty(base, {
      before,
      presentation: { confirm: true, icon: "button" },
    }),
    undefined,
  );
  assert.equal(
    editProperty(base, { before: read().fields[1], operation: "duplicate" }),
    undefined,
  );
  assert.equal(read().fields.length, 3);
  const copy = read().fields.find((f) => f.label.includes("cópia"))!;
  assert.deepEqual(copy.spec, spec);
  assert.equal(copy.presentation?.confirm, true);
  assert.equal(
    editProperty(base, { before: read().fields[1], operation: "up" }),
    undefined,
  );
  assert.notEqual(read().fields[0].label, "Canal");
});
test("Status personalizados preservam cor e ordem ao recarregar", () => {
  const { base, read, doc, id } = fixture(undefined, [""]);
  const a = {
    id: crypto.randomUUID(),
    label: "Agendado",
    phase: "doing" as const,
  };
  const b = {
    id: crypto.randomUUID(),
    label: "Revisão",
    phase: "doing" as const,
  };
  for (const status of [a, b])
    assert.equal(editProperty(base, { status }), undefined);
  assert.equal(
    editProperty(base, {
      previous: b,
      status: { ...b, color: "blue" },
      move: "up",
    }),
    undefined,
  );
  assert.equal(read().statusOptions?.[0].label, b.label);
  const next = new Y.Doc();
  Y.applyUpdate(next, Y.encodeStateAsUpdate(doc));
  assert.equal(
    readCollection(collectionStore(next).get(id))?.statusOptions?.[0].color,
    "blue",
  );
});
