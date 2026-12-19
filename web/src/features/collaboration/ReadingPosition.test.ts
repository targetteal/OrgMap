import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { capturePosition, restorePosition } from "./ReadingPosition";
function fixture(count: number, scrollTop: number) {
  const view = { scrollTop, getBoundingClientRect: () => ({ top: 100 }) };
  const blocks = Array.from({ length: count }, (_, index) => ({
    getBoundingClientRect: () => ({
      top: 100 + 50 * index - view.scrollTop,
      bottom: 150 + 50 * index - view.scrollTop,
    }),
  }));
  const children = Object.assign(blocks, { item: (i: number) => blocks[i] });
  return {
    view,
    root: { children, closest: () => view } as unknown as HTMLElement,
  };
}
test("reading follows the same block after another session prepends content", () => {
  const original = new Y.Doc(),
    reopened = new Y.Doc();
  try {
    original.getXmlFragment("default").insert(
      0,
      Array.from({ length: 6 }, () => new Y.XmlElement("paragraph")),
    );
    const saved = capturePosition(original, fixture(6, 118).root)!;
    assert.ok(saved.anchor);
    assert.equal(saved.offset, -18);
    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(original));
    reopened
      .getXmlFragment("default")
      .insert(0, [new Y.XmlElement("paragraph")]);
    const { view, root } = fixture(7, 0);
    restorePosition(reopened, root, saved);
    assert.equal(view.scrollTop, 168);
  } finally {
    original.destroy();
    reopened.destroy();
  }
});
test("a mismatch between rendered blocks and the document keeps a pixel fallback", () => {
  const doc = new Y.Doc();
  try {
    const saved = capturePosition(doc, fixture(5, 60).root)!;
    assert.deepEqual(saved, { top: 60 });
    const { view, root } = fixture(4, 0);
    restorePosition(doc, root, saved);
    assert.equal(view.scrollTop, 60);
  } finally {
    doc.destroy();
  }
});
