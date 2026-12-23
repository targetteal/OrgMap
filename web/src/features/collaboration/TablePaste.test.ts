import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { applyPaste, planPaste } from "./TablePaste";
import {
  childMap,
  collectionLimits,
  collectionTextSize,
  collectionStore,
  readCollection,
  writeCollection,
  type CollectionData,
  type Field,
  type Row,
} from "./CollectionData";
const textField: Field = { id: randomUUID(), label: "Notas", rank: 0 };
const numberField: Field = {
  id: randomUUID(),
  label: "Quantidade",
  rank: 1,
  spec: { kind: "number" },
};
const checkboxField: Field = {
  id: randomUUID(),
  label: "Confirmado",
  rank: 2,
  spec: { kind: "checkbox" },
};
const relationField: Field = {
  id: randomUUID(),
  label: "Relacionado",
  rank: 3,
  spec: { kind: "relation" },
};
const row = (name: string, rank: number): Row => ({
  id: randomUUID(),
  name,
  status: "todo",
  rank,
  cells: {},
});
function data(fields: Field[] = [textField]): CollectionData {
  return { title: "Coleção", fields, rows: [row("Ana", 0), row("Beto", 1)] };
}
function fixture(input = data()) {
  const doc = new Y.Doc(),
    id = randomUUID();
  writeCollection(doc, id, input);
  const collection = collectionStore(doc).get(id)!;
  const rows = childMap(collection, "rows")!;
  return {
    doc,
    collection,
    rows,
    input,
    snapshot: () => readCollection(collection)!,
  };
}

test("colar um status personalizado mantém a fase e o desfazer restaura a opção anterior", () => {
  const f = fixture({ ...data(), statusOptions: [{ id: randomUUID(), label: "Aguardando aprovação", phase: "doing" }] });
  try {
    const [item] = f.input.rows;
    const [option] = f.input.statusOptions!;
    const plan = planPaste(f.input, f.input.rows, item.id, 1, option.label, "todo");
    const undo = applyPaste(f.collection, plan);
    assert.equal(f.snapshot().rows[0].status, "doing");
    assert.equal(f.snapshot().rows[0].stage, option.id);
    const configured = f.snapshot();
    const change = planPaste(configured, configured.rows, item.id, 1, "Concluído", "todo");
    assert.equal(change.preview[0].before, option.label);
    const restore = applyPaste(f.collection, change);
    assert.equal(f.snapshot().rows[0].stage, undefined);
    assert.equal(undo(), false);
    assert.equal(restore(), true);
    assert.equal(f.snapshot().rows[0].stage, option.id);
  } finally {
    f.doc.destroy();
  }
});

