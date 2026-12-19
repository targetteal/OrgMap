import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  collectionNode,
  writeCollection,
  type CollectionData,
} from "../../packages/content/collection-data";
import { matchingRow, searchPage } from "../../packages/content/page-search";

function element(name: string, ...children: (Y.XmlElement | Y.XmlText)[]) {
  const node = new Y.XmlElement(name);
  if (children.length) node.insert(0, children);
  return node;
}

function paragraph(text: string) {
  return element("paragraph", new Y.XmlText(text));
}

test("busca além da prévia de 700 caracteres e prefere o trecho com todos os termos", (t) => {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const rich = new Y.XmlText();
  rich.applyDelta([
    { insert: "CAFÉ", attributes: { bold: {} } },
    { insert: " para a ação.", attributes: { italic: {} } },
  ]);
  const list = element(
    "taskList",
    element("taskItem", element("paragraph", rich)),
  );
  const normalList = element(
    "bulletList",
    element("listItem", paragraph("Missão de revisão")),
  );
  doc
    .getXmlFragment("default")
    .push([
      paragraph("Café avulso. " + "Introdução do projeto. ".repeat(60)),
      list,
      normalList,
      paragraph("Conclusão. ".repeat(30)),
    ]);
  const snapshot = Y.encodeStateAsUpdate(doc);
  const result = searchPage(snapshot, " acao CAFE  ");
  assert.ok(result);
  assert.ok(result.length <= 200);
  assert.match(result, /CAFÉ para a ação/);
  assert.doesNotMatch(result, /Café avulso|<bold>/);
  assert.match(
    searchPage(snapshot, "missao revisao") ?? "",
    /Missão de revisão/,
  );
  assert.ok(searchPage(snapshot, "avulso conclusao"));
  assert.equal(searchPage(snapshot, "missao ausente"), undefined);
});

test("busca todas as coleções inseridas e omite órfãos, atributos e UUIDs", (t) => {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  const id = crypto.randomUUID();
  const unrelated = crypto.randomUUID();
  const textId = crypto.randomUUID();
  const relationId = crypto.randomUUID();
  const text = { id: textId, label: "Diagnóstico", rank: 0 };
  const relation = {
    id: relationId,
    label: "Relacionados",
    rank: 1,
    spec: { kind: "relation" as const },
  };
  const data: CollectionData = {
    title: "Conselho Fiscal",
    fields: [text, relation],
    rows: [
      {
        id: crypto.randomUUID(),
        name: "Reunião",
        rank: 0,
        status: "todo",
        cells: { [textId]: "Pauta de expansão", [relationId]: unrelated },
      },
    ],
  };
  writeCollection(doc, id, data);
  const earlier = crypto.randomUUID();
  writeCollection(doc, earlier, { title: "Inventário", fields: [], rows: [] });
  writeCollection(doc, unrelated, {
    title: "Rascunho sigiloso",
    fields: [],
    rows: [],
  });
  const blocks = [earlier, id].map((key) => {
    const block = element(collectionNode);
    block.setAttribute("id", key);
    return block;
  });
  const reference = element("roomReference");
  reference.setAttribute("roomId", unrelated);
  doc
    .getXmlFragment("default")
    .push([paragraph(`Nota ${unrelated}`), ...blocks, reference]);
  const snapshot = Y.encodeStateAsUpdate(doc);
  assert.match(
    searchPage(snapshot, "conselho expansao") ?? "",
    /Conselho Fiscal.*Pauta de expansão/,
  );
  assert.match(
    searchPage(snapshot, "inventario diagnostico") ?? "",
    /Inventário.*Diagnóstico/,
  );
  assert.equal(searchPage(snapshot, "sigiloso"), undefined);
  assert.equal(searchPage(snapshot, unrelated), undefined);
  assert.doesNotMatch(
    searchPage(snapshot, "nota") ?? "",
    new RegExp(unrelated),
  );
  assert.equal(matchingRow(data, "reuniao expansao"), data.rows[0].id);
  assert.equal(matchingRow(data, "diagnostico reuniao"), undefined);
  assert.equal(matchingRow(data, "conselho expansão", true), data.rows[0].id);
  assert.equal(matchingRow(data, "conselho", true), undefined);
  assert.equal(matchingRow(data, unrelated), undefined);
});

test("recusa snapshot inválido e limita buscas vazias ou excessivas", (t) => {
  const doc = new Y.Doc();
  t.after(() => doc.destroy());
  doc.getXmlFragment("default").push([paragraph("Revisão")]);
  assert.equal(searchPage(null, "revisão"), undefined);
  assert.equal(searchPage(new Uint8Array([255]), "revisão"), undefined);
  assert.equal(searchPage(new Uint8Array(2_000_001), "revisão"), undefined);
  const snapshot = Y.encodeStateAsUpdate(doc);
  assert.equal(searchPage(snapshot, "   "), undefined);
  assert.equal(searchPage(snapshot, "revisao ".repeat(60)), undefined);
});
