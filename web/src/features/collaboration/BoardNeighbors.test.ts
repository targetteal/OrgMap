import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { neighbors } from "./BoardNeighbors";
function setup() {
  const doc = new Y.Doc();
  const cards = doc.getMap<Y.Map<unknown>>("cards");
  const add = (id: string, fields: Record<string, unknown>) =>
    cards.set(id, new Y.Map(Object.entries(fields)));
  const edges = doc.getMap("edges");
  add("a", { pageId: "guide" });
  add("copy", { pageId: "guide" });
  add("b", { pageId: "tasks" });
  add("n", { body: new Y.Text("Entrevistar"), to: "a" });
  add("hidden", { pageId: "personal" });
  add("other", { body: "Devolutiva" });
  const pages = ["guide", "tasks"].map((id) => ({
    kind: "page",
    title: id,
    id,
  }));
  const link = (from: string, to: string) =>
    edges.set(from + "/" + to, { from, to });
  link("a", "b");
  link("a", "hidden");
  link("a", "missing");
  link("copy", "other");
  const read = (cardId?: string) =>
    neighbors(doc, { pageId: "guide", cardId }, pages);
  return { read, cards, link, doc };
}
test("board connections respect the selected copy and the current readable pages", () => {
  const { read, doc } = setup();
  try {
    assert.deepEqual(
      read("a").map((x) => x.title),
      ["tasks", "Entrevistar"],
    );
    assert.deepEqual(
      read("copy").map((x) => x.title),
      ["Devolutiva"],
    );
    assert.deepEqual(read("missing"), []);
    assert.equal(read().length, 3);
    assert.deepEqual(neighbors(doc, { pageId: "tasks", cardId: "a" }, []), []);
  } finally {
    doc.destroy();
  }
});
test("two-way and legacy board links merge, then follow edits and deletion", () => {
  const { read, link, cards, doc } = setup();
  try {
    link("a", "n");
    link("n", "a");
    const note = read("a").filter((n) => n.cardId === "n");
    assert.equal(note.length, 1);
    assert.ok(note[0].incoming && note[0].outgoing);
    (cards.get("n")!.get("body") as Y.Text).insert(0, "Hoje · ");
    assert.equal(
      read("a").find((n) => n.cardId === "n")?.title,
      "Hoje · Entrevistar",
    );
    cards.delete("n");
    assert.equal(read("a").length, 1);
    cards.delete("a");
    assert.deepEqual(read("a"), []);
  } finally {
    doc.destroy();
  }
});