test("planeja TSV em ordem visível sem mutar origem e aplica/desfaz em transações únicas", () => {
  const f = fixture();
  try {
    const old = JSON.stringify(f.input);
    const visible = [...f.input.rows].reverse();
    const plan = planPaste(
      f.input,
      visible,
      visible[0].id,
      0,
      "Novo B\tEm andamento\t29/02/2028\tlinha B\nNovo A\tConcluído\t2028-03-01/2028-03-05\tlinha A\n",
      "todo",
    );
    assert.equal(JSON.stringify(f.input), old);
    assert.equal(plan.created, 0);
    assert.deepEqual(plan.preview[1], {
      label: "Status",
      before: "A fazer",
      after: "Em andamento",
      row: 1,
      destination: "Beto",
      isNew: false,
    });
    let transactions = 0;
    f.doc.on("afterTransaction", () => transactions++);
    const undo = applyPaste(f.collection, plan);
    assert.equal(transactions, 1);
    const snapshot = f.snapshot();
    assert.equal(snapshot.rows[1].name, "Novo B");
    assert.equal(snapshot.rows[1].period, "2028-02-29");
    assert.equal(snapshot.rows[0].status, "done");
    assert.equal(snapshot.rows[0].cells[textField.id], "linha A");
    assert.equal(undo(), true);
    assert.equal(transactions, 2);
    assert.equal(undo(), false);
    assert.deepEqual(f.snapshot(), f.input);
  } finally {
    f.doc.destroy();
  }
});
test("campos remotos não tocados são preservados ao aplicar e desfazer", () => {
  const f = fixture(data([textField, numberField]));
  try {
    const plan = planPaste(
      f.input,
      f.input.rows,
      f.input.rows[0].id,
      3,
      "Nota local",
      "todo",
    );
    f.rows.get(f.input.rows[0].id)!.set(numberField.id, "12");
    const undo = applyPaste(f.collection, plan);
    f.rows.get(f.input.rows[0].id)!.set(numberField.id, "24");
    assert.equal(undo(), true);
    assert.equal(f.snapshot().rows[0].cells[numberField.id], "24");
  } finally {
    f.doc.destroy();
  }
});
test("conflito numa célula ou mudança no schema impede toda a aplicação", () => {
  for (const conflict of ["value", "schema", "removed"]) {
    const f = fixture();
    try {
      const plan = planPaste(
        f.input,
        f.input.rows,
        f.input.rows[0].id,
        3,
        "A\nB",
        "todo",
      );
      if (conflict === "value")
        f.rows.get(f.input.rows[1].id)!.set(textField.id, "Remoto");
      if (conflict === "schema")
        childMap(f.collection, "fields")!
          .get(textField.id)!
          .set("label", "Novo rótulo");
      if (conflict === "removed") f.rows.delete(f.input.rows[1].id);
      const before = f.collection.toJSON();
      assert.throws(() => applyPaste(f.collection, plan), /mud|alter|remov/);
      assert.deepEqual(f.collection.toJSON(), before);
    } finally {
      f.doc.destroy();
    }
  }
});
test("desfazer recusa edição posterior inclusive ABA e troca de identidade Yjs", () => {
  for (const conflict of ["value", "aba", "identity"]) {
    const f = fixture();
    try {
      const undo = applyPaste(
        f.collection,
        planPaste(
          f.input,
          f.input.rows,
          f.input.rows[0].id,
          3,
          "Local",
          "todo",
        ),
      );
      const target = f.rows.get(f.input.rows[0].id)!;
      if (conflict === "identity")
        f.rows.set(
          f.input.rows[0].id,
          new Y.Map(Object.entries(target.toJSON())),
        );
      else {
        target.set(textField.id, "Remoto");
        if (conflict === "aba") target.set(textField.id, "Local");
      }
      const before = f.collection.toJSON();
      assert.equal(undo(), false);
      assert.deepEqual(f.collection.toJSON(), before);
      undo.dispose();
    } finally {
      f.doc.destroy();
    }
  }
});
test("novas linhas respeitam filtros, estado padrão e desfazer seguro", () => {
  const f = fixture();
  try {
    const plan = planPaste(
      f.input,
      [f.input.rows[0]],
      f.input.rows[0].id,
      0,
      "Primeiro\nNovo",
      "doing",
    );
    assert.equal(plan.created, 1);
    const undo = applyPaste(f.collection, plan);
    const created = f.snapshot().rows.find((item) => item.name === "Novo")!;
    assert.equal(created.status, "doing");
    assert.equal(f.snapshot().rows[1].name, "Beto");
    f.rows.get(created.id)!.set("name", "Editado por outra pessoa");
    assert.equal(undo(), false);
    assert.ok(
      f
        .snapshot()
        .rows.some((item) => item.name === "Editado por outra pessoa"),
    );
  } finally {
    f.doc.destroy();
  }
});
test("cria em coleção vazia e desfaz com remoção das linhas do lote", () => {
  const f = fixture({ title: "", fields: [], rows: [] });
  try {
    const plan = planPaste(
      f.input,
      [],
      "",
      0,
      "Novo\tConcluído\t31/12/2028 a 01/01/2029",
      "todo",
    );
    assert.equal(plan.created, 1);
    const undo = applyPaste(f.collection, plan);
    assert.equal(f.snapshot().rows[0].period, "2028-12-31/2029-01-01");
    assert.equal(undo(), true);
    assert.equal(f.snapshot().rows.length, 0);
  } finally {
    f.doc.destroy();
  }
});

