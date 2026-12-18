import assert from "node:assert/strict";
import test from "node:test";
import { isRecordPage, itemSequence, recordPageRoute } from "./CollectionPeek";

test("a ficha mantém a ordem dos resultados abertos quando os nomes mudam", () => {
  const records = new Map([
    ["a", "Ana"],
    ["b", "Bia"],
    ["c", "Caio"],
  ]);
  const order = ["c", "a"];
  records.set("c", "Abel");
  records.set("d", "Dani");
  assert.deepEqual(itemSequence(order, records, "c"), {
    index: 0,
    count: 2,
    prev: undefined,
    next: "a",
  });
  assert.equal(itemSequence(order, records, "b"), undefined);
});

test("remoções remotas pulam vizinhos sem substituir o registro em edição", () => {
  const order = ["a", "b", "c", "d"];
  const records = new Set(["a", "d"]);
  assert.deepEqual(itemSequence(order, records, "d"), {
    index: 1,
    count: 2,
    prev: "a",
    next: undefined,
  });
  assert.equal(itemSequence(order, records, "c"), undefined);
  assert.equal(itemSequence([], records, "a"), undefined);
});


test("a página inteira conserva o endereço do registro e os parâmetros da base", () => {
  const page = "/knowledge/page";
  const record = "collection.row.nested.child";
  const origin = page + "?circle=team#section";
  const full = recordPageRoute(origin, page, record);
  assert.equal(full, page + "?circle=team&record=" + record + "&recordView=full#section");
  assert.equal(isRecordPage(full, page, record), true);
  assert.equal(isRecordPage(full, page, "collection.row"), false);
  assert.equal(isRecordPage(page + "?record=" + record, page, record), false);
  assert.equal(recordPageRoute(full, page), origin);
  assert.equal(
    recordPageRoute("/boards/board?item=card", page, record),
    page + "?record=" + record + "&recordView=full",
  );
});
