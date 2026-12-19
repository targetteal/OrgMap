import {
  validCursor,
  type AgentCursor,
} from "../modules/collaboration/agent-port.js";
import type {
  AgentPort,
  AgentBinding,
  AgentJob,
  AgentResult,
} from "../modules/collaboration/agent-port.js";

export type Gateway = {
  tenantId: string;
  ownerId: string;
  // The caller owns credentials and a fixed, trusted base URL.
  request: (
    path: string,
    options: { method: "GET" | "POST"; body?: unknown; signal: AbortSignal },
  ) => Promise<Response>;
};
export type Permissions = {
  // Must resolve a dedicated remote conversation for this user's explicit command.
  // Returns null for disabled plugins, DMs, removed membership or changed revision.
  authorize: (job: AgentJob) => Promise<AgentBinding | null>;
  gateway: (binding: AgentBinding) => Gateway;
};
export type {
  AgentPort,
  AgentBinding,
  AgentJob,
  AgentResult,
} from "../modules/collaboration/agent-port.js";

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && uuid.test(v);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const list = (value: unknown) =>
  Array.isArray(value) ? value.filter(record) : [];
const uncertain: AgentResult = { kind: "uncertain" };
const denied: AgentResult = { kind: "denied" };
async function payload(response: Response, code: number) {
  if (response.status !== code || response.redirected)
    throw new Error("gateway");
  const result: unknown = await response.json();
  if (!record(result)) throw new Error("invalid envelope");
  return result;
}
export function orgAgentsPort(permissions: Permissions): AgentPort {
  return {
    async run(input, signal, resume) {
      const job = Object.freeze({
        organizationId: input.organizationId,
        memberId: input.memberId,
        roomId: input.roomId,
        source: input.source,
        revision: input.revision,
        commandId: input.commandId,
        agentId: input.agentId,
        instruction: input.instruction,
      });
      if (
        signal.aborted ||
        !["channel", "page"].includes(job.source) ||
        typeof job.instruction !== "string" ||
        !job.instruction.trim() ||
        job.instruction.length > 6000 ||
        typeof job.revision !== "string" ||
        !job.revision.trim() ||
        job.revision.length > 256 ||
        typeof job.agentId !== "string" ||
        !job.agentId.trim() ||
        job.agentId.length > 80 ||
        ![job.organizationId, job.memberId, job.roomId, job.commandId].every(
          isId,
        )
      )
        return denied;
      try {
        const initial = await permissions.authorize(job);
        if (!initial) return denied;
        const binding = Object.freeze({ ...initial });
        const {
          organizationId,
          memberId,
          roomId,
          agentId,
          tenantId,
          ownerId,
          channelId,
          botId,
          projectId,
        } = binding;
        if (
          organizationId !== job.organizationId ||
          roomId !== job.roomId ||
          memberId !== job.memberId ||
          agentId !== job.agentId ||
          ![tenantId, ownerId, projectId, channelId, botId].every(isId)
        )
          return denied;
        const api = permissions.gateway(binding);
        if (api.tenantId !== tenantId || api.ownerId !== ownerId) return denied;
        const valid = async () => {
          const next = await permissions.authorize(job);
          return (
            !!next &&
            !signal.aborted &&
            (Object.keys(binding) as (keyof AgentBinding)[]).every(
              (k) => binding[k] === next[k],
            )
          );
        };
        const base = "/api/persistent-channels/" + channelId;
        const get = async (path: string) =>
          payload(await api.request(path, { method: "GET", signal }), 200);
        const channel = await get(base);
        if (
          channel.id !== channelId ||
          channel.state !== "active" ||
          channel.project_id !== projectId ||
          channel.kind !== "project_subchannel" ||
          !Array.isArray(channel.member_bot_ids) ||
          channel.member_bot_ids.length !== 1 ||
          channel.member_bot_ids[0] !== botId ||
          !(await valid())
        )
          return denied;
        const match = (messageId: string) => (r: Record<string, unknown>) =>
          r.cause_message_id === messageId &&
          r.target_bot_id === botId &&
          r.kind === "dispatch" &&
          r.origin_kind === "channel" &&
          r.parent_job_id === null &&
          r.source_bot_id === null;
        let checkpoint: AgentCursor;
        if (resume) {
          if (
            !validCursor(resume, job.commandId, resume.receiptId) ||
            resume.channelId !== channelId
          )
            return uncertain;
          checkpoint = resume;
        } else {
          const sent = await payload(
            await api.request(base + "/messages", {
              method: "POST",
              signal,
              body: {
                content: job.instruction.trim(),
                mention_bot_ids: [botId],
                skill_ids: [],
                idempotency_key: job.commandId,
              },
            }),
            201,
          );
          if (!(await valid())) return denied;
          const msg = sent.message;
          if (
            !record(msg) ||
            !isId(msg.id) ||
            msg.channel_id !== channelId ||
            msg.actor_kind !== "human" ||
            msg.actor_id !== ownerId ||
            msg.body !== job.instruction.trim() ||
            !Number.isSafeInteger(msg.position)
          )
            return uncertain;
          if (
            ["blocked", "needs_recipient", "invalid_mentions"].includes(
              String(msg.routing),
            )
          )
            return { kind: "blocked" };
          if (msg.routing !== "queued") return uncertain;
          const receipts = list(sent.receipts).filter(match(msg.id));
          if (
            receipts.length !== 1 ||
            !isId(receipts[0].id) ||
            !isId(receipts[0].topic_id) ||
            !isId(receipts[0].thread_id)
          )
            return uncertain;

          checkpoint = {
            commandId: job.commandId,
            channelId,
            receiptId: receipts[0].id,
            messageId: msg.id,
            threadId: receipts[0].thread_id,
            topicId: receipts[0].topic_id,
            position: Number(msg.position),
            after: Number(msg.position) - 1,
          };
          if (!validCursor(checkpoint, job.commandId, checkpoint.receiptId))
            return uncertain;
        }
        const { receiptId, messageId, position, topicId, threadId } =
          checkpoint;
        const pending = (after: number): AgentResult => ({
          kind: "pending",
          receiptId,
          cursor: { ...checkpoint, after },
        });
        // Persist admission before doing any history I/O. A failed first read
        // can then be resumed without a second POST.
        if (!resume) return pending(checkpoint.after);
        let completedReceipt = false;
        // Confirm the receipt on its original page before resuming downstream.
        let after = position - 1;
        for (let page = 0; page < 4; page++) {
          if (!(await valid())) return denied;
          const history = await get(
            base + "/messages?after=" + after + "&limit=50",
          );
          const rows = list(history.messages);
          const matchingReceipts = list(history.receipts).filter(
            (r) => r.id === receiptId,
          );
          if (matchingReceipts.length > 1) return uncertain;
          const receipt = matchingReceipts[0];
          if (
            receipt &&
            (!match(messageId)(receipt) ||
              receipt.topic_id !== topicId ||
              receipt.thread_id !== threadId)
          )
            return uncertain;
          if (receipt) {
            switch (receipt.status) {
              case "failed":
              case "cancelled":
              case "waiting_for_input":
              case "uncertain":
                return { kind: receipt.status };
              case "completed":
                completedReceipt = true;
                break;
              case "queued":
              case "running":
                return pending(checkpoint.after);
              default:
                return uncertain;
            }
          }
          const reply = rows.find(
            (r) =>
              r.actor_kind === "bot" &&
              r.actor_id === botId &&
              r.channel_id === channelId &&
              r.receipt_id === receiptId &&
              r.cause_message_id === messageId &&
              r.routing === "delivered",
          );
          if (reply) {
            if (
              !completedReceipt ||
              !isId(reply.id) ||
              !Number.isSafeInteger(reply.position) ||
              Number(reply.position) <= Math.max(position, after) ||
              typeof reply.body !== "string" ||
              !reply.body.trim() ||
              reply.body.length > 6000
            )
              return uncertain;
            if (!(await valid())) return denied;
            return {
              kind: "proposal",
              text: reply.body,
              revision: job.revision,
              receiptId,
              commandId: job.commandId,
            };
          }

          if (!completedReceipt) return pending(checkpoint.after);
          if (!rows.length)
            return history.has_more === true
              ? uncertain
              : pending(Math.max(checkpoint.after, after));
          let last = after;
          for (const row of rows) {
            if (
              row.channel_id !== channelId ||
              typeof row.position !== "number" ||
              !Number.isSafeInteger(row.position) ||
              row.position <= last
            )
              return uncertain;
            last = row.position;
          }
          after = Math.max(last, checkpoint.after);
          if (history.has_more !== true) break;
        }
        return pending(after);
      } catch {
        return uncertain;
      }
    },
  };
}
