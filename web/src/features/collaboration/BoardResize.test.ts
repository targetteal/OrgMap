import assert from "node:assert/strict";
import test from "node:test";
import { resizeCorner } from "./BoardResize";
import { CORNER_HANDLES, handleUnit } from "./BoardFreeroTransform";
const shape = {
  kind: "ellipse",
  x: 50,
  y: 100,
  width: 200,
  height: 100,
  color: "mint",
} as const;
const grab = { x: 44, y: 93 };
for (const corner of CORNER_HANDLES) {
  test("Freero conserva o canto oposto e a proporção em " + corner, () => {
    const u = handleUnit(corner);
    assert.deepEqual(resizeCorner(shape, corner, grab, grab, false), shape);
    for (const delta of [-3000, -40, 32, 3000]) {
      const resized = resizeCorner(
        shape,
        corner,
        grab,
        { x: grab.x + delta, y: grab.y + delta },
        true,
      );
      assert.equal(
        resized.x + (1 - u.x) * resized.width,
        shape.x + (1 - u.x) * shape.width,
      );
      assert.equal(
        resized.y + (1 - u.y) * resized.height,
        shape.y + (1 - u.y) * shape.height,
      );
      assert.equal(resized.width / resized.height, 2);
      assert(
        resized.x >= 0 &&
          resized.y >= 0 &&
          resized.x + resized.width <= 2410 &&
          resized.y + resized.height <= 1800,
      );
    }
  });
}
test("Freero respeita a origem máxima do servidor nas bordas", () => {
  const s = { ...shape, x: 2170, y: 1630, width: 240, height: 170 };
  assert.deepEqual(resizeCorner(s, "nw", grab, { x: 900, y: 900 }, false), s);
});
