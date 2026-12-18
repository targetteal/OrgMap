import test from "node:test";
import assert from "node:assert/strict";
import { blockDrop, blockGap, scrollStep } from "./PageDrop";

test("arrastar entre blocos de alturas distintas desconta o bloco retirado", () => {
  const row = (i: number) =>
    [
      { top: 4, bottom: 30 },
      { top: 42, bottom: 300 },
      { top: 316, bottom: 350 },
      { top: 360, bottom: 390 },
    ][i]!;
  assert.deepEqual(blockDrop(4, 0, 298, row), { destination: 1, line: 308 });
  assert.deepEqual(blockDrop(4, 3, 45, row), { destination: 1, line: 36 });
  assert.equal(blockDrop(4, 1, 44, row), undefined);
  assert.equal(blockDrop(4, 1, 279, row), undefined);
  assert.deepEqual(blockDrop(4, 1, 0, row), { destination: 0, line: 1 });
  assert.deepEqual(blockDrop(4, 1, 409, row), { destination: 3, line: 393 });
});
test("procura em página extensa lê só uma fração das posições", () => {
  let calls = 0;
  assert.equal(
    blockGap(10000, 12345, (i) => {
      calls++;
      return { top: i * 10, bottom: i * 10 + 8 };
    }),
    1235,
  );
  assert.ok(calls <= 14);
});
test("rolagem de arraste é limitada às bordas internas do leitor", () => {
  assert.equal(scrollStep(59, 60, 720), 0);
  assert.equal(scrollStep(60, 60, 720), -16);
  assert.equal(scrollStep(350, 60, 720), 0);
  assert.equal(scrollStep(688, 60, 720), 8);
  assert.equal(scrollStep(721, 60, 720), 0);
});
test("arrastar uma seleção desconta todos os blocos e ignora lacunas internas", () => {
  const row = (i: number) => ({ top: i * 40, bottom: i * 40 + 30 });
  for (const y of [40, 80, 120])
    assert.equal(blockDrop(5, 1, y, row, 2), undefined);
  assert.deepEqual(blockDrop(5, 1, 205, row, 2), { destination: 3, line: 193 });
  assert.deepEqual(blockDrop(5, 1, 0, row, 2), { destination: 0, line: -3 });
});
