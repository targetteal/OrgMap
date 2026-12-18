import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Doc, applyUpdate, encodeStateAsUpdate, Text, Map as YMap } from "yjs";
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const { freePosition, editText, readConnections, shapeFromGesture } =
  await import("./Board.tsx");
test("novos elementos evitam sobreposição inclusive após nove notas", () => {
  const cards = Array.from({ length: 12 }, (_, i) => ({
    x: 20 + (i % 4) * 256,
    y: 20 + Math.floor(i / 4) * 166,
  }));
  const p = freePosition(cards, { x: 20, y: 20 });
  assert.ok(
    cards.every(
      (c) =>
        p.x + 252 <= c.x ||
        c.x + 252 <= p.x ||
        p.y + 162 <= c.y ||
        c.y + 162 <= p.y,
    ),
  );
});
test("edições incrementais convergem entre réplicas", () => {
  const a = new Doc(),
    b = new Doc();
  const cards = a.getMap<YMap<unknown>>("cards"),
    card = new YMap<unknown>(),
    body = new Text("Olá");
  card.set("body", body);
  cards.set("id", card);
  applyUpdate(b, encodeStateAsUpdate(a));
  const remote = b
    .getMap<YMap<unknown>>("cards")
    .get("id")!
    .get("body") as Text;
  a.transact(() => editText(body, "Olá mundo"));
  b.transact(() => editText(remote, "Olá!"));
  const au = encodeStateAsUpdate(a),
    bu = encodeStateAsUpdate(b);
  applyUpdate(a, bu);
  applyUpdate(b, au);
  assert.equal(body.toString(), remote.toString());
  assert.match(body.toString(), /mundo/);
  assert.match(body.toString(), /!/);
  a.destroy();
  b.destroy();
});

test("arestas independentes coexistem com conexões legadas", () => {
  const doc = new Doc(),
    edges = doc.getMap<{ from: string; to: string }>("edges");
  edges.set("edge-1", { from: "a", to: "b" });
  edges.set("edge-2", { from: "a", to: "c" });
  const legacy = [{ id: "a", to: "d" }] as Parameters<
    typeof readConnections
  >[1];
  const lines = readConnections(edges, legacy);
  assert.equal(lines.length, 3);
  assert.deepEqual(
    lines.map((l) => [l.from, l.to]),
    [
      ["a", "b"],
      ["a", "c"],
      ["a", "d"],
    ],
  );
  edges.delete("edge-1");
  assert.equal(readConnections(edges, legacy).length, 2);
  doc.destroy();
});
test("formas e traços normalizam gestos em qualquer direção", () => {
  for (const kind of ["rect", "ellipse", "stroke", "text"] as const) {
    const s = shapeFromGesture(kind, [
      { x: 90, y: 80 },
      { x: 40, y: 20 },
      { x: 60, y: 50 },
    ]);
    assert.equal(s.x, 40);
    assert.equal(s.y, 20);
    assert.ok(s.width > 0 && s.height > 0);
    if (kind === "stroke") {
      assert.deepEqual(s.points, [
        [50, 60],
        [0, 0],
        [20, 30],
      ]);
      assert.equal(s.width, 50);
      assert.equal(s.height, 60);
    }
    if (kind === "text") assert.equal(s.text, "Texto");
  }
});
test("traço de um ponto mantém dimensões válidas", () => {
  const s = shapeFromGesture("stroke", [{ x: 0, y: 0 }]);
  assert.equal(s.width, 1);
  assert.equal(s.height, 1);
  assert.deepEqual(s.points, [[0, 0]]);
});
test("servidor aceita desenho e rejeita geometria inválida", async () => {
  const { mergeSnapshot } =
    await import("../../../../server/modules/collaboration/documents.ts");
  const doc = new Doc(),
    shapes = doc.getMap("shapes");
  const id = crypto.randomUUID();
  shapes.set(
    id,
    shapeFromGesture("stroke", [
      { x: 20, y: 40 },
      { x: 60, y: 80 },
    ]),
  );
  const encoded = () =>
    Buffer.from(encodeStateAsUpdate(doc)).toString("base64");
  assert.ok(mergeSnapshot("board", null, encoded(), id).length);
  shapes.set(id, {
    ...shapeFromGesture("rect", [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ]),
    width: -1,
  });
  assert.throws(() => mergeSnapshot("board", null, encoded(), id));
  doc.destroy();
});
