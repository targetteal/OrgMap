import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { captureLayout, planLayout, applyLayout } from "./BoardFreeroFrames";
import { readCards, W, H } from "./boardModel";
function fixture(existing = false) {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards"),
    names = doc.getMap<string>("frames");
  if (existing) names.set("f", "Antes");
  for (const [id, x] of [
    ["a", 0],
    ["b", 300],
  ] as const)
    cards.set(
      id,
      new Y.Map<unknown>(
        Object.entries({
          x,
          y: 10,
          color: "sky",
          ...(existing ? { frameId: "f" } : {}),
          ...(id === "a" ? { pageId: "page" } : { body: new Y.Text("Antes") }),
        }),
      ),
    );
  const base = captureLayout(doc, readCards(cards));
  const items = [...base.cards].map(([id, c]) => ({
    id,
    x: c.x + 20,
    y: 30,
    w: W,
    h: H,
    rotation: 0,
    frameId: "f",
  }));
  const frames = [{ id: "f", title: "Depois" }];
  return { doc, cards, names, base, items, frames };
}
test("moldura nova preserva página e edição remota da nota, com undo em lote", () => {
  const { doc, cards, names, base, items, frames } = fixture();
  const body = cards.get("b")!.get("body") as Y.Text;
  body.insert(5, "!");
  const undo = new Y.UndoManager([cards, names]);
  const change = planLayout(doc, base, items, frames);
  assert(typeof change !== "string");
  doc.transact(() => applyLayout(doc, change));
  const [id] = names.keys();
  assert.notEqual(id, "f");
  assert.equal(names.get(id), "Depois");
  assert.equal(cards.get("a")!.get("frameId"), id);
  assert.equal(cards.get("b")!.get("frameId"), id);
  assert.equal(cards.get("a")!.get("pageId"), "page");
  undo.undo();
  assert.equal(names.size, 0);
  assert.equal(cards.get("a")!.get("x"), 0);
  assert.equal(body.toString(), "Antes!");
});
test("renomear preserva ID e recusa escrita obsoleta", () => {
  const { doc, names, base, items, frames } = fixture(true);
  const change = planLayout(doc, base, items, frames);
  assert(typeof change !== "string");
  assert.deepEqual([...change.names], [["f", "Depois"]]);
  names.set("f", "Nova");
  assert.match(String(planLayout(doc, base, items, frames)), /mudaram/);
});
test("recusa lote se outra pessoa mudou posição, ocorrência ou membros", () => {
  for (const field of ["x", "pageId", "frameId", "add", "remove"]) {
    const { doc, cards, base, items, frames } = fixture(true);
    if (field === "add") cards.set("c", new Y.Map([["frameId", "f"]]));
    else if (field === "remove") cards.delete("b");
    else cards.get("a")!.set(field, field === "x" ? 42 : "other");
    assert.match(String(planLayout(doc, base, items, frames)), /mudaram/);
    assert.equal(cards.get("a")!.get("y"), 10);
  }
});
test("recusa dimensões, nomes, coordenadas e associações inválidas", () => {
  const { doc, base, items, frames } = fixture();
  for (const patch of [
    { w: 20 },
    { rotation: 45 },
    { x: Infinity },
    { y: 1631 },
    { frameId: "other" },
    { id: "b" },
  ])
    assert.equal(
      typeof planLayout(
        doc,
        base,
        [{ ...items[0], ...patch }, items[1]],
        frames,
      ),
      "string",
    );
  for (const title of [" ", "x".repeat(81)])
    assert.equal(
      typeof planLayout(doc, base, items, [{ id: "f", title }]),
      "string",
    );
  assert.equal(
    typeof planLayout(doc, base, items, frames.concat(frames)),
    "string",
  );
});
test("editar outro cartão mantém uma referência de moldura órfã intacta", () => {
  const { doc, cards } = fixture(true);
  doc.getMap("frames").delete("f");
  const base = captureLayout(doc, readCards(cards));
  const items = [...base.cards].map(([id, c]) => ({
    id,
    x: c.x + (id === "b" ? 20 : 0),
    y: c.y,
    w: W,
    h: H,
    rotation: 0,
  }));
  const change = planLayout(doc, base, items, []);
  assert(typeof change !== "string");
  assert.deepEqual([...change.moves.keys()], ["b"]);
  applyLayout(doc, change);
  assert.equal(cards.get("a")!.get("frameId"), "f");
  assert.equal(cards.get("b")!.get("frameId"), "f");
});

test("só desfaz moldura por comando explícito e conserva os cartões e seus vínculos", () => {
  const { doc, base, items, cards, names } = fixture(true);
  const free = items.map((item) => ({ ...item, frameId: null }));
  assert.equal(typeof planLayout(doc, base, free, []), "string");
  for (const removal of [["f", "f"], ["ausente"], null])
    assert.equal(typeof planLayout(doc, base, free, [], removal), "string");
  const plan = planLayout(doc, base, free, [], ["f"]);
  assert(typeof plan !== "string");
  const undo = new Y.UndoManager([names, cards]);
  doc.transact(() => applyLayout(doc, plan));
  assert.equal(names.size, 0);
  assert.equal(cards.size, 2);
  assert.equal(cards.get("a")!.get("pageId"), "page");
  assert.equal(cards.get("b")!.get("body")!.toString(), "Antes");
  assert(!cards.get("a")!.has("frameId"));
  undo.undo();
  assert.equal(names.get("f"), "Antes");
  assert.equal(cards.get("a")!.get("frameId"), "f");
});
test("recusa dissolução durante apresentação, com nova associação ou renomeação concorrente", () => {
  const { doc, base, items, cards, names } = fixture(true);
  const free = items.map((item) => ({ ...item, frameId: null }));
  const request = () => planLayout(doc, base, free, [], ["f"]);
  const workshop = doc.getMap("workshop");
  workshop.set("presenting", true);
  workshop.set("activeFrame", "f");
  assert.match(String(request()), /apresentação/);
  workshop.set("presenting", false);
  assert.equal(typeof request(), "object");
  names.set("f", "Versão remota");
  assert.match(String(request()), /mudaram/);
  names.set("f", "Antes");
  cards.set("c", new Y.Map([["frameId", "f"]]));
  assert.match(String(request()), /mudaram/);
  assert.equal(cards.get("c")!.get("frameId"), "f");
});
test("recriar uma moldura no mesmo lote troca o ID sem apagar o novo vínculo", () => {
  const { doc, base, items, cards, names } = fixture(true);
  const plan = planLayout(
    doc,
    base,
    items.map((item) => ({ ...item, frameId: "novo" })),
    [{ id: "novo", title: "Revisão" }],
    ["f"],
  );
  assert(typeof plan !== "string");
  doc.transact(() => applyLayout(doc, plan));
  const [id] = names.keys();
  assert.equal(names.size, 1);
  assert.notEqual(id, "f");
  assert.equal(names.get(id), "Revisão");
  assert.equal(cards.get("a")!.get("frameId"), id);
  assert.equal(cards.get("b")!.get("frameId"), id);
});
