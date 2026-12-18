import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accountText,
  requestedReview,
  safeAnswer,
} from "../../server/modules/lume/delivery.js";
import { contribution, type Meeting } from "../../server/modules/lume/agent.js";

test("relato explícito da pessoa não incorpora outro dano da proposta", () => {
  const original =
    "Em Redação, preciso respeitar o embargo até a autorização da fonte.";
  const question = "Prepare uma prévia da minha objeção. " + original;
  assert.equal(
    accountText(
      question,
      "objection",
      original + " Há também um telefone pessoal.",
    ),
    original,
  );
  assert.equal(requestedReview(question, "OBJECT"), "prepararContribuicao");
  assert.equal(requestedReview(question, "CLARIFY"), undefined);
  assert.equal(
    requestedReview("Não prepare a objeção. " + original, "OBJECT"),
    undefined,
  );
  assert.equal(accountText(question, "resolve", "Resultado"), "Resultado");
});
test("o texto do modelo não substitui uma prévia validada nem expõe argumentos", () => {
  for (const raw of [
    '{"roleId":"x"}',
    "Preparei sua emenda.",
    "A prévia está pronta.",
    "Use prepararEmenda",
    "Aqui 4a58cca3-346d-48c3-bf8f-f181cbbe025e",
    "Já registrei a objeção.",
  ])
    assert.equal(safeAnswer(raw), undefined);
  assert.equal(
    safeAnswer("Qual situação ocorreu? {}"),
    "Qual situação ocorreu?",
  );
  assert.equal(
    safeAnswer("A reunião registrou a revisão 2."),
    "A reunião registrou a revisão 2.",
  );
});
test("alvo de integração exige condução e objeção ainda pendente", () => {
  const meeting = {
    meetingId: "m",
    proposalId: "p",
    revision: 2,
    role: "FACILITATOR",
    stage: "INTEGRATE",
    objections: [
      { id: "a", resolved: true },
      { id: "b", resolved: false },
    ],
  } as Meeting;
  assert.equal(contribution(meeting, "resolve", "integrada", "a"), undefined);
  assert.equal(
    contribution(meeting, "resolve", "integrada", "b")?.objectionId,
    "b",
  );
  assert.equal(
    contribution({ ...meeting!, role: "MEMBER" }, "resolve", "integrada", "b"),
    undefined,
  );
  assert.equal(
    contribution(
      { ...meeting!, role: "OBSERVER", stage: "REACT" },
      "reaction",
      "texto",
    ),
    undefined,
  );
  assert.equal(contribution(meeting, "objection", "texto"), undefined);
});
