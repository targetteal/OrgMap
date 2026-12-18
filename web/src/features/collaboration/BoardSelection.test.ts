import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  duplicateSelection,
  enclosedSelection,
  selectionRect,
  translateSelection,
  arrangeSelection,
} from "./BoardSelection";

test("group hits board edges without changing relative positions", () => {
  const items = [
    { id: "a", x: 10, y: 20 },
    { id: "b", x: 2000, y: 1500 },
  ];
  assert.deepEqual(translateSelection(items, 500, 500), {
    a: { x: 180, y: 150 },
    b: { x: 2170, y: 1630 },
  });
  assert.deepEqual(translateSelection(items, -500, -500), {
    a: { x: 0, y: 0 },
    b: { x: 1990, y: 1480 },
  });
  assert.deepEqual(translateSelection([], 10, 10), {});
});
test("alignment uses selection bounds and distribution preserves extremes", () => {
  const items = [
    { id: "c", x: 600, y: 300 },
    { id: "a", x: 0, y: 30 },
    { id: "b", x: 100, y: 60 },
  ];
  assert.deepEqual(arrangeSelection(items, "horizontal"), {
    a: { x: 0, y: 30 },
    b: { x: 300, y: 60 },
    c: { x: 600, y: 300 },
  });
  assert.deepEqual(arrangeSelection(items, "centerY"), {
    a: { x: 0, y: 165 },
    b: { x: 100, y: 165 },
    c: { x: 600, y: 165 },
  });
  assert.equal(arrangeSelection(items, "right").a.x, 600);
  assert.equal(arrangeSelection(items, "left").c.x, 0);
  assert.equal(arrangeSelection(items, "top").c.y, 30);
  assert.equal(arrangeSelection(items, "bottom").a.y, 300);
  assert.equal(arrangeSelection(items, "centerX").b.x, 300);
  assert.equal(arrangeSelection(items, "vertical").b.y, 165);
});
test("one Yjs transaction undoes a whole group without reverting remote notes", () => {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards"),
    origin = {};
  for (const id of ["a", "b"]) {
    const card = new Y.Map<unknown>();
    cards.set(id, card);
    card.set("x", 0);
    card.set("y", 0);
  }
  const manager = new Y.UndoManager(cards, {
    trackedOrigins: new Set([origin]),
  });
  const apply = (dx: number) => {
    manager.stopCapturing();
    doc.transact(() => {
      const positions = translateSelection(
        [...cards].map(([id, c]) => ({
          id,
          x: c.get("x") as number,
          y: c.get("y") as number,
        })),
        dx,
        10,
      );
      for (const [id, p] of Object.entries(positions)) {
        cards.get(id)!.set("x", p.x);
        cards.get(id)!.set("y", p.y);
      }
    }, origin);
    manager.stopCapturing();
  };
  apply(10);
  apply(20);
  doc.transact(
    () => cards.get("a")!.set("body", new Y.Text("remoto")),
    "remote",
  );
  manager.undo();
  assert.equal(cards.get("a")!.get("x"), 10);
  assert.equal(cards.get("b")!.get("x"), 10);
  assert.equal((cards.get("a")!.get("body") as Y.Text).toString(), "remoto");
  manager.undo();
  assert.equal(cards.get("b")!.get("x"), 0);
  manager.redo();
  assert.equal(cards.get("a")!.get("x"), 10);
  manager.destroy();
  doc.destroy();
});

test("lasso encloses whole notes in either drag direction", () => {
  const rect = selectionRect({ x: 500, y: 400 }, { x: 0, y: 0 });
  assert.deepEqual(rect, selectionRect({ x: 0, y: 0 }, { x: 500, y: 400 }));
  assert.deepEqual(
    enclosedSelection(
      [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 261, y: 0 },
        { id: "c", x: 200, y: 250 },
      ],
      rect,
    ),
    ["a", "c"],
  );
  assert.deepEqual(
    enclosedSelection(
      [{ id: "a", x: 0, y: 0 }],
      selectionRect({ x: 0, y: 0 }, { x: 0, y: 0 }),
    ),
    [],
  );
});
test("duplicate keeps independent text, internal links and one undo operation without votes", () => {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards"),
    edges = doc.getMap<{ from: string; to: string }>("edges"),
    votes = doc.getMap("votes"),
    origin = {};
  for (const [i, id] of ["a", "b", "c"].entries()) {
    const c = new Y.Map<unknown>();
    cards.set(id, c);
    c.set("x", 2000 + i * 30);
    c.set("y", 1630);
    c.set("body", new Y.Text(id));
    c.set("color", "mint");
  }
  cards.get("a")!.set("to", "b");
  cards.get("b")!.set("to", "c");
  edges.set("internal", { from: "a", to: "b" });
  edges.set("external", { from: "b", to: "c" });
  votes.set("vote", { cardId: "a", memberId: "person" });
  const manager = new Y.UndoManager([cards, edges], {
    trackedOrigins: new Set([origin]),
  });
  const result = duplicateSelection(doc, ["a", "b"], origin);
  assert.equal(result.ids.length, 2);
  assert.equal(cards.size, 5);
  assert.equal(edges.size, 3);
  assert.equal(votes.size, 1);
  const [a, b] = result.ids.map((id) => cards.get(id)!);
  assert.equal(a.get("to"), result.ids[1]);
  assert.equal(b.has("to"), false);
  assert.ok((a.get("x") as number) <= 2170);
  assert.equal(a.get("y"), 1598);
  const text = a.get("body") as Y.Text;
  text.insert(1, " copy");
  assert.equal((cards.get("a")!.get("body") as Y.Text).toString(), "a");
  manager.undo();
  assert.equal(cards.size, 3);
  assert.equal(edges.size, 2);
  assert.equal(votes.size, 1);
  manager.redo();
  assert.equal(cards.size, 5);
  manager.destroy();
  doc.destroy();
});
test("duplication rejects capacity and immovable full-board groups without partial copies", () => {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards");
  const add = (id: string, x: number, y: number) => {
    const c = new Y.Map<unknown>();
    cards.set(id, c);
    c.set("x", x);
    c.set("y", y);
    c.set("body", new Y.Text());
  };
  add("a", 0, 0);
  add("b", 2170, 1630);
  assert.ok(duplicateSelection(doc, ["a", "b"], {}).error);
  assert.equal(cards.size, 2);
  for (let i = 2; i < 1000; i++) add(String(i), 0, 0);
  assert.ok(duplicateSelection(doc, ["a"], {}).error);
  assert.equal(cards.size, 1000);
  doc.destroy();
});

import { selectionToolbarTop } from "./BoardSelection";
test("the toolbar moves above a low note on a short phone and leaves the frame label visible", () => {
  const bounds = {
    minY: 230,
    maxY: 380,
    zoom: 1,
    framed: true,
    height: 514,
    menuHeight: 96,
    ceiling: 58,
    compact: true,
  };
  const top = selectionToolbarTop(bounds);
  assert.equal(top, 58);
  assert.ok(top + bounds.menuHeight < bounds.minY - 50);
  assert.equal(selectionToolbarTop({ ...bounds, minY: 90, maxY: 240 }), 318);
  assert.equal(
    selectionToolbarTop({
      ...bounds,
      compact: false,
      zoom: 2,
      minY: 400,
      maxY: 700,
      height: 900,
    }),
    190,
  );
});
