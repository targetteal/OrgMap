import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  validFormLayout,
  validItemLayout,
  type FormLayout,
} from "../../../../packages/contracts/collection-layout";
import { readItemPropertyLayout } from "../../../../packages/contracts/page-studio";
import {
  collectionStore,
  writeCollection,
  readCollection,
  type Field,
} from "../../../../packages/content/collection-data";
import { editProperty } from "../../../../packages/content/property-edit";
import {
  itemDisplayGroups,
  itemLayoutFor,
  formLayoutFor,
  visibleQuestions,
} from "./CollectionLayout";

const channel = crypto.randomUUID(),
  subject = crypto.randomUUID(),
  deleted = crypto.randomUUID();
const fields: Field[] = [
  {
    id: channel,
    label: "Canal",
    rank: 0,
    spec: { kind: "multiSelect", options: ["Blog", "Podcast", "Rádio"] },
  },
  { id: subject, label: "Assunto", rank: 1 },
];
const itemLayout = {
  order: ["status", channel, "period", subject],
  hidden: ["status"],
  pinned: [channel],
  hideEmpty: [subject],
  sections: [
    { name: "Planejamento", fields: ["period", subject], collapsed: true },
  ],
  panel: true,
  revision: crypto.randomUUID(),
};
const formLayout: FormLayout = {
  title: "Pauta",
  questions: [
    { id: "name", required: true },
    { id: channel, when: { field: "name", test: "filled" } },
    {
      id: subject,
      required: true,
      section: "Detalhes",
      when: { field: channel, test: "is", value: "2" },
    },
  ],
};
test("preserva páginas antigas, distingue ajustes individuais e publicação para toda a base", () => {
  const legacy = { order: [channel, "status", deleted], hidden: [channel] };
  assert.deepEqual(readItemPropertyLayout(JSON.stringify(legacy)), legacy);
  const keys = ["status", "period", channel, subject];
  assert.deepEqual(itemLayoutFor(keys, legacy).order, [
    channel,
    "status",
    "period",
    subject,
  ]);
  assert.deepEqual(
    itemLayoutFor(keys, legacy, itemLayout).order,
    itemLayout.order,
  );
  assert.deepEqual(
    itemLayoutFor(
      keys,
      { ...legacy, revision: itemLayout.revision },
      itemLayout,
    ).hidden,
    [channel],
  );
  assert.ok(validItemLayout(itemLayout));
  assert.ok(
    !validItemLayout({
      ...itemLayout,
      sections: itemLayout.sections.concat(itemLayout.sections),
    }),
  );
  assert.ok(!validItemLayout({ ...itemLayout, hidden: [deleted] }));
  const groups = itemDisplayGroups(itemLayout, (id) => id === subject, false);
  assert.deepEqual(groups.pinned, [channel]);
  assert.deepEqual(groups.omitted, [subject]);
  assert.deepEqual(groups.sections[0].fields, ["period"]);
  assert.deepEqual(
    itemDisplayGroups(itemLayout, () => true, true).sections[0].fields,
    ["period", subject],
  );
});
test("regras respeitam dependências, respostas múltiplas, remoção de uma fonte e dados antigos", () => {
  assert.ok(validFormLayout(formLayout));
  assert.ok(
    !validFormLayout({ questions: [...formLayout.questions].reverse() }),
  );
  assert.ok(!validFormLayout({ questions: [{ id: "name", hidden: true }] }));
  assert.ok(!validFormLayout({ questions: [{ id: "name" }, { id: "name" }] }));
  const shown = (name: string, value: string) =>
    visibleQuestions(formLayout.questions, { name, [channel]: value }, fields);
  assert.equal(shown("", "2").shown.has(subject), false);
  assert.equal(shown("Editorial", "0,2").groups[1].title, "Detalhes");
  assert.equal(shown("Editorial", "0,1").shown.has(subject), false);
  const after = formLayoutFor([fields[1]], formLayout);
  assert.ok(after.questions.find((q) => q.id === subject)?.hidden);
  assert.ok(validFormLayout(after));
});
test("layouts sobrevivem à sincronização Yjs, recusam gravação obsoleta e não alteram registros", () => {
  const doc = new Y.Doc(),
    peer = new Y.Doc(),
    id = crypto.randomUUID();
  try {
    writeCollection(doc, id, { title: "Redação", fields, rows: [] });
    const store = collectionStore(doc).get(id)!;
    assert.equal(editProperty(store, { itemLayout }), undefined);
    assert.equal(editProperty(store, { formLayout }), undefined);
    assert.match(editProperty(store, { formLayout: null })!, /mudou/);
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    const read = readCollection(collectionStore(peer).get(id));
    assert.deepEqual(read?.formLayout, formLayout);
    assert.deepEqual(read?.itemLayout, itemLayout);
    assert.deepEqual(read?.rows, []);
    assert.equal(
      editProperty(store, { formLayout: null, expectedLayout: formLayout }),
      undefined,
    );
    assert.equal(readCollection(store)?.formLayout, undefined);
  } finally {
    doc.destroy();
    peer.destroy();
  }
});