test("revisa, aplica e desfaz uma colagem no limite de itens em transações únicas", (t) => {
  const input = data([textField, numberField, checkboxField, relationField]);
  const f = fixture(input);
  t.after(() => f.doc.destroy());
  const size = collectionLimits.rows;
  const records = Array.from({ length: size }, (_, index) => {
    const destination = (index + 1) % size;
    return `Item ${index}\tConcluído\t2028-02-29\tNota ${index}\t${index}\tSim\tItem ${destination}`;
  });
  const plan = planPaste(input, input.rows, input.rows[0].id, 0, records.join("\n"), "todo");
  assert.equal(plan.created, size - input.rows.length);
  assert.equal(plan.preview.length, size * 7);
  assert.equal(plan.preview.at(-1)?.row, size);
  let transitions = 0;
  f.doc.on("afterTransaction", () => transitions++);
  const undo = applyPaste(f.collection, plan);
  const rows = f.snapshot().rows;
  assert.equal(transitions, 1);
  assert.equal(rows.length, size);
  assert.equal(rows.at(-1)?.cells[relationField.id], rows[0].id);
  assert.equal(undo(), true);
  assert.equal(transitions, 2);
  assert.deepEqual(f.snapshot(), input);
});

test("recusa destino revisado que foi renomeado e saiu da posição 21", (t) => {
  const initial = data();
  initial.rows = Array.from({ length: 200 }, (_, index) =>
    row(`Item ${String(index + 1).padStart(3, "0")}`, index),
  );
  const f = fixture(initial);
  t.after(() => f.doc.destroy());
  const plan = planPaste(initial, initial.rows, initial.rows[19].id, 3, "Linha 20\nLinha 21", "todo");
  assert.deepEqual(plan.preview.map(({ row, destination }) => [row, destination]), [
    [20, "Item 020"],
    [21, "Item 021"],
  ]);

  f.rows.get(initial.rows[20].id)!.set("name", "Item 199a");
  const sorted = f.snapshot().rows.sort((a, b) => a.name.localeCompare(b.name));
  assert.equal(sorted[198].id, initial.rows[20].id);
  assert.throws(() => applyPaste(f.collection, plan, sorted), /destino mudou de nome/);
  assert.throws(() => applyPaste(f.collection, plan), /destino mudou de nome/);
  assert.equal(f.rows.get(initial.rows[19].id)!.has(textField.id), false);
  assert.equal(f.rows.get(initial.rows[20].id)!.has(textField.id), false);
});

test("recusa mudança de posição, filtro ou inclusão que alteraria os destinos", (t) => {
  const f = fixture();
  t.after(() => f.doc.destroy());
  const [first, second] = f.input.rows;
  const plan = planPaste(f.input, f.input.rows, first.id, 3, "Um\nDois", "todo");
  for (const visible of [[second, first], [second], [first], []])
    assert.throws(() => applyPaste(f.collection, plan, visible), /ordem ou o filtro/);

  const mixed = planPaste(f.input, [first], first.id, 0, "Primeiro\nNovo item", "todo");
  assert.equal(mixed.preview[1].destination, "Novo item");
  assert.equal(mixed.preview[1].isNew, true);
  assert.throws(() => applyPaste(f.collection, mixed, [first, second]), /ordem ou o filtro/);
  assert.deepEqual(f.snapshot(), f.input);
  assert.equal(applyPaste(f.collection, mixed, [first])(), true);
});

