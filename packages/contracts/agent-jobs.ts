export type AgentProfile = {
  id: string;
  label: string;
  description: string;
  installationId?: string;
  channelGrant?: { id: string; sharedBy: string; canWithdraw: boolean };
  provider: "local" | "org-agents" | "external";
};
export type AgentStatus =
  | "queued"
  | "running"
  | "pending"
  | "proposal"
  | "denied"
  | "blocked"
  | "failed"
  | "cancelled"
  | "uncertain"
  | "waiting_for_input"
  | "expired"
  | "applied";
export type AgentRequest = {
  id: string;
  agentId: string;
  status: AgentStatus;
  instruction: string;
  proposal?: string;
  createdAt: string;
  expiresAt: string;
};
export type AgentInbox = { agents: AgentProfile[]; jobs: AgentRequest[] };

// The reviewer and the Yjs writer must agree on exactly which blocks will be appended.
export function proposalLines(value: string, tasks: boolean) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (tasks ? line.replace(/^☐\s*/, "") : line));
}
