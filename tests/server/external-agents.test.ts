import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  withExternalBots,
  type BotInstallation,
} from "../../server/integration/external-agents.js";

const scope = {
  organizationId: randomUUID(),
  memberId: randomUUID(),
  roomId: randomUUID(),
  source: "page" as const,
};
const job = {
  ...scope,
  agentId: "bot_voice",
  commandId: randomUUID(),
  revision: "current",
  instruction: "Proponha uma pergunta",
};
const bot: BotInstallation = {
  ...scope,
  id: job.agentId,
  installationId: randomUUID(),
  label: "Voz",
  description: "Perguntas",
  respond: async ({ commandId }) => ({ commandId, text: "Qual é a tensão?" }),
};
const directory = (...bots: BotInstallation[]) =>
  withExternalBots(
    () => [],
    () => bots,
  )(scope);
test("external directory binds scopes and rejects ambiguous identities", () => {
  for (const field of ["organizationId", "memberId", "roomId", "source"]) {
    assert.equal(directory({ ...bot, [field]: randomUUID() }).length, 0);
  }
  assert.equal(directory(bot, bot).length, 0);
  assert.equal(directory({ ...bot, id: "oa_voice" }).length, 0);
  assert.notEqual(
    directory(bot)[0].bindingHash,
    directory({ ...bot, installationId: randomUUID() })[0].bindingHash,
  );
});
test("external bot responses must match the request and survive reauthorization", async () => {
  const signal = new AbortController().signal;
  const run = (respond: BotInstallation["respond"], check = async () => true) =>
    directory({ ...bot, respond })[0]
      .port(check)
      .run(job, signal);
  assert.deepEqual(
    await run(async () => ({ commandId: randomUUID(), text: "Outro pedido" })),
    { kind: "uncertain" },
  );
  assert.deepEqual(
    await run(async ({ commandId }) => ({ commandId, text: " ".repeat(200) })),
    { kind: "blocked" },
  );
  let allowed = true;
  assert.deepEqual(
    await run(
      async ({ commandId }) => {
        allowed = false;
        return { commandId, text: "Revogado" };
      },
      async () => allowed,
    ),
    { kind: "denied" },
  );
});
