import test from "node:test";
import assert from "node:assert/strict";
import { inspectionCamera } from "./BoardInspection";

test("inspection fits a distant note between the tool rail and the right edge", () => {
  for (const width of [320, 390, 768, 1440]) {
    const target = { x: 1980, y: 1310 };
    const { zoom, x, y } = inspectionCamera(target, width, 640, 80, 88);
    const left = 80 + target.x * zoom - x,
      top = 88 + target.y * zoom - y;
    assert(left >= 64);
    assert(left + 240 * zoom <= width - 10);
    assert(top >= 72);
    assert(top + 150 * zoom <= 640 - 72);
    assert(zoom <= 1);
  }
});
test("inspection stays inside the upper left bounds and scales down in landscape", () => {
  const origin = inspectionCamera({ x: 0, y: 0 }, 840, 750, 96, 88);
  assert.deepEqual(origin, { x: 0, y: 0, zoom: 1 });
  const landscape = inspectionCamera({ x: 1950, y: 720 }, 765, 255, 80, 88);
  assert(landscape.zoom > 0 && 150 * landscape.zoom <= 111);
});
