import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import { placedShape, shapeFromGesture, WIDTH, HEIGHT } from "./boardModel";

test("um toque cria uma forma visível e contida no plano", () => {
  for (const kind of ["rect", "ellipse"] as const) {
    for (const p of [
      { x: 0, y: 0 },
      // Board.world clamps pointer origins before shapeFromGesture.
      { x: MAX_BOARD_X, y: MAX_BOARD_Y },
      { x: 350, y: 200 },
    ]) {
      const shape = placedShape(shapeFromGesture(kind, [p]));
      assert.deepEqual([shape.width, shape.height], [160, 96]);
      assert.ok(
        shape.x >= 0 &&
          shape.y >= 0 &&
          shape.x + shape.width <= WIDTH &&
          shape.y + shape.height <= HEIGHT,
      );
    }
  }
});
test("arraste fino, texto e traço não recebem o tamanho de toque", () => {
  for (const kind of ["stroke", "text", "ellipse", "rect"] as const) {
    const shape = shapeFromGesture(
      kind,
      kind === "stroke"
        ? [{ x: 1, y: 1 }]
        : [
            { x: 1, y: 1 },
            { x: 2, y: 40 },
          ],
    );
    assert.equal(placedShape(shape), shape);
  }
});
