import assert from "node:assert/strict";
import test from "node:test";
import {
  viewpoint,
  offsets,
  remember,
  travel,
  type Viewpoint,
} from "./BoardNavigation";
const blank = { back: [], forward: [] };
const p = (x: number): Viewpoint => ({ x, y: 200, zoom: 0.6 });
test("history restores the same point after docking a reader or rotating a screen", () => {
  const wide = { width: 1440, height: 900, origin: { x: 96, y: 88 } };
  const narrow = { width: 320, height: 720, origin: { x: 80, y: 88 } };
  const camera = { left: 845, top: 129, zoom: 1.25 };
  const center = viewpoint(camera, wide);
  assert.deepEqual(offsets(center, wide), camera);
  assert.deepEqual(viewpoint(offsets(center, narrow), narrow), center);
  assert.equal(offsets({ x: 0, y: 0, zoom: 1 }, wide).left, 0);
});
test("back and forward capture manual panning and discard stale forward entries after a new jump", () => {
  const history = remember(remember(blank, p(100)), p(400));
  const back = travel(history, p(960), "back");
  assert.deepEqual(back.target, p(400));
  const forward = travel(back.trail, p(500), "forward");
  assert.deepEqual(forward.target, p(960));
  assert.deepEqual(forward.trail.back, [p(100), p(500)]);
  assert.deepEqual(remember(back.trail, p(410)).forward, []);
});
test("history skips pixel rounding duplicates and keeps the last twenty views", () => {
  let stack = remember(blank, p(10));
  for (let i = 1; i <= 40; i++) stack = remember(stack, p(i * 100));
  stack = remember(stack, p(4001));
  assert.equal(stack.back.length, 20);
  assert.deepEqual(stack.back[0], p(2100));
  assert.deepEqual(travel(stack, p(4001), "back").target, p(3900));
  assert.equal(travel(blank, p(600), "forward").target, undefined);
});