test("mantém o limite de 128 Ki caracteres da tabela", () => {
  const input = data();
  const characters = 128 * 1024;
  const exact = "A\t" + " ".repeat(characters - 2);
  assert.equal(planPaste(input, [], "", 0, exact, "todo").created, 1);
  assert.throws(() => planPaste(input, [], "", 0, exact + " ", "todo"), /caracteres/);
});

test("colagem e desfazer respeitam o orçamento de texto das outras coleções", (t) => {
  const f = fixture();
  t.after(() => f.doc.destroy());
  const spare = row("", 0);
  const spareId = randomUUID();
  writeCollection(f.doc, spareId, { title: "", fields: [], rows: [spare] });
  let remaining = collectionLimits.textBudget - collectionTextSize(f.input);
  while (remaining > 0) {
    const fields = Array.from({ length: collectionLimits.fields }, (_, rank) => ({
      id: randomUUID(), label: "", rank,
    }));
    const rows = [];
    while (remaining > 0 && rows.length < collectionLimits.rows) {
      const item = row("", rows.length);
      for (const field of fields) {
        const length = Math.min(collectionLimits.value, remaining);
        if (!length) break;
        item.cells[field.id] = "A".repeat(length);
        remaining -= length;
      }
      rows.push(item);
    }
    writeCollection(f.doc, randomUUID(), { title: "", fields, rows });
  }
  const plan = (value: string) => planPaste(f.input, f.input.rows, f.input.rows[0].id, 0, value, "todo");
  assert.throws(() => applyPaste(f.collection, plan("Anas")), /limite de texto/);
  assert.equal(f.snapshot().rows[0].name, "Ana");

  const undo = applyPaste(f.collection, plan("An"));
  const spareRows = childMap(collectionStore(f.doc).get(spareId), "rows")!;
  spareRows.get(spare.id)!.set("name", "B");
  assert.equal(undo(), false);
  assert.equal(f.snapshot().rows[0].name, "An");
});
test("propriedades tipadas e relações por nome/UUID são validadas", () => {
  const f = fixture(data([numberField, relationField, checkboxField]));
  try {
    const plan = planPaste(
      f.input,
      f.input.rows,
      f.input.rows[0].id,
      3,
      "1.234,50\tSim\tBeto",
      "todo",
    );
    const undo = applyPaste(f.collection, plan);
    assert.equal(f.snapshot().rows[0].cells[numberField.id], "1234.50");
    assert.equal(f.snapshot().rows[0].cells[checkboxField.id], "true");
    assert.equal(
      f.snapshot().rows[0].cells[relationField.id],
      f.input.rows[1].id,
    );
    undo.dispose();
    assert.throws(
      () =>
        planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, "=1+2", "todo"),
      /inválido/,
    );
    assert.throws(
      () =>
        planPaste(
          f.input,
          f.input.rows,
          f.input.rows[0].id,
          5,
          "Não existe",
          "todo",
        ),
      /único item/,
    );
  } finally {
    f.doc.destroy();
  }
});
test("colunas calculadas são protegidas e vazios não gravam resultados", () => {
  const duration: Field = {
    id: randomUUID(),
    label: "Duração",
    rank: 0,
    spec: { kind: "duration" },
  };
  const f = fixture(data([duration]));
  try {
    assert.throws(
      () =>
        planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, "5", "todo"),
      /calculada/,
    );
    const plan = planPaste(
      f.input,
      f.input.rows,
      f.input.rows[0].id,
      3,
      '""',
      "todo",
    );
    assert.equal(plan.preview.length, 0);
    const undo = applyPaste(f.collection, plan);
    assert.equal(undo(), true);
  } finally {
    f.doc.destroy();
  }
});

