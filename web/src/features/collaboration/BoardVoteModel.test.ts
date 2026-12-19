import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  tallyVotes,
  toggleVote,
  voteRows,
  voteReport,
  type BoardVote,
} from "../../../../packages/content/board-votes";

test("votos da mesma pessoa após edição desconectada contam e saem juntos", () => {
  const a = new Y.Doc(),
    b = new Y.Doc();
  const votes = a.getMap<BoardVote>("votes");
  toggleVote(votes, "nota", "a");
  toggleVote(b.getMap<BoardVote>("votes"), "nota", "A");
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  toggleVote(votes, "nota", "b");
  assert.equal(votes.size, 3);
  assert.deepEqual(tallyVotes(votes.values(), "a").get("nota"), {
    count: 2,
    mine: true,
  });
  toggleVote(votes, "nota", "a");
  assert.equal(votes.size, 1);
  assert.deepEqual(tallyVotes(votes.values(), "a").get("nota"), {
    count: 1,
    mine: false,
  });
  a.destroy();
  b.destroy();
});

test("a apuração respeita a área atual e resolve empates pela ordem visual", () => {
  const cards = [
    { id: "a", x: 400, y: 10 },
    { id: "b", x: 1, y: 10 },
    { id: "c", x: 1, y: 100 },
  ];
  const votes = tallyVotes(
    ["a", "c", "removido"].map((cardId) => ({ cardId, memberId: "p" })),
  );
  assert.deepEqual(
    voteRows(cards, votes, false).map((r) => r.card.id),
    ["b", "a", "c"],
  );
  assert.deepEqual(
    voteRows(cards, votes, true).map((r) => r.card.id),
    ["a", "c", "b"],
  );
  assert.deepEqual(
    voteRows(cards.slice(1), votes, true).map((r) => r.count),
    [1, 0],
  );
});

test("a revisão da área inclui 12 prioridades, sem transferir pessoas ou conteúdo das páginas", () => {
  const doc = new Y.Doc();
  doc.getMap("frames").set("area", "Decisões");
  for (let n = 0; n < 15; n++) {
    const id = String(n);
    const card = new Y.Map();
    doc.getMap("cards").set(id, card);
    card.set("x", n * 10);
    card.set("y", 30);
    card.set("frameId", n === 0 ? "outra" : "area");
    if (n === 1) card.set("pageId", "roteiro");
    else card.set("body", new Y.Text("Nota " + id));
    doc.getMap("votes").set(id, { cardId: id, memberId: "privado" });
  }
  const report = voteReport(doc, "area");
  assert.equal(report.total, 14);
  assert.equal(report.items.length, 12);
  assert.deepEqual(report.items[0], {
    id: "1",
    pageId: "roteiro",
    count: 1,
    body: "",
  });
  assert.equal(report.items.at(-1)?.body, "Nota 12");
  assert.equal(JSON.stringify(report).includes("privado"), false);
  doc.destroy();
});
