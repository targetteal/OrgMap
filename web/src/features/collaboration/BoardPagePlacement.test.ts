import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  insertPageCard,
  observeReplacements,
  placementId,
} from "./BoardPagePlacement";
import { duplicateSelection } from "./BoardSelection";

const page = "4db29210-4faf-40aa-b2bb-60029e9e6705";
const board = "be2f7353-b136-4a1e-af84-a0f66bc8a619";

function session() {
  const doc = new Y.Doc();
  const cards = doc.getMap<Y.Map<unknown>>("cards");
  const origin = {};
  const manager = new Y.UndoManager(cards, {
    trackedOrigins: new Set([origin]),
  });
  const stop = observeReplacements(cards, manager, () => {});
  const add = (x: number) => {
    const id = placementId(cards, board, page);
    const card = new Y.Map<unknown>();
    card.set("pageId", page);
    card.set("x", x);
    card.set("y", 200);
    insertPageCard(cards, id, card, manager, origin);
    return id;
  };
  return {
    doc,
    cards,
    origin,
    manager,
    add,
    close: () => {
      stop();
      manager.destroy();
      doc.destroy();
    },
  };
}
test("concurrent placements converge, preserving links, independent copies and local history", () => {
  const a = session(),
    b = session();
  for (const s of [a, b])
    s.doc.transact(
      () => s.cards.set("other-" + s.doc.clientID, new Y.Map()),
      s.origin,
    );
  const id = a.add(100);
  assert.equal(b.add(500), id);
  a.doc
    .getMap("edges")
    .set("edge", { from: "other-" + a.doc.clientID, to: id });
  const ua = Y.encodeStateAsUpdate(a.doc),
    ub = Y.encodeStateAsUpdate(b.doc);
  Y.applyUpdate(a.doc, ub);
  Y.applyUpdate(b.doc, ua);
  assert.deepEqual(a.cards.toJSON(), b.cards.toJSON());
  assert.equal(a.cards.size, 3);
  const [winner, loser] = a.cards.get(id)?.get("x") === 100 ? [a, b] : [b, a];
  assert.equal(loser.manager.undoStack.length, 1);
  assert.equal(winner.manager.undoStack.length, 2);
  loser.manager.undo();
  assert.equal(loser.cards.has(id), true);
  assert.equal(loser.cards.has("other-" + loser.doc.clientID), false);
  winner.manager.undo();
  assert.equal(winner.cards.has(id), false);
  winner.manager.redo();
  assert.equal(winner.cards.get(id)?.get("pageId"), page);
  assert.equal(winner.doc.getMap<{ to: string }>("edges").get("edge")?.to, id);
  const copy = duplicateSelection(winner.doc, [id], winner.origin);
  assert.equal(copy.ids.length, 1);
  assert.notEqual(copy.ids[0], id);
  assert.equal(winner.cards.get(copy.ids[0])?.get("pageId"), page);
  a.close();
  b.close();
});

test("deleted card identities stay retired across snapshots, including after undo", () => {
  const a = session(),
    b = session();
  const first = a.add(100);
  assert.match(
    first,
    /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  );
  a.manager.undo();
  const second = a.add(200);
  assert.notEqual(first, second);
  a.cards.delete(second);
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
  const expected = placementId(a.cards, board, page);
  assert.equal(
    placementId(b.cards, board.toUpperCase(), page.toUpperCase()),
    expected,
  );
  assert.notEqual(expected, first);
  assert.notEqual(expected, second);
  assert.notEqual(placementId(b.cards, page, board), expected);
  assert.equal(b.add(300), expected);
  a.close();
  b.close();
});
