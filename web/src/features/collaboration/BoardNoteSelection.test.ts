import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { anchorSelection } from "./BoardNoteSelection";

function replicas() {
  const reader = new Y.Doc(),
    writer = new Y.Doc();
  const text = new Y.Text("Uma ideia por vez.");
  reader.getMap("note").set("body", text);
  Y.applyUpdate(writer, Y.encodeStateAsUpdate(reader));
  const other = writer.getMap("note").get("body") as Y.Text;
  return {
    text,
    other,
    writer,
    sync: () => Y.applyUpdate(reader, Y.encodeStateAsUpdate(writer)),
  };
}
test("a seleção segue o texto após duas atualizações remotas antes da pintura", () => {
  const { text, other, sync } = replicas();
  const restore = anchorSelection(text, 4, 9, "backward");
  other.insert(9, " nova");
  sync();
  other.insert(0, "❯ ");
  other.insert(6, "boa ");
  sync();
  const selection = restore()!;
  assert.deepEqual(selection, { start: 10, end: 15, direction: "backward" });
  assert.equal(text.toString().slice(selection.start, selection.end), "ideia");
});
test("a inserção concorrente não expande o cursor e a remoção não recria a nota", () => {
  const { text, other, writer, sync } = replicas();
  const restore = anchorSelection(text, 4, 4, "none");
  other.insert(4, "💡 ");
  sync();
  assert.deepEqual(restore(), { start: 7, end: 7, direction: "none" });
  writer.getMap("note").delete("body");
  sync();
  assert.equal(restore(), undefined);
});
