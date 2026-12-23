import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { mergeSnapshot } from "../../server/modules/collaboration/documents.js";

test("cores dos blocos aceitam apenas valores da paleta", () => {
  function save(ink: string, paper: string) {
    const doc = new Y.Doc();
    try {
      const paragraph = new Y.XmlElement("paragraph");
      doc.getXmlFragment("default").insert(0, [paragraph]);
      paragraph.setAttribute("ink", ink);
      paragraph.setAttribute("paper", paper);
      paragraph.insert(0, [new Y.XmlText("Teste")]);
      return mergeSnapshot(
        "page",
        null,
        Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"),
        crypto.randomUUID(),
      );
    } finally {
      doc.destroy();
    }
  }
  assert.doesNotThrow(() => save("blue", "orange"));
  assert.throws(() => save("blue", "arbitrary"));
  assert.throws(() => save("__proto__", "red"));
});
