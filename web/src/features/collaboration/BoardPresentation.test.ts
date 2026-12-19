import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { frameCamera, presentationFrames } from "./BoardPresentationModel";
test("presentation orders names numerically in pt-BR and ids break ties, ignoring empty frames", () => {
  const doc = new Y.Doc(),
    frames = doc.getMap<string>("frames"),
    cards = doc.getMap<Y.Map<unknown>>("cards");
  for (const [id, name] of [
    ["c", "Etapa 10"],
    ["b", "Etapa 2"],
    ["a", "Etapa 2"],
    ["empty", "Antes"],
  ]) {
    frames.set(id, name);
    if (id === "empty") continue;
    const c = new Y.Map<unknown>();
    cards.set(id, c);
    c.set("x", 0);
    c.set("y", 0);
    c.set("body", new Y.Text());
    c.set("frameId", id);
  }
  assert.deepEqual(
    presentationFrames(doc).map((f) => f.id),
    ["a", "b", "c"],
  );
  doc.destroy();
});
test("frame camera reserves navigation room and remains finite on narrow screens", () => {
  const frame = { x: 100, y: 100, width: 800, height: 300 };
  for (const width of [320, 390, 1440]) {
    const view = { width, height: 800, safeX: 80, safeY: 132 };
    const camera = frameCamera(frame, view);
    assert.ok(camera.zoom >= 0.1 && camera.zoom <= 1.5);
    assert.ok(camera.left >= 0 && camera.top >= 0);
    assert.ok(Number.isFinite(camera.zoom));
    assert.ok(frame.width * camera.zoom <= width - 160);
  }
  const near = frameCamera(
    { x: -16, y: -16, width: 272, height: 182 },
    { width: 390, height: 700, safeX: 80, safeY: 132 },
  );
  assert.ok(near.left >= 0 && near.top >= 0);
});
test("extended margins keep edge frames centred at all viewport sizes", () => {
  for (const width of [320, 390, 1440, 2560]) {
    const view = {
      width,
      height: 720,
      safeX: 16,
      safeY: 116,
      originX: width / 2 + 32,
      originY: 408,
    };
    for (const x of [-16, 2090]) {
      const frame = { x, y: -16, width: 272, height: 182 };
      const camera = frameCamera(frame, view);
      assert.ok(
        Math.abs(
          view.originX +
            (frame.x + 136) * camera.zoom -
            camera.left -
            width / 2,
        ) < 0.001,
      );
      assert.ok(
        Math.abs(
          view.originY + (frame.y + 91) * camera.zoom - camera.top - 380,
        ) < 0.001,
      );
    }
  }
});
