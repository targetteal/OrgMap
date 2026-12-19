import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { ReaderPreview } from "./ReaderPreview";

test("a prévia usa o editor do quadro atual e descarta atualizações após fechar", async () => {
  const reader = new ReaderPreview();
  const other = new ReaderPreview();
  const doc = new Y.Doc();
  const node = new Y.XmlElement("paragraph");
  const text = new Y.XmlText("Rascunho");
  doc.getXmlFragment("default").push([node]);
  node.push([text]);
  const original = Y.encodeStateAsUpdate(doc);
  const values: string[] = [];
  const outside: string[] = [];
  const stop = reader.observe("a", (v) => values.push(v.text ?? v.state));
  const stopOther = other.observe("a", (v) => outside.push(v.text ?? v.state));
  const stopSecond = reader.observe("b", (v) =>
    outside.push(v.text ?? v.state),
  );
  const close = reader.attach("a", doc);
  assert.deepEqual(Y.encodeStateAsUpdate(doc), original);
  text.insert(0, "1 ");
  text.insert(0, "2 ");
  await new Promise((r) => setTimeout(r, 230));
  assert.deepEqual(values, ["loading", "Rascunho", "2 1 Rascunho"]);
  text.insert(0, "3 ");
  close();
  text.insert(0, "4 ");
  await new Promise((r) => setTimeout(r, 230));
  assert.deepEqual(values, ["loading", "Rascunho", "2 1 Rascunho", "loading"]);
  assert.deepEqual(outside, ["loading", "loading"]);
  stop();
  stopOther();
  stopSecond();
  doc.destroy();
});
