import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { styleRoot } from "../../../../packages/contracts/page-studio";
import { inspectEdition, publicEdition } from "./PagePublicEdition";
import { pageAncestors } from "./PageTrail";
import type { Room } from "./model";

const page = { id: "a", title: "Guia", kind: "page", parentId: "b" } as Room;
test("publicação omite HTML, referências, anexos, mapas e conteúdo aninhado", () => {
  const doc = new Y.Doc();
  const root = doc.getXmlFragment("default");
  function add(tag: string, text: string) {
    const node = new Y.XmlElement(tag);
    root.push([node]);
    node.push([new Y.XmlText(text)]);
    return node;
  }
  add("heading", "Roteiro");
  const p = add("paragraph", "Pergunta");
  p.push([new Y.XmlElement("mention")]);
  add("htmlEmbed", "interno");
  add("knowledgeCollection", "interno");
  add("blockquote", "interno");
  doc.getMap("pageReviews").set("x", "interno");
  assert.deepEqual(publicEdition(doc, page, "slug"), {
    slug: "slug",
    title: "Guia",
    sections: [{ heading: "Roteiro", text: "Pergunta", link: null }],
  });
  assert.equal(
    publicEdition(doc, { ...page, personal: true }, "slug"),
    undefined,
  );
  doc.getMap(styleRoot).set("format", "html");
  assert.equal(publicEdition(doc, page, "slug"), undefined);
});
test("caminho termina no primeiro ancestral ausente, de outro domínio ou repetido", () => {
  const b = { ...page, id: "b", parentId: "c" },
    c = { ...page, id: "c", parentId: "a" };
  assert.deepEqual(pageAncestors(page, [page, b, c]), [c, b]);
  assert.deepEqual(pageAncestors(page, [page, c]), []);
  assert.deepEqual(pageAncestors(page, [page, b, { ...c, kind: "channel" }]), [
    b,
  ]);
});

test("a prévia identifica limites sem expor trechos omitidos nem publicar uma cópia parcial", () => {
  const doc = new Y.Doc();
  const xml = doc.getXmlFragment("default");
  const inspect = () => inspectEdition(doc, page, "teste");
  const hidden = new Y.XmlElement("htmlEmbed");
  xml.push([hidden]);
  hidden.push([new Y.XmlText("sigiloso")]);
  assert.equal(inspect().omitted, 1);
  assert.match(inspect().issue!, /parágrafo/);
  assert.doesNotMatch(JSON.stringify(inspect()), /sigiloso/);
  for (let i = 0; i < 31; i++) {
    const h = new Y.XmlElement("heading"),
      p = new Y.XmlElement("paragraph");
    xml.push([h, p]);
    h.push([new Y.XmlText("Capítulo " + i)]);
    p.push([new Y.XmlText("Visível")]);
    if (i === 29) assert.equal(inspect().edition?.sections.length, 30);
  }
  assert.equal(inspect().edition, undefined);
  assert.match(inspect().issue!, /31 seções/);
});
test("os limites de cada seção são independentes", () => {
  const doc = new Y.Doc();
  const xml = doc.getXmlFragment("default");
  const h = new Y.XmlElement("heading"),
    p = new Y.XmlElement("paragraph");
  xml.push([h, p]);
  const title = new Y.XmlText("t".repeat(200)),
    text = new Y.XmlText("a".repeat(20000));
  h.push([title]);
  p.push([text]);
  const inspect = () => inspectEdition(doc, page, "teste");
  assert.equal(inspect().edition?.sections.length, 1);
  text.insert(0, "x");
  assert.match(inspect().issue!, /20 mil/);
  text.delete(0, 1);
  title.insert(0, "x");
  assert.match(inspect().issue!, /200 caracteres/);
});
