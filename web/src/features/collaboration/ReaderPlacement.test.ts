import test from "node:test";
import assert from "node:assert/strict";
import { fitReader, adjustReader, previewOffset } from "./ReaderPlacement";
test("moving and resizing keep all reader controls on the board", () => {
  for (const area of [
    { width: 851, height: 320 },
    { width: 1240, height: 670 },
    { width: 1440, height: 900 },
  ]) {
    const initial = fitReader(area);
    for (const dx of [-5000, 0, 5000])
      for (const dy of [-5000, 0, 5000]) {
        const moved = adjustReader(area, initial, "move", dx, dy);
        const sized = adjustReader(area, moved, "resize", dx, dy);
        assert.equal(sized.left, moved.left);
        assert.equal(sized.top, moved.top);
        assert(
          moved.width === initial.width && moved.height === initial.height,
        );
        assert(
          sized.left >= 12 &&
            sized.top >= 12 &&
            sized.left + sized.width <= area.width - 12 &&
            sized.top + sized.height <= area.height - 12,
        );
      }
  }
});
test("previews avoid a floating page and leave already visible cards alone", () => {
  const view = { left: 0, right: 1200, top: 0, bottom: 800 };
  const card = { left: 820, right: 1060, top: 240, bottom: 390 };
  const scroll = { left: 0, top: 0, maxX: 1220, maxY: 1010 };
  assert.deepEqual(previewOffset(view, card, undefined, scroll), {
    x: 0,
    y: 0,
  });
  const reader = { left: 625, right: 1150, top: 80, bottom: 730 };
  const moved = previewOffset(view, card, reader, scroll);
  assert(card.right - moved.x < reader.left - 16);
  assert.deepEqual(
    previewOffset(
      view,
      { ...card, left: card.left - moved.x, right: card.right - moved.x },
      reader,
      scroll,
    ),
    { x: 0, y: 0 },
  );
});
test("a left-side reader can reveal a neighbor on its right", () => {
  const view = { left: 0, right: 1200, top: 0, bottom: 800 };
  const card = { left: 120, right: 360, top: 240, bottom: 390 };
  const reader = { left: 50, right: 600, top: 80, bottom: 730 };
  const { x } = previewOffset(view, card, reader, {
    left: 1100,
    top: 0,
    maxX: 1220,
    maxY: 1010,
  });
  assert(card.left - x >= reader.right + 16);
});
test("the left handle grows the initial window without displacing the right edge", () => {
  const area = { width: 1368, height: 791 };
  const initial = fitReader(area);
  const wider = adjustReader(area, initial, "west", -200, 0);
  assert.equal(wider.width, initial.width + 200);
  assert.equal(wider.left + wider.width, initial.left + initial.width);
  assert.equal(adjustReader(area, initial, "west", 5000, 0).width, 420);
  assert.equal(adjustReader(area, initial, "west", -5000, 0).left, 12);
});
