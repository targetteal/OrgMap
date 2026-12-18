import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { anchors, shapePath, type Anchor } from "./BoardAnchors";
import { readConnections, type Shape, type Card } from "./boardModel";

const a: Anchor = { id: "a", kind: "rect", x: 0, y: 0, width: 100, height: 80 };
const b: Anchor = {
  id: "b",
  kind: "ellipse",
  x: 180,
  y: 20,
  width: 80,
  height: 40,
};
test("pontas no contorno de retângulo e elipse, com direção preservada", () => {
  assert.equal(shapePath(a, b), "M 100 40 L 180 40");
  assert.equal(shapePath(b, a), "M 180 40 L 100 40");
  assert.equal(shapePath(a, { x: 30, y: 40 }), "");
  const [, , , , x, y] = shapePath(a, { ...b, y: 140 }).split(" ");
  assert.ok(
    Math.abs(
      ((Number(x) - 220) / 40) ** 2 + ((Number(y) - 160) / 20) ** 2 - 1,
    ) < 1e-8,
  );
});
test("formas sobrepostas e setas recíprocas mantêm curvas finitas", () => {
  assert.match(shapePath(a, a), / C /);
  assert.doesNotMatch(shapePath(a, a), /Infinity|NaN/);
  assert.match(shapePath(a, b, true), / Q /);
  assert.notEqual(
    shapePath(a, b, true).split(" Q ")[1].split(" ")[1],
    shapePath(b, a, true).split(" Q ")[1].split(" ")[1],
  );
});
test("prévia de movimento não escreve na origem, não confunde cartão e exclui traço", () => {
  const source: Shape = {
    kind: "ellipse",
    x: 12,
    y: 20,
    width: 30,
    height: 40,
    color: "sky",
  };
  const shapes = new Map<string, Shape>([
    ["e", source],
    ["c", source],
    ["t", { ...source, kind: "stroke", points: [[0, 0]] }],
  ]);
  const card: Card = {
    x: 0,
    y: 0,
    id: "c",
    map: new Y.Map(),
    body: "",
    color: "mint",
  };
  const map = anchors([card], shapes, (c) => c, {
    id: "e",
    shape: { ...source, x: 100 },
  });
  assert.equal(map.get("c")?.kind, "card");
  assert.equal(map.get("e")?.x, 100);
  assert.equal(source.x, 12);
  assert.ok(!map.has("t"));
});
test("Yjs retém a aresta de forma junto à ligação legada do cartão", () => {
  const d = new Y.Doc(),
    other = new Y.Doc();
  d.getMap("edges").set("seta", { from: "a", to: "b" });
  Y.applyUpdate(other, Y.encodeStateAsUpdate(d));
  const lines = readConnections(other.getMap("edges"), [
    {
      id: "c",
      body: "",
      map: new Y.Map(),
      color: "mint",
      x: 10,
      y: 10,
      to: "d",
    },
  ]);
  assert.deepEqual(lines, [
    { id: "seta", from: "a", to: "b" },
    { id: "c", from: "c", to: "d", legacy: true },
  ]);
});