test("rollup impede colagem de valor e ignora vazios sem gravar a saída calculada", (t) => {
  const collectionId = randomUUID();
  const relation: Field = { ...relationField, rank: 2, spec: { kind: "relation", collectionId } };
  const rollup: Field = {
    id: randomUUID(),
    label: "Total relacionado",
    rank: 1,
    spec: { kind: "rollup", collectionId, relationId: relation.id, operation: "count" },
  };
  const f = fixture(data([textField, rollup, relation]));
  t.after(() => f.doc.destroy());
  const plan = (value: string) =>
    planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, value, "todo");
  assert.throws(() => plan("Primeira nota\t\nSegunda nota\t42"), /Total relacionado.*calculada/);
  assert.deepEqual(f.snapshot(), f.input);

  const review = plan("Nota\t");
  assert.deepEqual(review.preview.map(({ label }) => label), [textField.label]);
  const undo = applyPaste(f.collection, review);
  assert.equal(f.snapshot().rows[0].cells[textField.id], "Nota");
  assert.equal(f.rows.get(f.input.rows[0].id)!.has(rollup.id), false);
  assert.equal(undo(), true);
  assert.deepEqual(f.snapshot(), f.input);
});

test("mudanças concorrentes no schema de rollup exigem nova revisão e impedem desfazer", (t) => {
  const collectionId = randomUUID();
  const relation: Field = { ...relationField, spec: { kind: "relation", collectionId } };
  const rollup = {
    kind: "rollup", collectionId, relationId: relation.id, operation: "count",
  } as const;
  const f = fixture(data([textField, { ...numberField, spec: rollup }, relation]));
  t.after(() => f.doc.destroy());
  const field = childMap(f.collection, "fields")!.get(numberField.id)!;
  const review = planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, "Nota", "todo");
  field.set("spec", { ...rollup, operation: "done" });
  assert.throws(() => applyPaste(f.collection, review), /colunas.*mudaram/);
  assert.equal(f.rows.get(f.input.rows[0].id)!.has(textField.id), false);

  const updated = f.snapshot();
  const undo = applyPaste(f.collection, planPaste(updated, updated.rows, updated.rows[0].id, 3, "Nota", "todo"));
  field.set("spec", { ...rollup, operation: "percent" });
  assert.equal(undo(), false);
  assert.equal(f.snapshot().rows[0].cells[textField.id], "Nota");
});
test("parser aceita aspas, tabs internos, CRLF e informa erro sem truncar valores", () => {
  const f = fixture();
  try {
    const plan = planPaste(
      f.input,
      f.input.rows,
      f.input.rows[0].id,
      3,
      '"texto\tcom ""aspas"""\r\n"linha\nquebrada"\r\n',
      "todo",
    );
    const undo = applyPaste(f.collection, plan);
    assert.equal(
      f.snapshot().rows[0].cells[textField.id],
      'texto\tcom "aspas"',
    );
    assert.equal(f.snapshot().rows[1].cells[textField.id], "linha\nquebrada");
    undo.dispose();
    for (const text of [
      '"sem fechar',
      '"fechado"x',
      "a\tb\nc",
      "x".repeat(collectionLimits.value + 1),
    ])
      assert.throws(() =>
        planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, text, "todo"),
      );
  } finally {
    f.doc.destroy();
  }
});
test("datas impossíveis, estado inválido, limites e plano forjado são recusados", () => {
  const f = fixture();
  try {
    for (const date of [
      "29/02/2027",
      "2028-03-02/2028-03-01",
      "31/04/2028",
      "amanhã",
    ])
      assert.throws(
        () =>
          planPaste(f.input, f.input.rows, f.input.rows[0].id, 2, date, "todo"),
        /data válida/,
      );
    assert.throws(
      () =>
        planPaste(
          f.input,
          f.input.rows,
          f.input.rows[0].id,
          1,
          "Desconhecido",
          "todo",
        ),
      /Status inválido/,
    );
    assert.throws(
      () =>
        planPaste(
          f.input,
          f.input.rows,
          f.input.rows[0].id,
          0,
          Array(collectionLimits.rows + 1).fill("A").join("\n"),
          "todo",
        ),
      new RegExp(`${collectionLimits.rows} linhas`),
    );
    assert.throws(
      () =>
        planPaste(f.input, f.input.rows, f.input.rows[0].id, 4, "A", "todo"),
      /célula válida/,
    );
    assert.throws(
      () => applyPaste(f.collection, { preview: [], created: 0 }),
      /Plano/,
    );
    const plan = planPaste(
      f.input,
      f.input.rows,
      f.input.rows[0].id,
      3,
      "A",
      "todo",
    );
    const undo = applyPaste(f.collection, plan);
    undo.dispose();
    assert.equal(undo(), false);
  } finally {
    f.doc.destroy();
  }
});
test("desfazer recusa remoção de linha nova que passou a ser referenciada", () => {
  const f = fixture(data([relationField]));
  try {
    const undo = applyPaste(
      f.collection,
      planPaste(
        f.input,
        [f.input.rows[0]],
        f.input.rows[0].id,
        0,
        "Ana\nNova",
        "todo",
      ),
    );
    const created = f.snapshot().rows.find((row) => row.name === "Nova")!;
    f.rows.get(f.input.rows[1].id)!.set(relationField.id, created.id);
    assert.equal(undo(), false);
    assert.ok(f.rows.has(created.id));
  } finally {
    f.doc.destroy();
  }
});

