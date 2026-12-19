import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { orgAgentsPort, type AgentPort } from "./org-agents.js";
const identity = {
  organizationId: id(),
  roomId: id(),
  memberId: id(),
  agentId: "pesquisa",
};
const job = {
  ...identity,
  commandId: id(),
  revision: "v1",
  source: "channel" as const,
  instruction: "Organize as perguntas",
};
const binding = {
  ...identity,
  tenantId: id(),
  ownerId: id(),
  projectId: id(),
  channelId: id(),
  botId: id(),
};
const channel = {
  id: binding.channelId,
  project_id: binding.projectId,
  kind: "project_subchannel",
  member_bot_ids: [binding.botId],
  state: "active",
};
const sent = {
  channel_id: channel.id,
  actor_kind: "human",
  actor_id: binding.ownerId,
  id: id(),
  position: 10,
  routing: "queued",
  body: job.instruction,
};
const receipt = {
  id: id(),
  kind: "dispatch",
  parent_job_id: null,
  source_bot_id: null,
  topic_id: id(),
  thread_id: id(),
  target_bot_id: binding.botId,
  cause_message_id: sent.id,
  origin_kind: "channel",
  status: "completed",
};
const reply = {
  id: id(),
  channel_id: channel.id,
  actor_kind: "bot",
  actor_id: binding.botId,
  cause_message_id: sent.id,
  receipt_id: receipt.id,
  routing: "delivered",
  body: "Perguntas da oficina",
  position: 11,
};
const signal = new AbortController().signal;
function fixture(
  opts: {
    revoke?: number;
    status?: string;
    other?: boolean;
    extra?: boolean;
    rejected?: boolean;
    lost?: boolean;
    wrongOwner?: boolean;
    foreign?: boolean;
  } = {},
) {
  let checks = 0;
  const bodies: unknown[] = [];
  const port = orgAgentsPort({
    authorize: async () => (++checks === (opts.revoke ?? -1) ? null : binding),
    gateway: () => ({
      tenantId: binding.tenantId,
      ownerId: opts.wrongOwner ? id() : binding.ownerId,
      request: async (path, req) => {
        assert(path.startsWith("/api/persistent-channels/" + channel.id));
        if (req.method === "POST") {
          bodies.push(req.body);
          if (opts.lost && bodies.length === 1)
            throw new Error("lost response");
          return Response.json(
            {
              message: opts.rejected ? { ...sent, routing: "blocked" } : sent,
              receipts: [receipt],
            },
            { status: 201 },
          );
        }
        if (path.endsWith(channel.id))
          return Response.json(
            opts.extra
              ? { ...channel, member_bot_ids: [binding.botId, id()] }
              : channel,
          );
        const messages = opts.other
          ? [{ ...reply, receipt_id: id() }]
          : opts.foreign
            ? [{ ...reply, actor_id: id() }]
            : [sent, reply];
        return Response.json({
          messages,
          receipts: [{ ...receipt, status: opts.status ?? "completed" }],
          has_more: false,
        });
      },
    }),
  });
  return { port, bodies };
}
async function advance(port: AgentPort) {
  const admission = await port.run(job, signal);
  if (admission.kind !== "pending") return admission;
  return port.run(job, signal, admission.cursor);
}
test("uma resposta perdida repete apenas o comando explícito com a mesma chave", async () => {
  const { port, bodies } = fixture({ lost: true });
  assert.equal((await advance(port)).kind, "uncertain");
  assert.deepEqual(await advance(port), {
    kind: "proposal",
    text: reply.body,
    receiptId: receipt.id,
    revision: job.revision,
    commandId: job.commandId,
  });
  assert.deepEqual(bodies[0], bodies[1]);
  assert.deepEqual(bodies[0], {
    content: job.instruction,
    idempotency_key: job.commandId,
    mention_bot_ids: [binding.botId],
    skill_ids: [],
  });
});
test("nenhuma admissão, falha ou resposta de outro bot conta como entrega", async () => {
  for (const status of [
    "queued",
    "running",
    "failed",
    "cancelled",
    "waiting_for_input",
    "uncertain",
  ]) {
    assert.equal(
      (await advance(fixture({ status }).port)).kind,
      ["queued", "running"].includes(status) ? "pending" : status,
    );
  }
  assert.equal(
    (await fixture({ rejected: true }).port.run(job, signal)).kind,
    "blocked",
  );
  for (const opts of [{ other: true }, { foreign: true }])
    assert.equal((await advance(fixture(opts).port)).kind, "pending");
});
test("revogação bloqueia envio ou entrega e o destino é fixado no servidor", async () => {
  for (const opts of [
    { wrongOwner: true },
    { extra: true },
    { revoke: 1 },
    { revoke: 2 },
    { revoke: 3 },
    { revoke: 4 },
  ]) {
    const { port, bodies } = fixture(opts);
    assert.equal((await advance(port)).kind, "denied");
    assert.equal(bodies.length, (opts.revoke ?? 0) > 2 ? 1 : 0);
  }
  assert.equal(
    (await fixture().port.run({ ...job, roomId: id() }, signal)).kind,
    "denied",
  );
});
