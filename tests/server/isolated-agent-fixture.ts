import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import type { AgentRegistrations } from "../../server/integration/collaboration-agents.js";
export function isolatedAgentFixture() {
  const tenantId = uuid(),
    ownerId = uuid(),
    botId = uuid(),
    projectId = uuid(),
    receipt = uuid(),
    topic = uuid(),
    thread = uuid(),
    cause = uuid();
  let channelId = uuid();
  let deliver: () => void = () => {};
  let entered: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  const sent: string[] = [];
  let isolated = true,
    firstPage = true,
    failRead = true;
  const directory: AgentRegistrations = (scope) => [
    {
      binding: {
        ...scope,
        agentId: "oa_facilita",
        tenantId,
        ownerId,
        botId,
        projectId,
        channelId,
      },
      label: "Facilita",
      description: "Sintético",
      source: scope.source,
      verifyIsolation: () => isolated,
      connection: {
        origin: "https://local.invalid",
        token: async () => "test",
        fetch: async (url, req) => {
          const path = new URL(String(url)).pathname;
          const receiptData = {
            id: receipt,
            thread_id: thread,
            topic_id: topic,
            source_bot_id: null,
            cause_message_id: cause,
            target_bot_id: botId,
            kind: "dispatch",
            origin_kind: "channel",
            parent_job_id: null,
            status: "completed",
          };
          if (path.endsWith(channelId))
            return Response.json({
              id: channelId,
              state: "active",
              project_id: projectId,
              kind: "project_subchannel",
              member_bot_ids: [botId],
            });
          if (req?.method === "POST") {
            const command = JSON.parse(String(req.body));
            sent.push(command.content);
            assert.deepEqual(Object.keys(command).sort(), [
              "content",
              "idempotency_key",
              "mention_bot_ids",
              "skill_ids",
            ]);
            entered();
            await gate;
            return Response.json(
              {
                message: {
                  channel_id: channelId,
                  actor_kind: "human",
                  actor_id: ownerId,
                  id: cause,
                  position: 1,
                  routing: "queued",
                  body: command.content,
                },
                receipts: [receiptData],
              },
              { status: 201 },
            );
          }
          if (failRead) {
            failRead = false;
            throw new Error("synthetic first history timeout");
          }
          if (firstPage) {
            firstPage = false;
            return Response.json({
              messages: [],
              receipts: [{ ...receiptData, status: "running" }],
              has_more: false,
            });
          }
          return Response.json({
            messages: [
              {
                id: uuid(),
                channel_id: channelId,
                actor_kind: "bot",
                actor_id: botId,
                position: 2,
                cause_message_id: cause,
                receipt_id: receipt,
                routing: "delivered",
                body: "Perguntas da oficina",
              },
            ],
            receipts: [receiptData],
            has_more: false,
          });
        },
      },
    },
  ];
  return {
    directory,
    ready,
    sent,
    release: () => deliver(),
    rotate: () => {
      channelId = uuid();
    },
    revoke: () => {
      isolated = false;
    },
  };
}
