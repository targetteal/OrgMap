import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  boardFrames,
  nameFrame,
  dissolveFrame,
  pruneEmptyFrames,
} from "./BoardFramesData";
function fixture() {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards");
  for (const id of ["a", "b"]) {
    const c = new Y.Map<unknown>();
    cards.set(id, c);
    c.set("x", id === "a" ? 20 : 400);
    c.set("y", 80);
    c.set("body", new Y.Text(id));
  }
  return { doc, cards, frames: doc.getMap<string>("frames") };
}
test("create, rename and dissolve retain cards and undo frame metadata as one operation", () => {
  const { doc, cards, frames } = fixture(),
    origin = {},
    undo = new Y.UndoManager([cards, frames], {
      trackedOrigins: new Set([origin]),
    });
  doc.transact(
    () => assert.equal(nameFrame(doc, ["a", "b"], "  Pesquisa  "), undefined),
    origin,
  );
  undo.stopCapturing();
  const [frame] = boardFrames(doc);
  assert.equal(frame.name, "Pesquisa");
  assert.equal(frame.members.length, 2);
  assert.equal(frame.x, 4);
  assert.equal(frame.width, 652);
  doc.transact(() => nameFrame(doc, ["a"], "Entrevistas", frame.id), origin);
  undo.stopCapturing();
  assert.equal(frames.get(frame.id), "Entrevistas");
  undo.undo();
  assert.equal(frames.get(frame.id), "Pesquisa");
  doc.transact(() => dissolveFrame(doc, frame.id), origin);
  assert.equal(cards.size, 2);
  assert.equal(cards.get("a")!.has("frameId"), false);
  assert.equal(frames.size, 0);
  undo.undo();
  assert.equal(boardFrames(doc).length, 1);
  undo.destroy();
  doc.destroy();
});
test("reassigning group prunes empty frames; orphan cards are ignored", () => {
  const { doc, cards, frames } = fixture();
  doc.transact(() => nameFrame(doc, ["a", "b"], "One"));
  const old = [...frames.keys()][0];
  doc.transact(() => nameFrame(doc, ["a", "b"], "Two"));
  assert.equal(frames.has(old), false);
  assert.equal(frames.size, 1);
  cards.get("a")!.set("frameId", crypto.randomUUID());
  assert.equal(boardFrames(doc)[0].members.length, 1);
  cards.delete("b");
  doc.transact(() => pruneEmptyFrames(doc));
  assert.equal(frames.size, 0);
  assert.equal(cards.size, 1);
  doc.destroy();
});
test("invalid names and capacity create no partial assignments", () => {
  const { doc, cards, frames } = fixture();
  assert.ok(nameFrame(doc, ["a"], " "));
  assert.ok(nameFrame(doc, ["a"], "x".repeat(81)));
  assert.equal(cards.get("a")!.has("frameId"), false);
  for (let i = 0; i < 100; i++) frames.set(crypto.randomUUID(), "frame");
  assert.ok(nameFrame(doc, ["a"], "Another"));
  assert.equal(frames.size, 100);
  assert.ok(nameFrame(doc, ["a"], "Rename", crypto.randomUUID()));
  doc.destroy();
});
