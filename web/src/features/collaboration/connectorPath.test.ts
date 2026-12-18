import test from "node:test";
import assert from "node:assert/strict";
import { connectorPath } from "./connectorPath";
const a = { x: 32, y: 32 },
  b = { x: 312, y: 32 },
  c = { x: 592, y: 32 };
test("link ends are visible outside card outlines and the pointer is not clipped", () => {
  assert.equal(connectorPath(a, b), "M 276 107 Q 292 107 308 107");
  assert.match(connectorPath(a, a), / C /);
  assert.match(connectorPath(a, { x: 33, y: 48 }), / C /);
  assert.match(connectorPath(a, { x: 314, y: 107 }, false, true), /314 107$/);
  assert.notEqual(connectorPath(a, b, true), connectorPath(a, b));
});
test("row and column detours respect bounds and do not use cards outside the span", () => {
  assert.equal(
    connectorPath(a, b, false, false, [a, b, c]),
    connectorPath(a, b),
  );
  assert.match(
    connectorPath(a, c, false, false, [a, b, c]),
    /^M 152 28 L 152 22 Q 152 10 .* L 712 28$/,
  );
  assert.match(
    connectorPath({ x: 0, y: 0 }, { x: 0, y: 400 }, false, false, [
      { x: 0, y: 200 },
    ]),
    /^M 244 75 .* L 244 475$/,
  );
});
