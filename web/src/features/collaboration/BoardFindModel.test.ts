import * as Y from "yjs";
import test from "node:test";
import assert from "node:assert/strict";
import { matchSnippet } from "./SearchMatch";
import { findCards } from "./BoardFindModel";
import { readCards } from "./boardModel";
function sample() {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards");
  for (const [id, body, pageId] of [
    ["a", "Escuta do círculo", ""],
    ["b", "", "page"],
    ["c", "Segredo", "hidden"],
  ]) {
    cards.set(
      id,
      new Y.Map<unknown>([
        ["frameId", "group"],
        ["body", body],
        ["pageId", pageId],
      ]),
    );
  }
  return (q: string) =>
    findCards(
      readCards(cards),
      [{ id: "page", title: "Guia de escuta", kind: "page" }],
      new Map([["group", "Decisões"]]),
      q,
    ).map((r) => r.card.id);
}
test("finds titles and notes by frame, without indexing unavailable page bodies", () => {
  const search = sample();
  assert.deepEqual(search("decisoes escuta"), ["a", "b"]);
  assert.deepEqual(search("GUIA"), ["b"]);
  assert.deepEqual(search("circulo"), ["a"]);
  assert.deepEqual(search("segredo"), []);
  assert.deepEqual(search(""), ["a", "b"]);
});
test("highlights an accent-insensitive match in the original phrase", () => {
  assert.equal(
    matchSnippet("Uma pergunta longa para o círculo", "circulo")?.match,
    "círculo",
  );
  assert.equal(matchSnippet("Decisões", "decisoes")?.match, "Decisões");
  assert.equal(matchSnippet("Sem resultado", "guia"), undefined);
});