test("append [] acrescenta sem tocar existentes e respeita limite total", () => {
  const f = fixture();
  try {
    const old = f.snapshot().rows;
    const plan = planPaste(f.input, [], "", 0, "Novo A\nNovo B", "doing");
    assert.equal(plan.created, 2);
    assert.deepEqual(
      plan.preview.map((item) => item.row),
      [1, 2],
    );
    const undo = applyPaste(f.collection, plan, old);
    assert.deepEqual(f.snapshot().rows.slice(0, 2), old);
    assert.equal(f.snapshot().rows.length, 4);
    assert.equal(undo(), true);
    assert.deepEqual(f.snapshot().rows, old);
    undo.dispose();
    undo.dispose();
    assert.throws(
      () =>
        planPaste(
          f.input,
          [],
          "",
          0,
          Array(collectionLimits.rows - 1).fill("Novo").join("\n"),
          "todo",
        ),
      new RegExp(`${collectionLimits.rows} itens`),
    );
  } finally {
    f.doc.destroy();
  }
});
test("prévia de relação mostra nomes e recusa renomeação ou ambiguidade antes de aplicar", () => {
  for (const conflict of ["rename", "ambiguous"]) {
    const initial = data([relationField]);
    initial.rows.push(row("Maria", 2));
    const f = fixture(initial);
    try {
      const plan = planPaste(
        f.input,
        f.input.rows,
        f.input.rows[0].id,
        3,
        "Beto",
        "todo",
      );
      assert.equal(plan.preview[0].after, "Beto");
      assert.doesNotMatch(plan.preview[0].after, /[a-f0-9]{8}-/);
      f.rows
        .get(f.input.rows[conflict === "rename" ? 1 : 2].id)!
        .set("name", conflict === "rename" ? "Roberto" : "Beto");
      const before = f.collection.toJSON();
      assert.throws(
        () => applyPaste(f.collection, plan),
        /nome.*mudou ou ficou ambíguo/,
      );
      assert.deepEqual(f.collection.toJSON(), before);
    } finally {
      f.doc.destroy();
    }
  }
});
test("relações entre linhas novas do mesmo lote e alteração remota real via Yjs", () => {
  const f = fixture(data([textField, numberField, relationField]));
  const peer = new Y.Doc();
  try {
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(f.doc));
    const peerCollection = collectionStore(peer).values().next().value!;
    childMap(peerCollection, "rows")!
      .get(f.input.rows[1].id)!
      .set(numberField.id, "42");
    const plan = planPaste(
      f.input,
      f.input.rows,
      f.input.rows[0].id,
      3,
      "nota",
      "todo",
    );
    Y.applyUpdate(f.doc, Y.encodeStateAsUpdate(peer));
    const undo = applyPaste(f.collection, plan);
    assert.equal(undo(), true);
    assert.equal(f.snapshot().rows[1].cells[numberField.id], "42");
    const next = f.snapshot();
    const appended = planPaste(
      next,
      [],
      "",
      0,
      "Um\tA fazer\t\t\t1\tDois\nDois\tConcluído\t\t\t2\tUm",
      "todo",
    );
    const undoNew = applyPaste(f.collection, appended);
    const rows = f.snapshot().rows;
    assert.equal(
      rows.find((row) => row.name === "Um")!.cells[relationField.id],
      rows.find((row) => row.name === "Dois")!.id,
    );
    assert.equal(undoNew(), true);
  } finally {
    peer.destroy();
    f.doc.destroy();
  }
});

