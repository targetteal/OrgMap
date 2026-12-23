import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { mergeSnapshot } from "../../server/modules/collaboration/documents.js";
import { readImageCrop } from "../../packages/contracts/page-image.js";

const src =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
function save(attrs: Record<string, unknown>) {
  const doc = new Y.Doc();
  try {
    const image = new Y.XmlElement("pageImage");
    doc.getXmlFragment("default").insert(0, [image]);
    for (const [key, value] of Object.entries({ src, alt: "Foto", ...attrs }))
      image.setAttribute(key, value as string);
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
test("imagem preserva documentos antigos, proporções, metadados e recorte sem perder o original", () => {
  assert.doesNotThrow(() => save({}));
  assert.doesNotThrow(() =>
    save({
      align: "center",
      widthPct: 45,
      caption: "Imagem teste",
      href: "https://example.org",
      crop: "[5,10,90,50]",
      cropPng: src,
      imageId: crypto.randomUUID(),
    }),
  );
  assert.deepEqual(readImageCrop("[0,0,100,100]"), [0, 0, 100, 100]);
});
test("imagem rejeita URLs inseguras, atributos espúrios e recortes fora dos limites", () => {
  for (const attrs of [
    { align: "extra" },
    { widthPct: 0 },
    { widthPct: 101 },
    { widthPct: "50%" },
    { imageId: "xx" },
    { href: "javascript:alert(1)" },
    { href: "https://member:password@example.org" },
    { caption: "c".repeat(1001) },
    { crop: "[0,10,45,91]" },
    { crop: "[5,4,3,2]" },
    { crop: "oops" },
    { cropPng: src },
    { crop: "[5,10,90,50]", cropPng: "bad" },
    { onclick: "bad" },
  ])
    assert.throws(() => save(attrs), JSON.stringify(attrs));
});
