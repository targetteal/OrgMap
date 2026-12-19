import { test } from "node:test";
import assert from "node:assert/strict";
import { geometryEdits, planShapeEdits } from "./BoardFreeroGeometry";
import { palette } from "./boardModel";

const row = {
  id: "sandbox",
  fresh: true,
  kind: "ellipse",
  x: 20,
  y: 30,
  w: 85,
  h: 40,
  rotation: 0,
  fill: palette.mint,
  text: "rascunho",
};
test("a sala recebe apenas geometria compatível e cor, com identidade própria", () => {
  const edits = geometryEdits(
    [row, row, { ...row, id: "tilted", rotation: 45 }],
    new Map(),
  );
  assert.equal(edits.length, 1);
  const changes = planShapeEdits(edits, new Map());
  assert.ok(changes instanceof Map);
  assert.equal(changes.has(row.id), false);
  assert.deepEqual(
    [...changes.values()],
    [{ kind: "ellipse", x: 20, y: 30, width: 85, height: 40, color: "mint" }],
  );
  assert.equal(typeof planShapeEdits(edits, changes), "string");
});
test("uma nova forma inválida impede a aplicação do lote inteiro", () => {
  const edits = geometryEdits(
    [row, { ...row, id: "outside", x: -1 }],
    new Map(),
  );
  const shapes = new Map();
  assert.equal(typeof planShapeEdits(edits, shapes), "string");
  assert.equal(shapes.size, 0);
});

import { planLinks, reviewLinks } from "./BoardFreeroLinks";
test("conexão usa IDs da sala e só inclui pontas disponíveis", () => {
  const edits = geometryEdits([row], new Map());
  const old = new Map([["old", edits[0].before]]);
  const links = reviewLinks(
    [
      { from: "old", to: "sandbox" },
      { from: "old", to: "sandbox" },
      { from: "old", to: "missing" },
      { from: "old", to: "old" },
    ],
    edits,
    old,
    new Map(),
  );
  assert.deepEqual(links, [{ from: "old", to: edits[0].next.id }]);
  assert.equal(typeof planLinks(links, new Map(), old, new Map()), "string");
  const changes = planShapeEdits(edits, old);
  assert.ok(changes instanceof Map);
  const edges = planLinks(links, changes, old, new Map());
  assert.ok(edges instanceof Map);
  assert.deepEqual([...edges.values()], links);
  assert.equal(typeof planLinks(links, changes, old, edges), "string");
});