test("resolve relações por nome ou ID apenas na coleção de destino e desfaz o lote", (t) => {
  const collectionId = randomUUID();
  const field: Field = { ...relationField, spec: { kind: "relation", collectionId } };
  const f = fixture(data([field]));
  t.after(() => f.doc.destroy());
  const destination = data([]);
  const remote = destination.rows[1];
  writeCollection(f.doc, collectionId, destination);
  const collections = new Map([[collectionId, destination]]);
  const plan = (value: string) =>
    planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, value, "todo", collections);
  assert.throws(() => plan(f.input.rows[1].id), /não identifica/);
  const reviewed = plan(`Beto\n${remote.id}`);
  assert.deepEqual(reviewed.preview.map(({ after }) => after), ["Beto", "Beto"]);
  const undo = applyPaste(f.collection, reviewed, f.input.rows, collections);
  assert.deepEqual(f.snapshot().rows.map(({ cells }) => cells[field.id]), [remote.id, remote.id]);
  assert.equal(undo(), true);
  assert.deepEqual(f.snapshot(), f.input);

  const appended = planPaste(f.input, [], "", 0, "Novo\tA fazer\t\tBeto", "todo", collections);
  const undoAppend = applyPaste(f.collection, appended, f.input.rows, collections);
  assert.equal(f.snapshot().rows.at(-1)?.cells[field.id], remote.id);
  assert.equal(undoAppend(), true);
});

test("revalida nomes, ambiguidade e existência da coleção externa na confirmação", async (t) => {
  for (const problem of ["renomeada", "ambígua", "ausente", "arquivada"]) {
    await t.test(problem, (caseTest) => {
      const collectionId = randomUUID();
      const field: Field = { ...relationField, spec: { kind: "relation", collectionId } };
      const f = fixture(data([field]));
      caseTest.after(() => f.doc.destroy());
      const destination = data([]);
      writeCollection(f.doc, collectionId, destination);
      const collections = new Map([[collectionId, destination]]);
      const reviewed = planPaste(f.input, f.input.rows, f.input.rows[0].id, 3, "Beto", "todo", collections);
      const store = collectionStore(f.doc);
      const otherRows = childMap(store.get(collectionId), "rows")!;
      if (problem === "renomeada") otherRows.get(destination.rows[1].id)!.set("name", "Roberto");
      if (problem === "ambígua") otherRows.get(destination.rows[0].id)!.set("name", "Beto");
      if (problem === "ausente") store.delete(collectionId);
      if (problem === "arquivada") collections.clear();

      assert.throws(
        () => applyPaste(f.collection, reviewed, f.input.rows, collections),
        /relacionado mudou|coleção de destino da relação mudou/,
      );
      assert.deepEqual(f.snapshot(), f.input);
    });
  }
});

