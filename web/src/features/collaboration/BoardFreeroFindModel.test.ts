import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pageOrdinals,
  diagramLinks,
  frameCards,
  searchDiagram,
  readFindItems,
} from "./BoardFreeroFindModel";
const row = { x: 20, y: 42, type: "page", title: "forjado", id: "a" };
const items = readFindItems([
  row,
  { ...row, id: "b", y: 21 },
  { ...row, id: "f", title: "Próximos passos", type: "frame" },
  { ...row, id: "n", frameId: "f", type: "sticky", title: "Ação rápida" },
]);
test("Busca ignora título de página do iframe e exige acesso por ocorrência", () => {
  assert.equal(items[0].title, "");
  const page = { title: "Roteiro", id: "p", index: 1 };
  const hits = new Map([["p", "Em dupla"]]);
  assert.deepEqual(searchDiagram(items, new Map(), "dupla", hits), []);
  const allowed = new Map([
    ["a", page],
    ["b", { ...page, index: 2 }],
  ]);
  assert.deepEqual(
    searchDiagram(items, allowed, "dupla", hits).map((i) => i.id),
    ["b", "a"],
  );
  allowed.delete("a");
  assert.deepEqual(
    searchDiagram(items, allowed, "roteiro").map((i) => i.id),
    ["b"],
  );
});
test("Busca combina texto e moldura sem acentos, prioriza título", () => {
  assert.deepEqual(
    searchDiagram(items, new Map(), "proximos").map((i) => i.id),
    ["f", "n"],
  );
  assert.deepEqual(
    searchDiagram(items, new Map(), "passos acao").map((i) => i.id),
    ["n"],
  );
});
test("Limita mensagens malformadas e duplicadas", () => {
  assert.equal(
    readFindItems([row, null, row, { ...row, id: "c", x: Infinity }]).length,
    1,
  );
  assert.deepEqual(readFindItems(Array(2101).fill(row)), []);
});

test("Ocorrências ignoram outras páginas, cartões removidos, repetidos ou redirecionados", () => {
  const rows = ["a", "b", "b", "c", "d", "e"].map((id) => ({
    id,
    pageId: id === "c" ? "outra" : "p",
  }));
  const { counts, indices } = pageOrdinals(
    rows,
    new Map([
      ["b", "p"],
      ["c", "outra"],
      ["d", "outra"],
      ["e", "p"],
    ]),
  );
  assert.deepEqual(
    [...indices],
    [
      ["b", 1],
      ["c", 1],
      ["e", 2],
    ],
  );
  assert.deepEqual(
    [...counts],
    [
      ["p", 2],
      ["outra", 1],
    ],
  );
});

test("Busca localiza a imagem pela descrição e descarta a origem do arquivo", () => {
  const image = {
    ...row,
    id: "img",
    type: "image",
    title: "Distribuição das equipes",
    src: "data:image/png;base64,arquivo",
    frameId: "f",
  };
  const entries = readFindItems([...items, image]);
  const result = searchDiagram(entries, new Map(), "distribuicao proximos");
  assert.equal(result.length, 1);
  assert.equal(result[0].id, image.id);
  assert.equal("src" in result[0], false);
  assert.deepEqual(searchDiagram(entries, new Map(), "arquivo"), []);
});
test("Conexões só contam vizinhos acessíveis e preservam a moldura e o ID das ocorrências", () => {
  const edges = [
    ["a", "n"],
    ["n", "a"],
    ["b", "n"],
    ["n", "n"],
    ["n", "ausente"],
  ].map(([from, to], i) => ({
    ...row,
    type: "connector",
    title: "",
    id: "link" + i,
    from,
    to,
  }));
  const data = readFindItems([...items, ...edges]);
  const page = { id: "p", title: "Pauta", index: 1 };
  const allowed = new Map([
    ["a", page],
    ["b", { ...page, index: 2 }],
  ]);
  const graph = diagramLinks(data, allowed);
  assert.deepEqual([...graph.links.get("n")!], ["a", "b"]);
  assert.equal(
    searchDiagram(data, allowed, "proximos", undefined, graph.links.get("a"))[0]
      .frame,
    "Próximos passos",
  );
  allowed.delete("a");
  const changed = diagramLinks(data, allowed);
  assert.deepEqual([...changed.links.get("n")!], ["b"]);
  assert.equal(changed.links.has("a"), false);
  assert.equal(
    searchDiagram(data, allowed, "", undefined, new Set()).length,
    0,
  );
  assert(!searchDiagram(data, allowed, "").some((i) => i.type === "connector"));
});

test("Leitura da moldura exclui homônimas, cartões revogados e órfãos", () => {
  const scene = items.map((i) => (i.id === "a" ? { ...i, frameId: "f" } : i));
  const pages = new Map([["a", { id: "doc", title: "Ata", index: 1 }]]);
  const frame = scene.find((i) => i.id === "f")!;
  const mixed = [
    ...scene,
    { ...frame, id: "other" },
    { ...items[3], frameId: "other", id: "second" },
  ];
  assert.deepEqual(
    [...frameCards(diagramLinks(mixed, pages).visible, "f")],
    ["a", "n"],
  );
  assert.deepEqual(
    [...frameCards(diagramLinks(mixed, new Map()).visible, "f")],
    ["n"],
  );
  assert.equal(
    frameCards(
      diagramLinks(
        mixed.filter((i) => i.id !== "f"),
        pages,
      ).visible,
      "f",
    ).size,
    0,
  );
});
