import test from "node:test";
import assert from "node:assert/strict";
import { watchCountdown } from "./watchCountdown";

test("countdown reports immediately, ticks to expiry and then goes quiet", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 10_000 });
  const seen: number[] = [];
  const stop = watchCountdown(11_200, (now) => seen.push(now));
  assert.deepEqual(seen, [10_000]);
  t.mock.timers.tick(500);
  t.mock.timers.tick(500);
  assert.deepEqual(seen, [10_000, 10_500, 11_000]);
  t.mock.timers.tick(500);
  assert.equal(seen.at(-1), 11_500);
  t.mock.timers.tick(60_000);
  assert.equal(seen.length, 4);
  stop();
});

test("an expired countdown reports once and never ticks", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 10_000 });
  const seen: number[] = [];
  const stop = watchCountdown(0, (now) => seen.push(now));
  t.mock.timers.tick(60_000);
  assert.deepEqual(seen, [10_000]);
  stop();
});

test("cleanup stops a running countdown", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 10_000 });
  const seen: number[] = [];
  watchCountdown(20_000, (now) => seen.push(now))();
  t.mock.timers.tick(5_000);
  assert.deepEqual(seen, [10_000]);
});
