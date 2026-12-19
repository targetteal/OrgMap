import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { linkedRow } from "./RecordLink";
import { onRecordChange, signalRecordChange } from "./RecordSignals";
import { Doc } from "yjs";

test("resolve um passo por editor e rejeita links de outra página ou ramificação", () => {
  const [room, c, r, d, s] = Array.from({ length: 5 }, () => randomUUID());
  const path = "/knowledge/" + room + "?record=";
  const full = path + [c, r, d, s].join(".");
  assert.equal(linkedRow(full, room, undefined, c), r);
  assert.equal(linkedRow(full, room, c + "." + r, d), s);
  assert.equal(linkedRow(full, room, c + "." + s, d), undefined);
  assert.equal(linkedRow(full, s, undefined, c), undefined);
  assert.equal(linkedRow(full, room, undefined, d), undefined);
  for (const invalid of [
    c,
    c + ".x",
    Array(9)
      .fill(c + "." + r)
      .join("."),
  ])
    assert.equal(linkedRow(path + invalid, room, undefined, c), undefined);
});

test("o sinal só alcança registros abertos da mesma sessão de edição", () => {
  const a = new Doc(),
    b = new Doc();
  const seen: number[] = [];
  const stop = onRecordChange(a, () => seen.push(1));
  const stop2 = onRecordChange(a, () => seen.push(2));
  signalRecordChange(b);
  signalRecordChange(a);
  stop();
  signalRecordChange(a);
  stop2();
  signalRecordChange(a);
  assert.deepEqual(seen, [1, 2, 2]);
  a.destroy();
  b.destroy();
});
