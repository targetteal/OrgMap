import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { applyLayout, captureLayout, planLayout } from "./BoardFreeroFrames";
import { planDiagram } from "./BoardFreeroChanges";
import { W, H, readCards } from "./boardModel";
const note = {
  id: "draft",
  x: 230,
  y: 120,
  w: W,
  h: H,
  rotation: 0,
  note: { body: "<p> & proposta\n", color: "rose" },
};
function setup() {
  const doc = new Y.Doc();
  const cards = doc.getMap<Y.Map<unknown>>("cards");
  const text = new Y.Text("Inicial");
  const card = new Y.Map<unknown>(
    Object.entries({ body: text, color: "sky", x: 230, y: 120 }),
  );
  cards.set("draft", card);
  const base = captureLayout(doc, readCards(cards));
  return { doc, cards, card, text, base };
}
test("criar nota em moldura com seta aloca IDs e ignora campos não previstos", () => {
  const doc = new Y.Doc();
  const cards = doc.getMap<Y.Map<unknown>>("cards");
  const plan = planLayout(
    doc,
    captureLayout(doc, []),
    [
      { ...note, frameId: "temp", pageId: "privada", to: "foo" },
      { ...note, id: "outro", x: 530 },
    ],
    [{ id: "temp", title: "Pauta" }],
  );
  assert(typeof plan !== "string");
  const diagram = planDiagram(
    new Map(),
    new Map(),
    new Map(),
    [],
    [{ from: "draft", to: "outro" }],
    undefined,
    plan.cardIds,
  );
  assert(typeof diagram !== "string");
  doc.transact(() => applyLayout(doc, plan));
  const [edge] = diagram.edges.values();
  assert.notEqual(edge.from, "draft");
  assert.equal(cards.size, 2);
  const saved = cards.get(edge.from)!;
  assert(!saved.has("pageId") && !saved.has("to"));
  assert.equal(
    doc.getMap("frames").get(saved.get("frameId") as string),
    "Pauta",
  );
  assert(saved.get("body") instanceof Y.Text);
  assert.equal(saved.get("body")?.toString(), note.note.body);
  assert.equal(cards.get(edge.to)?.get("x"), 530);
});
test("editar mantém identidade do Y.Text e preserva cor remota", () => {
  const { doc, card, text, base } = setup();
  card.set("color", "mint");
  const plan = planLayout(
    doc,
    base,
    [{ ...note, note: { body: "Nova", color: "sky" } }],
    [],
  );
  assert(typeof plan !== "string");
  applyLayout(doc, plan);
  assert.equal(card.get("body"), text);
  assert.equal(text.toString(), "Nova");
  assert.equal(card.get("color"), "mint");
});
test("recolorir preserva edição remota de texto e recusa conflito simultâneo do mesmo campo", () => {
  const { doc, card, text, base } = setup();
  text.insert(7, "!");
  const recolor = { ...note, note: { body: "Inicial", color: "rose" } };
  const plan = planLayout(doc, base, [recolor], []);
  assert(typeof plan !== "string");
  applyLayout(doc, plan);
  assert.equal(text.toString(), "Inicial!");
  assert.match(
    String(planLayout(doc, base, [note], [])),
    /texto da nota mudou/,
  );
  card.set("color", "mint");
  assert.match(
    String(planLayout(doc, base, [recolor], [])),
    /cor da nota mudou/,
  );
});
test("recusa excedente, omissão e conversão de ocorrência de página em nota", () => {
  const { doc, card, cards, base } = setup();
  for (const patch of [
    { body: "x".repeat(1201) },
    { color: "red" },
    { body: 1 },
  ])
    assert.equal(
      typeof planLayout(
        doc,
        base,
        [{ ...note, note: { ...note.note, ...patch } }],
        [],
      ),
      "string",
    );
  assert.equal(
    typeof planLayout(doc, base, [{ ...note, id: "novo" }], []),
    "string",
  );
  card.delete("body");
  card.set("pageId", "page");
  assert.equal(
    typeof planLayout(doc, captureLayout(doc, readCards(cards)), [note], []),
    "string",
  );
  assert.equal(typeof planLayout(doc, base, [note], []), "string");
  assert(!card.has("body"));
});
