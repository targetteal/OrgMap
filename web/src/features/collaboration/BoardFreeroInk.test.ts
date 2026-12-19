import { test } from "node:test";
import assert from "node:assert/strict";
import { planInk } from "./BoardFreeroInk";
import { type Shape, palette } from "./boardModel";
import { projectFreeroGeometry } from "./BoardFreeroProjection";
const stroke: Shape = {
  kind: "stroke",
  x: 100,
  y: 220,
  width: 140,
  height: 80,
  points: [
    [5, 20],
    [45, 57],
    [99, 21],
  ],
  color: "mint",
};
const base = new Map([["old", stroke]]);
const [row] = projectFreeroGeometry(base, new Map()).elements;
const empty = new Map();
test("abrir e aplicar sem editar não reescreve traços nem desfaz exclusão remota", () => {
  const change = planInk(base, empty, [], [row], 0, []);
  assert(typeof change !== "string");
  assert.equal(change.writes.size, 0);
  assert.equal(change.removed.size, 0);
});
test("novo traço recebe UUID e conserva pontos e cor após reabrir", () => {
  const change = planInk(empty, empty, [], [row], 0, []);
  assert(typeof change !== "string");
  const [[key, value]] = change.writes;
  assert.match(key, /^[a-f0-9-]{36}$/);
  assert.deepEqual(value, stroke);
  const dot = planInk(
    empty,
    empty,
    [],
    [{ ...row, points: [2, 3, 0.6] }],
    0,
    [],
  );
  assert(typeof dot !== "string");
  assert.deepEqual([...dot.writes.values()][0].points, [
    [2, 3],
    [2, 3],
  ]);
});
test("redimensionar reposiciona pontos e recusa conflito", () => {
  const next = { ...row, x: 104, w: 280, h: 40, stroke: palette.lemon };
  const change = planInk(base, base, [], [next], 0, []);
  assert(typeof change !== "string");
  assert.deepEqual(change.writes.get("old"), {
    ...stroke,
    x: 104,
    width: 280,
    height: 40,
    color: "lemon",
    points: [
      [10, 10],
      [90, 28.5],
      [198, 10.5],
    ],
  });
  assert.match(
    String(
      planInk(
        base,
        new Map([["old", { ...stroke, x: 25 }]]),
        [],
        [next],
        0,
        [],
      ),
    ),
    /mudou/,
  );
});
test("borracha requer intenção explícita e preserva vínculos e escritas concorrentes", () => {
  assert.match(String(planInk(base, base, [], [], 0, [])), /borracha/);
  assert.match(
    String(planInk(base, base, [{ from: "old", to: "b" }], [], 0, ["old"])),
    /Desconecte/,
  );
  assert.match(
    String(
      planInk(base, new Map([["old", { ...stroke, x: 26 }]]), [], [], 0, [
        "old",
      ]),
    ),
    /mudou/,
  );
  const change = planInk(base, base, [], [], 0, ["old"]);
  assert(typeof change !== "string");
  assert.deepEqual([...change.removed], ["old"]);
});
test("limites da caneta e do quadro são verificados antes da escrita", () => {
  for (const patch of [
    { points: [2, 3] },
    { points: [0, 0, Infinity] },
    { points: [1, -3, 0.1] },
    { points: [141, 23, 0.5] },
    { points: Array(6003).fill(0.2) },
    { highlighter: true },
    { strokeWidth: 8 },
    { rotation: 90 },
    { x: -1 },
    { baseW: 0 },
  ])
    assert.equal(
      typeof planInk(empty, empty, [], [{ ...row, ...patch }], 0, []),
      "string",
    );
  assert.match(String(planInk(empty, empty, [], [row], 1000, [])), /1.000/);
  assert.equal(typeof planInk(empty, empty, [], [row, row], 0, []), "string");
});
