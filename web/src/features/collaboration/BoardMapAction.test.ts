import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { boardPageAction, type MapBoard } from "./BoardMapAction";

function fixture(): MapBoard {
  return {
    doc: new Y.Doc(),
    command: { current: null },
    pages: [
      { id: "page", kind: "page", title: "Acordos" },
      { id: "own", kind: "page", title: "Diário", personal: true },
      { id: "channel", kind: "channel", title: "geral" },
    ],
  };
}

test("o mapa só oferece páginas do catálogo e protege referências pessoais", () => {
  const board = fixture();
  assert.equal(boardPageAction(board, "missing"), null);
  assert.equal(boardPageAction(board, "channel"), null);
  assert.equal(boardPageAction(board, "own", false), null);
  assert.equal(boardPageAction(board, "page", true), null);
  assert.equal(boardPageAction({ ...board, personal: true }, "own"), "add");
  board.doc.destroy();
});

test("o comando acompanha os cartões e a apresentação da oficina", () => {
  const board = fixture();
  const cards = board.doc.getMap("cards");
  assert.equal(boardPageAction(board, "page"), "add");
  cards.set("card", new Y.Map([["pageId", "PAGE"]]));
  assert.equal(boardPageAction(board, "page"), "locate");
  const workshop = board.doc.getMap("workshop");
  workshop.set("presenting", true);
  assert.equal(boardPageAction(board, "page"), null);
  cards.delete("card");
  assert.equal(boardPageAction(board, "page"), null);
  workshop.set("presenting", false);
  assert.equal(boardPageAction(board, "page"), "add");
  board.doc.destroy();
});
