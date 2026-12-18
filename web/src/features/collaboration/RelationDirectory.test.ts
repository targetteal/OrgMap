import test from "node:test";
import assert from "node:assert/strict";
import { relationAddress } from "../../../../packages/contracts/collection-property";
import {
  joinDirectory,
  readDirectory,
  sharedNumbers,
} from "./RelationDirectory";
import { incomingLinks } from "./RelationDirectory";
import { calculateRollup } from "./CollectionRollup";
import type { CollectionData } from "./CollectionData";

const [home, first, second, collection, row, hours, ref, extra] = Array.from(
  { length: 8 },
  () => crypto.randomUUID(),
);
function page(id: string, value: string) {
  const data: CollectionData = {
    title: "Atividades",
    fields: [
      { id: hours, rank: 0, label: "Horas", spec: { kind: "number" } },
      {
        id: ref,
        rank: 1,
        label: "Destino",
        spec: {
          kind: "relation",
          collectionId: relationAddress(home, collection),
        },
      },
      {
        id: extra,
        rank: 2,
        label: "Interna",
        spec: { kind: "relation", collectionId: collection },
      },
    ],
    rows: [
      {
        id: row,
        name: "Entrevista",
        rank: 0,
        status: "todo",
        cells: { [hours]: value, [ref]: row, [extra]: row },
      },
    ],
  };
  return { id, collections: [{ id: collection, data }] };
}
const target = { collectionId: collection, rowId: row };
const pages = [page(first, "2"), page(second, "3")];
const titles = new Map([
  [first, "Pesquisa"],
  [second, "Oficina"],
]);
const source = relationAddress(first, collection);
test("only explicit edges cross documents even with identical local IDs", () => {
  const index = joinDirectory(new Map(), home, titles, pages);
  const links = incomingLinks(index, target);
  assert.equal(links.length, 2);
  assert.equal(links[0].link.collectionId, source);
  assert.deepEqual(sharedNumbers(index, links), [
    { label: "Horas", values: [2, 3], total: 5 },
  ]);
  const spec = {
    kind: "rollup",
    operation: "sum",
    collectionId: source,
    fieldId: hours,
    relationId: ref,
  } as const;
  assert.equal(calculateRollup(spec, index, collection, row)?.text, "2");
  assert.equal(
    calculateRollup({ ...spec, relationId: extra }, index, collection, row),
    undefined,
  );
  const reduced = joinDirectory(
    new Map(),
    home,
    new Map([[second, "Mudou"]]),
    pages,
  );
  assert.equal(calculateRollup(spec, reduced, collection, row), undefined);
  assert.equal(incomingLinks(reduced, target).length, 1);
  assert.equal(incomingLinks(reduced, target)[0].title, "Mudou › Atividades");
  assert.deepEqual(sharedNumbers(reduced, links), []);
});
test("two relation fields never double count a row, ambiguous numbers do not add", () => {
  const item = page(first, "2"),
    data = item.collections[0].data;
  data.fields[2].spec = data.fields[1].spec;
  data.fields.push({ ...data.fields[0], id: crypto.randomUUID() });
  const index = joinDirectory(new Map(), home, titles, [item]);
  const links = incomingLinks(index, target);
  assert.equal(links.length, 1);
  assert.deepEqual(sharedNumbers(index, links), []);
});
test("deferred batches are rechecked and revoked data is not reused", async () => {
  const initial = await readDirectory(
    [first, second],
    new Map(),
    async (path) =>
      path.includes(",")
        ? { revision: "both", pages: [pages[0]], deferred: [second] }
        : { revision: "second", pages: [pages[1]] },
  );
  assert.equal(initial.size, 2);
  const reduced = await readDirectory(
    [first, second],
    initial,
    async (path) => {
      assert.match(path, /revision=both/);
      return { revision: "one", pages: [pages[0]] };
    },
  );
  assert.equal(reduced.size, 1);
  const current = await readDirectory([first, second], reduced, async () => ({
    revision: "one",
  }));
  assert.deepEqual(current, reduced);
  await assert.rejects(
    readDirectory([first], new Map(), async () => ({
      revision: "bad",
      pages: [pages[1]],
    })),
  );
  await assert.rejects(
    readDirectory([first], new Map(), async () => ({
      revision: "loop",
      pages: [],
      deferred: [first],
    })),
  );
});
