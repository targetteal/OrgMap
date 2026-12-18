import { test } from "node:test";
import assert from "node:assert/strict";
import { planDiagram, planGeometry } from "./BoardFreeroChanges";
const a = {
  kind: "rect",
  x: 5,
  y: 4,
  width: 80,
  height: 50,
  color: "mint",
} as const;
const source = new Map([
  ["a", a],
  ["b", a],
]);
const row = { id: "a", kind: "rect", x: 20, y: 4, w: 80, h: 50, rotation: 0 };
const b = { ...row, id: "b", x: 5 };
test("aplica apenas geometria alterada e conserva estilo remoto", () => {
  const changes = planGeometry(
    source,
    (id) => (id === "a" ? { ...a, color: "rose" } : undefined),
    [{ ...row, color: "lemon", pageId: "ignorar" }, b],
  );
  assert(changes instanceof Map);
  assert.deepEqual([...changes], [["a", { ...a, color: "rose", x: 20 }]]);
});
test("recusa lote inteiro em conflito, exclusão, rotação ou ID estranho", () => {
  for (const patch of [
    { x: Infinity },
    { w: 2401 },
    { h: -1 },
    { x: 2160, w: 300 },
    { rotation: 90 },
    { id: "b" },
    { id: "page" },
    { kind: "ellipse" },
  ])
    assert.equal(
      typeof planGeometry(source, () => a, [{ ...row, ...patch }, b]),
      "string",
    );
  for (const current of [undefined, { ...a, y: 20 }])
    assert.equal(
      typeof planGeometry(source, (id) => (id === "a" ? a : current), [
        row,
        { ...b, x: 100 },
      ]),
      "string",
    );
  assert.equal(typeof planGeometry(source, () => a, [row]), "string");
});

const first = { ...row, x: 5, fill: "#8dc5a5" };
const second = { ...b, fill: "#92bddf", kind: "ellipse", x: 120 };
const pair = { from: "a", to: "b" };
const blank = new Map();
test("aloca IDs do quadro e resolve uma seta mesmo com a origem por último", () => {
  let i = 0;
  const change = planDiagram(
    blank,
    blank,
    blank,
    [{ ...second, pageId: "private" }, first],
    [pair],
    () => String(++i),
  );
  assert(typeof change !== "string");
  assert.deepEqual([...change.edges], [["3", { from: "2", to: "1" }]]);
  assert.deepEqual(change.shapes.get("1"), {
    ...a,
    kind: "ellipse",
    color: "sky",
    x: 120,
  });
  assert.equal(blank.size, 0);
});
test("recusa forma inválida, ID repetido, seta parcial, circular ou duplicada", () => {
  for (const patch of [
    { id: "a" },
    { kind: "diamond" },
    { rotation: 1 },
    { x: 2300 },
    { fill: "red" },
  ])
    assert.equal(
      typeof planDiagram(
        blank,
        blank,
        blank,
        [first, { ...second, ...patch }],
        [],
      ),
      "string",
    );
  for (const links of [
    [pair, pair],
    [{ from: "b", to: "b" }],
    [{ from: "a", to: "missing" }],
  ])
    assert.equal(
      typeof planDiagram(blank, blank, blank, [first, second], links),
      "string",
    );
  const rows = [first, { ...first, id: "b" }];
  assert.match(
    String(planDiagram(source, source, new Map([["old", pair]]), rows, [pair])),
    /já existe/,
  );
  assert.match(
    String(planDiagram(source, new Map([["a", a]]), blank, rows, [pair])),
    /ponta mudou/,
  );
  assert.match(
    String(
      planDiagram(
        blank,
        new Map(Array.from({ length: 1000 }, (_, i) => [String(i), a])),
        blank,
        [first],
        [],
      ),
    ),
    /1.000/,
  );
});
test("cor local conserva posição remota e recusa conflito na cor", () => {
  const original = new Map([["a", a]]);
  const rows = [{ ...first, fill: "#e6a7b5" }];
  const change = planDiagram(
    original,
    new Map([["a", { ...a, x: 93 }]]),
    blank,
    rows,
    [],
  );
  assert(typeof change !== "string");
  assert.deepEqual(change.shapes.get("a"), { ...a, x: 93, color: "rose" });
  assert.match(
    String(
      planDiagram(
        original,
        new Map([["a", { ...a, color: "sky" }]]),
        blank,
        rows,
        [],
      ),
    ),
    /cor mudou/,
  );
});
