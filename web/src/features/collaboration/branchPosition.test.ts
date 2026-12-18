import assert from "node:assert/strict";
import test from "node:test";
import { availablePosition, branchPosition } from "./branchPosition";

test("branches snap next to nearby cards, preserving the point of release", () => {
  const cards = [{ x: 200, y: 200 }];
  assert.deepEqual(branchPosition(cards, { x: 590, y: 280 }), {
    x: 470,
    y: 205,
  });
  assert.deepEqual(branchPosition(cards, { x: 448, y: 275 }), {
    x: 452,
    y: 200,
  });
  assert.deepEqual(branchPosition(cards, { x: 199, y: 275 }), undefined);
  assert.deepEqual(branchPosition(cards, { x: 5, y: 5 }), { x: 0, y: 0 });
  assert.deepEqual(branchPosition(cards, { x: 2409, y: 1799 }), {
    x: 2170,
    y: 1630,
  });
});
test("another participant occupying the destination blocks the branch", () => {
  const point = { x: 500, y: 400 };
  const cards = [{ x: 200, y: 400 }];
  assert.equal(availablePosition(cards, point), true);
  assert.equal(availablePosition([...cards, point], point), false);
  assert.equal(
    branchPosition([...cards, point], { x: 625, y: 475 }),
    undefined,
  );
});
