import test from "node:test";
import assert from "node:assert/strict";
import { lookupObjects } from "./ObjectLookup";
const objects = [
  { kind: "page", id: "1", title: "Estratégia" },
  { kind: "page", id: "2", parentId: "1", title: "Produto" },
  { kind: "page", id: "3", parentId: "2", title: "Ações" },
  { kind: "channel", id: "4", title: "Ações futuras" },
  { kind: "dm", id: "5", title: "Segredo" },
  { kind: "board", id: "6", parentId: "5", title: "Ações" },
  { kind: "restriction", id: "7", title: "Uso do espaço" },
];
test("search resolves readable levels and typed aliases, with exact results first", () => {
  assert.deepEqual(
    lookupObjects("estrategia / produto / aco", objects).map(
      (x) => x.target.id,
    ),
    ["3"],
  );
  assert.deepEqual(
    lookupObjects("pagina produto/", objects).map((x) => x.target.id),
    ["3"],
  );
  assert.deepEqual(
    lookupObjects("acoes", objects).map((x) => x.target.id),
    ["3", "6", "4"],
  );
  assert.equal(lookupObjects("políticas uso", objects)[0].target.id, "7");
});
test("hidden parents, DMs and cycles cannot expand a search path", () => {
  assert.deepEqual(lookupObjects("segredo", objects), []);
  assert.deepEqual(lookupObjects("segredo/acoes", objects), []);
  assert.deepEqual(lookupObjects("quadro", objects)[0].path, []);
  assert.deepEqual(
    lookupObjects("produto", [objects[1], { ...objects[0], parentId: "2" }])[0]
      .path,
    ["Estratégia"],
  );
});
test("drill-down scopes results by identity and closes on inaccessible ancestors", () => {
  assert.equal(lookupObjects("estrategia", objects)[0].hasChildren, true);
  assert.deepEqual(
    lookupObjects("", objects, "1").map((x) => x.target.id),
    ["2"],
  );
  assert.deepEqual(
    lookupObjects("", objects, "2").map((x) => x.target.id),
    ["3"],
  );
  assert.deepEqual(lookupObjects("", objects, "5"), []);
});
