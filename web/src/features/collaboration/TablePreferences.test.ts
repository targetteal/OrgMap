import { test } from "node:test";
import assert from "node:assert/strict";
import { preferenceQueue } from "./TablePreferences";
import { columnWidths } from "./TableWidths";
import {
  emptyPreferences,
  changedSettings,
  type TableChange,
} from "../../../../packages/contracts/table-preferences";

const resize: TableChange = { column: "name", kind: "width", value: 340 };
const sum: TableChange = { column: "hours", kind: "calculation", value: "sum" };
const tick = () => new Promise((resolve) => setImmediate(resolve));
test("a delayed read preserves an optimistic change and serializes only the latest waiting width", async () => {
  let resolve!: (value: ReturnType<typeof emptyPreferences>) => void;
  const calls: TableChange[] = [];
  let saved = {
    ...emptyPreferences(),
    widths: { status: 175 },
    version: 2,
  } as ReturnType<typeof emptyPreferences>;
  const q = preferenceQueue({
    read: () => new Promise((r) => (resolve = r)),
    save: async (change) => {
      calls.push(change);
      saved = { ...changedSettings(saved, change), version: saved.version + 1 };
      return saved;
    },
  });
  const pending = q.refresh();
  q.change(sum);
  q.change(resize);
  q.change({ ...resize, value: 354 });
  assert.equal(q.get().settings.widths.name, 354);
  resolve(saved);
  await pending;
  assert.deepEqual(calls, [sum, { ...resize, value: 354 }]);
  assert.deepEqual(q.get().settings.widths, { name: 354, status: 175 });
});
test("a removed column no longer blocks unrelated preferences after a network error", async () => {
  let removed = false;
  const read = async () => emptyPreferences();
  const q = preferenceQueue({
    read,
    removed: (column) => removed && column === "gone",
    save: async (change) => {
      if (change.column === "gone") throw Error("offline");
      return { ...changedSettings(emptyPreferences(), change), version: 1 };
    },
  });
  q.change({ ...resize, column: "gone" });
  await tick();
  q.change(sum);
  assert.equal(q.get().status, "error");
  removed = true;
  await q.refresh();
  assert.equal(q.get().skipped, true);
  assert.equal(q.get().status, "ready");
  assert.equal(q.get().settings.calculations.hours, "sum");
  q.dismiss();
  assert.equal(q.get().skipped, false);
});
test("a lost receipt reuses the key and then reads changes from a second device", async () => {
  const keys: string[] = [];
  const q = preferenceQueue({
    read: async () => ({
      ...emptyPreferences(),
      widths: { name: 390 },
      version: 4,
    }),
    save: async (_, key) => {
      keys.push(key);
      if (keys.length === 1) throw Error("lost receipt");
      return { ...emptyPreferences(), widths: { name: 340 }, version: 3 };
    },
  });
  q.change(resize);
  await tick();
  await q.refresh();
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(q.get().settings.widths.name, 390);
});
test("new views have an independent copy of the visible settings", () => {
  const a = preferenceQueue(),
    b = preferenceQueue();
  a.change(resize);
  a.change(sum);
  b.copyFrom(a.get().settings);
  assert.deepEqual(b.get().settings, a.get().settings);
  b.change({ ...sum, value: null });
  assert.equal(a.get().settings.calculations.hours, "sum");
});
test("automatic widths fit the desktop and preserve manual sizes by field id on small screens", () => {
  const fields = ["a", "b"].map((id, rank) => ({ id, rank, label: id }));
  const sizes = columnWidths(fields, 966, { b: 196 });
  assert.equal(
    Object.values(sizes).reduce((a, b) => a + b, 42),
    966,
  );
  const small = columnWidths(fields.reverse(), 320, { b: 196 });
  assert.deepEqual(small, {
    name: 204,
    status: 162,
    period: 172,
    a: 156,
    b: 196,
  });
});

import { writer } from "./model";
test("metadata waits for the referenced document batch, not later typing", async () => {
  const complete: (() => void)[] = [];
  const updates = writer(
    () => new Promise<void>((resolve) => complete.push(resolve)),
    () => {},
  );
  updates.push(new Uint8Array([0, 0]), "local");
  const first = updates.acknowledged();
  updates.push(new Uint8Array([0, 0]), "local");
  const second = updates.acknowledged();
  complete[0]();
  assert.equal(await first, true);
  updates.close();
  assert.equal(await second, false);
  complete[1]();
});
test("failed document save releases a waiting preference and keeps the document dirty", async () => {
  const updates = writer(
    async () => {
      throw Error("offline");
    },
    () => {},
  );
  updates.push(new Uint8Array([0, 0]), "local");
  assert.equal(await updates.acknowledged(), false);
  assert.equal(updates.dirty(), true);
  updates.close();
});
