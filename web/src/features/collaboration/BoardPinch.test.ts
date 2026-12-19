import test from "node:test";
import assert from "node:assert/strict";
import { pinchCamera } from "./BoardPinch";

const camera = { zoom: 1, left: 400, top: 300 };
const from = { center: { x: 240, y: 420 }, distance: 100 };
const origin = { x: 105, y: 170 };
test("pinch keeps the same world point under the moving midpoint at any scale", () => {
  for (const distance of [1, 10, 60, 180, 200, 920]) {
    const center = { x: 130, y: 184 };
    const next = pinchCamera(camera, from, { center, distance }, origin);
    assert.equal(next.zoom, Math.min(2, Math.max(0.1, distance / 100)));
    for (const [axis, scroll] of [
      ["x", "left"],
      ["y", "top"],
    ] as const) {
      const world =
        (camera[scroll] + from.center[axis] - origin[axis]) / camera.zoom;
      assert(
        Math.abs(
          origin[axis] + world * next.zoom - next[scroll] - center[axis],
        ) < 1e-6,
      );
    }
  }
});
test("two fingers moving in parallel pan in screen pixels with a nonzero workspace offset", () => {
  const start = { ...camera, zoom: 0.42 };
  assert.deepEqual(
    pinchCamera(
      start,
      from,
      { center: { x: 296, y: 410 }, distance: 100 },
      origin,
    ),
    { zoom: 0.42, left: 344, top: 310 },
  );
});
test("pinching at the board edge never requests negative scroll offsets", () => {
  assert.deepEqual(
    pinchCamera(
      { ...camera, left: 0, top: 0 },
      from,
      { center: from.center, distance: 20 },
      origin,
    ),
    { zoom: 0.2, left: 0, top: 0 },
  );
});
