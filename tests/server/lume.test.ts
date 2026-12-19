import assert from "node:assert/strict";
import test from "node:test";
import {
  canNavigate,
  preview,
  type Snapshot,
} from "../../server/modules/lume/agent.js";

test("Lume exige controle e pedido afirmativo no turno atual", () => {
  assert.equal(canNavigate("Abra Redação", false), false);
  for (const q of [
    "Não abra Redação",
    "Quem energiza Design?",
    "Responda sem abrir a ficha",
    "Só me diga como abrir o papel",
  ])
    assert.equal(canNavigate(q, true), false);
  assert.equal(
    canNavigate("Abra Redação e aponte a segunda responsabilidade", true),
    true,
  );
});
const snapshot: Snapshot = {
  org: "Oficina",
  person: "Ana",
  mine: [],
  access: "OWNER",
  method: "O2 · reunião",
  participant: ["C"],
  scope: "s",
  cards: [
    {
      id: "R",
      name: "Redação",
      kind: "ROLE",
      circleId: "C",
      circle: "Comunicação",
      purpose: "",
      holders: [],
      version: 7,
      responsibilities: [{ id: "I", text: "Sinalizar o fim da revisão." }],
      artifacts: [],
    },
  ],
  tensions: [
    {
      id: "T",
      circleId: "C",
      title: "Duas versões",
      description: "Havia dois textos finais.",
    },
  ],
};
const input = {
  roleId: "R",
  responsibilityId: "I",
  title: "Identificar o texto",
  after: "Indicar o link na tarefa.",
  episode: "Texto sugerido",
  tensionId: "T",
};
test("prévia usa relato, item e revisão do OrgMap sem alterar a ficha", () => {
  const original = structuredClone(snapshot);
  const result = preview(snapshot, input);
  assert.equal(result?.episode, snapshot.tensions[0].description);
  assert.equal(result?.version, 7);
  assert.equal(result?.before, snapshot.cards[0].responsibilities[0].text);
  assert.deepEqual(result?.tension, { id: "T" });
  assert.deepEqual(snapshot, original);
});
test("owner não substitui participação, vínculo da tensão ou método confirmado", () => {
  for (const change of [
    { participant: [] },
    { method: "sem método" },
    { tensions: [] },
    { tensions: [{ ...snapshot.tensions[0], circleId: "outro" }] },
  ])
    assert.equal(preview({ ...snapshot, ...change }, input), undefined);
  assert.equal(
    preview(snapshot, { ...input, responsibilityId: "outro" }),
    undefined,
  );
});
