import { test } from "node:test";
import assert from "node:assert/strict";
import {
  projectFreeroGeometry,
  sameDrawingSource,
} from "./BoardFreeroProjection";
import type { Shape } from "./boardModel";
test("projeção isolada conserva IDs e sinaliza referências fora da geometria", () => {
  const a: Shape = {
    kind: "ellipse",
    x: 20,
    y: 40,
    width: 80,
    height: 80,
    color: "mint",
  };
  const input = new Map<string, Shape>([
    ["a", a],
    ["b", { ...a, kind: "rect", x: 220 }],
    ["text", { ...a, kind: "text", text: "Início" }],
  ]);
  const { elements, skipped } = projectFreeroGeometry(
    input,
    new Map([
      ["c", { from: "a", to: "b" }],
      ["d", { from: "a", to: "page" }],
      ["a", { from: "b", to: "a" }],
    ]),
  );
  assert.deepEqual(
    elements.map((e) => e.id),
    ["a", "b", "c", "text"],
  );
  assert.deepEqual(skipped, ["d", "a"]);
  assert.equal(elements[3].type, "text");
  const edge = elements[2];
  assert(edge.type === "connector");
  assert.equal(edge.start.elementId, "a");
  assert.equal(edge.end.elementId, "b");
  assert.equal(input.size, 3);
});
test("notas usam apenas corpo público e as ocorrências de páginas ficam fora do instantâneo", () => {
  const note = {
    id: "a",
    x: 30,
    y: 90,
    body: "Olá",
    color: "mint",
    to: "b",
  } as const;
  const page = {
    ...note,
    id: "p",
    pageId: "privada",
    body: "reservado",
    to: "a",
  };
  const { elements, skipped } = projectFreeroGeometry(new Map(), new Map(), [
    note,
    { ...note, id: "b", to: undefined },
    page,
  ]);
  assert.deepEqual(skipped, ["p", "legacy:p"]);
  assert.deepEqual(
    elements.map((e) => e.id),
    ["a", "b", "legacy:a"],
  );
  assert(!JSON.stringify(elements).includes("reservado"));
  assert(!JSON.stringify(elements).includes("privada"));
});
test("Freero recebe duas geometrias e uma seta sem identidade ou conteúdo da página", () => {
  const page = {
    id: "a",
    x: 12,
    y: 42,
    body: "privado",
    pageId: "doc-id",
    color: "mint",
  } as const;
  const result = projectFreeroGeometry(
    new Map(),
    new Map([["edge", { from: "a", to: "b" }]]),
    [page, { ...page, id: "b", x: 500 }],
    [],
    true,
  );
  assert.deepEqual(
    result.elements.map((el) => el.id),
    ["a", "b", "edge"],
  );
  assert.deepEqual(result.skipped, []);
  assert.doesNotMatch(JSON.stringify(result), /privado|doc-id/);
});

test("criação em equipe recusa notas alteradas, removidas ou convertidas em página", () => {
  const note = {
    id: "n",
    x: 20,
    y: 44,
    color: "sky",
    body: "Texto antigo",
  } as const;
  const project = (cards: Parameters<typeof projectFreeroGeometry>[2]) =>
    projectFreeroGeometry(new Map(), new Map(), cards, [], true).elements;
  const initial = project([note]);
  assert.ok(sameDrawingSource(initial, project([{ ...note }])));
  assert.ok(!sameDrawingSource(initial, project([])));
  assert.ok(!sameDrawingSource(initial, project([{ ...note, body: "Atual" }])));
  assert.ok(!sameDrawingSource(initial, project([{ ...note, pageId: "p" }])));
});
