// Only server code can supply a binding. No host, credential, context or
// destination can come from message text or a client request.
export type AgentJob = Readonly<{
  organizationId: string;
  memberId: string;
  roomId: string;
  source: "channel" | "page";
  revision: string;
  commandId: string;
  agentId: string;
  instruction: string;
}>;
export type AgentBinding = Readonly<{
  organizationId: string;
  memberId: string;
  roomId: string;
  agentId: string;
  tenantId: string;
  ownerId: string;
  projectId: string;
  channelId: string;
  botId: string;
}>;
// Server-only. A checkpoint never includes a credential, instruction or response.
export type AgentCursor = Readonly<{
  commandId: string;
  channelId: string;
  receiptId: string;
  messageId: string;
  threadId: string;
  topicId: string;
  position: number;
  after: number;
}>;
export function validCursor(
  cursor: AgentCursor,
  commandId: string,
  receiptId: string | null,
) {
  return (
    cursor.commandId === commandId &&
    cursor.receiptId === receiptId &&
    [
      cursor.channelId,
      cursor.messageId,
      cursor.receiptId,
      cursor.threadId,
      cursor.topicId,
    ].every(
      (id) =>
        typeof id === "string" &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id),
    ) &&
    Number.isSafeInteger(cursor.position) &&
    cursor.position >= 1 &&
    Number.isSafeInteger(cursor.after) &&
    cursor.after >= cursor.position - 1
  );
}
export type AgentResult =
  | {
      kind:
        | "denied"
        | "blocked"
        | "failed"
        | "cancelled"
        | "uncertain"
        | "waiting_for_input";
    }
  | { kind: "pending"; receiptId: string; cursor: AgentCursor }
  | {
      kind: "proposal";
      receiptId: string;
      text: string;
      revision: string;
      commandId: string;
    };
export interface AgentPort {
  // A retry must carry the original commandId and identical content. Results
  // are never messages. A separate guarded write applies an approved result.
  run(
    job: AgentJob,
    signal: AbortSignal,
    cursor?: AgentCursor,
  ): Promise<AgentResult>;
}
