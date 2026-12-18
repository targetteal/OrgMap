import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  agendaQuestions,
  agendaPosition,
  insertAgenda,
} from "./BoardAgendaModel";
import { boardFrames } from "./BoardFramesData";
import { readCards, W, H } from "./boardModel";
test("only numbered questions from actual suggestion lines enter review", () => {
  assert.deepEqual(
    agendaQuestions(
      "Perguntas\n1. Quem participa?\n2) Como decidir?\nUm palpite?\n3. Frase sem pergunta\n4. Quem participa?",
    ),
    ["Quem participa?", "Como decidir?"],
  );
  assert.equal(agendaQuestions("Não encontrei perguntas explícitas").length, 0);
  assert.equal(
    agendaQuestions(
      Array.from({ length: 20 }, (_, i) => `${i + 1}. Pergunta ${i}?`).join(
        "\n",
      ),
    ).length,
    12,
  );
});
test("agenda inserts page link and independent notes in a single undoable frame without overlaps", () => {
  const doc = new Y.Doc(),
    cards = doc.getMap<Y.Map<unknown>>("cards"),
    shapes = doc.getMap("shapes");
  const existing = new Y.Map<unknown>();
  cards.set(crypto.randomUUID(), existing);
  existing.set("x", 32);
  existing.set("y", 48);
  existing.set("body", new Y.Text("Existente"));
  shapes.set("shape", { x: 400, y: 0, width: 400, height: 500 });
  const origin = {},
    undo = new Y.UndoManager([cards, doc.getMap("frames")], {
      trackedOrigins: new Set([origin]),
    });
  let frameId = "";
  doc.transact(() => {
    frameId = insertAgenda(doc, "page", " Pauta real ", [
      "Quem decide?",
      "Como participar?",
    ]);
  }, origin);
  const frame = boardFrames(doc).find((f) => f.id === frameId)!;
  assert.equal(frame.name, "Pauta real");
  assert.equal(frame.members.length, 3);
  assert.equal(frame.members.filter((c) => c.pageId === "page").length, 1);
  assert.deepEqual(
    frame.members.filter((c) => !c.pageId).map((c) => c.body),
    ["Quem decide?", "Como participar?"],
  );
  for (const c of frame.members) {
    assert.ok(
      c.x + W + 32 <= 32 ||
        32 + W + 32 <= c.x ||
        c.y + H + 48 <= 48 ||
        48 + H + 48 <= c.y,
    );
    assert.ok(
      c.x + W + 32 <= 400 ||
        800 + 32 <= c.x ||
        c.y + H + 48 <= 0 ||
        500 + 48 <= c.y,
    );
  }
  undo.undo();
  assert.equal(cards.size, 1);
  assert.equal(doc.getMap("frames").size, 0);
  undo.redo();
  assert.equal(cards.size, 4);
  undo.destroy();
  doc.destroy();
});
test("validation and occupied canvas fail before writing partial data", () => {
  const doc = new Y.Doc();
  assert.throws(() => insertAgenda(doc, "page", "Name", []));
  assert.throws(() => insertAgenda(doc, "page", "Name", ["No question"]));
  assert.equal(doc.getMap("frames").size, 0);
  doc.getMap("shapes").set("full", { x: 0, y: 0, width: 2400, height: 1800 });
  assert.equal(agendaPosition(doc, 4), undefined);
  assert.throws(() => insertAgenda(doc, "page", "Name", ["What?"]));
  assert.equal(readCards(doc.getMap("cards")).length, 0);
  assert.equal(doc.getMap("frames").size, 0);
  doc.destroy();
});
test("place the page beside the reviewed notes, avoiding shapes", () => {
  const doc = new Y.Doc();
  const cards = doc.getMap("cards");
  for (const [id, x] of [
    ["a", 100],
    ["b", 370],
  ] as const) {
    const note = new Y.Map();
    cards.set(id, note);
    note.set("x", x);
    note.set("y", 185);
    note.set("body", new Y.Text(id));
  }
  const position = agendaPosition(doc, 1, ["a", "b"]);
  assert.deepEqual(position, { x: 235, y: 383 });
  doc.getMap("shapes").set("obstacle", { ...position, width: W, height: H });
  assert.deepEqual(agendaPosition(doc, 1, ["a", "b"]), { x: 642, y: 185 });
  doc.destroy();
});
