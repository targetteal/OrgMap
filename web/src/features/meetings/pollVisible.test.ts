import test from "node:test";
import assert from "node:assert/strict";
import { pollVisible } from "./pollVisible";

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
function page(hidden = false) {
  return Object.assign(new EventTarget(), { hidden });
}

test("polls while visible, pauses while hidden and reloads on return", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000 });
  const tab = page();
  let loads = 0;
  const stop = pollVisible(tab, async () => { loads++; }, 2500);
  assert.equal(loads, 1);
  await settle();
  t.mock.timers.tick(2500);
  assert.equal(loads, 2);
  await settle();
  tab.hidden = true;
  tab.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(25_000);
  assert.equal(loads, 2);
  tab.hidden = false;
  tab.dispatchEvent(new Event("visibilitychange"));
  assert.equal(loads, 3);
  await settle();
  stop();
  t.mock.timers.tick(25_000);
  tab.dispatchEvent(new Event("visibilitychange"));
  assert.equal(loads, 3);
});

test("the first load runs even in a background tab", () => {
  let loads = 0;
  pollVisible(page(true), async () => { loads++; }, 2500)();
  assert.equal(loads, 1);
});

test("slow loads never overlap, but a stalled one does not end polling", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000 });
  let loads = 0;
  const stop = pollVisible(page(), () => { loads++; return new Promise(() => {}); }, 2500);
  t.mock.timers.tick(12_500);
  assert.equal(loads, 1);
  t.mock.timers.tick(2_500);
  assert.equal(loads, 2);
  stop();
});

test("a failed load does not block the next one", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000 });
  let loads = 0;
  const stop = pollVisible(page(), async () => { loads++; throw Error("offline"); }, 2500);
  await settle();
  t.mock.timers.tick(2500);
  assert.equal(loads, 2);
  stop();
});