test("desfazer protege nova linha referenciada de outra coleção", (t) => {
  const f = fixture();
  t.after(() => f.doc.destroy());
  const ownId = [...collectionStore(f.doc).keys()][0];
  const undo = applyPaste(f.collection, planPaste(f.input, [], "", 0, "Nova", "todo"));
  const added = f.snapshot().rows.at(-1)!;
  const other = data([{ ...relationField, spec: { kind: "relation", collectionId: ownId } }]);
  other.rows[0].cells[relationField.id] = added.id;
  writeCollection(f.doc, randomUUID(), other);
  assert.equal(undo(), false);
  assert.ok(f.rows.has(added.id));
});

test("desfazer recusa restaurar vínculos cujos destinos deixaram de existir", async (t) => {
  for (const mode of ["item interno excluído", "item externo excluído", "coleção externa retirada"]) {
    await t.test(mode, (caseTest) => {
      const external = mode !== "item interno excluído";
      const externalId = randomUUID();
      const field: Field = {
        ...relationField,
        spec: external ? { kind: "relation", collectionId: externalId } : { kind: "relation" },
      };
      const before = row("B1", 1);
      const after = row("B2", 2);
      const source = row("Origem", 0);
      source.cells[field.id] = before.id;
      const destination: CollectionData = { title: "Destino", fields: [], rows: [before, after] };
      const input: CollectionData = {
        title: "Origem", fields: [field], rows: external ? [source] : [source, before, after],
      };
      const f = fixture(input);
      const peer = new Y.Doc();
      caseTest.after(() => { f.doc.destroy(); peer.destroy(); });
      const ownId = [...collectionStore(f.doc).keys()][0];
      const collections = new Map<string, CollectionData>();
      if (external) {
        writeCollection(f.doc, externalId, destination);
        collections.set(externalId, destination);
      }
      const review = planPaste(input, input.rows, source.id, 3, "B2", "todo", collections);
      const undo = applyPaste(f.collection, review, input.rows, collections);
      Y.applyUpdate(peer, Y.encodeStateAsUpdate(f.doc));
      if (mode === "coleção externa retirada") {
        assert.equal(undo(new Map()), false);
      } else {
        const target = collectionStore(peer).get(external ? externalId : ownId)!;
        childMap(target, "rows")!.delete(before.id);
        Y.applyUpdate(f.doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(f.doc)));
        assert.equal(undo(), false);
      }
      assert.equal(f.snapshot().rows[0].cells[field.id], after.id);
    });
  }
});

test("a lixeira reserva capacidade e invalida uma colagem ainda em revisão", (t) => {
  const dataSet = data();
  dataSet.rows = Array.from({length: collectionLimits.rows}, (_, i) => row("Oficina " + i, i));
  const f = fixture(dataSet);
  t.after(() => f.doc.destroy());
  const first = f.input.rows[0];
  const change = planPaste(f.input, f.input.rows, first.id, 0, "Outra oficina", "todo");
  f.rows.get(first.id)!.set("trashed", true);
  const visible = f.snapshot();
  assert.equal(visible.rows.length, collectionLimits.rows - 1);
  assert.throws(() => applyPaste(f.collection, change), /removido/);
  const append = planPaste(visible, [], "", 0, "Nova oficina", "todo");
  assert.throws(() => applyPaste(f.collection, append), /lixeira/);
  assert.equal(f.rows.size, collectionLimits.rows);
  f.rows.delete(first.id);
  applyPaste(f.collection, append);
  assert.equal(f.snapshot().rows.length, collectionLimits.rows);
});

test("desfazer não altera um registro enviado para a lixeira e restaurado por outra pessoa", (t) => {
  const f = fixture();
  t.after(() => f.doc.destroy());
  const first = f.input.rows[0];
  const change = planPaste(f.input, f.input.rows, first.id, 0, "Novo nome", "todo");
  const undo = applyPaste(f.collection, change);
  const item = f.rows.get(first.id)!;
  item.set("trashed", true);
  item.delete("trashed");
  assert.equal(undo(), false);
  assert.equal(item.get("name"), "Novo nome");
});
