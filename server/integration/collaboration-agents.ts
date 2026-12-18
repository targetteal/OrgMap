import { digest } from "../src/core.js";
import type {
  AgentDirectory,
  AgentScope,
} from "../modules/collaboration/agent-directory.js";
import { orgAgentsPort, type AgentBinding } from "./org-agents.js";
import {
  orgAgentsHttpGateway,
  type OrgAgentsHttpOptions,
} from "./org-agents-http.js";

// Host-only registration. Do not supply a registration for the normal shared
// OrgAgents mailbox, which can add prior turns and schedule memory writes.
export type IsolatedAgent = {
  binding: AgentBinding;
  source: AgentScope["source"];
  label: string;
  description: string;
  connection: Omit<OrgAgentsHttpOptions, "tenantId" | "ownerId">;
  verifyIsolation: (binding: AgentBinding) => boolean;
};
export type AgentRegistrations = (
  scope: AgentScope,
) => readonly IsolatedAgent[];
export function agentDirectory(lookup: AgentRegistrations): AgentDirectory {
  return (scope) => {
    const registrations = lookup(Object.freeze({ ...scope }));
    return registrations.flatMap((r) => {
      const b = Object.freeze({ ...r.binding });
      if (
        scope.organizationId !== b.organizationId ||
        scope.roomId !== b.roomId ||
        scope.memberId !== b.memberId ||
        scope.source !== r.source ||
        !/^oa_[a-z0-9_-]{1,61}$/.test(b.agentId) ||
        !r.verifyIsolation(b) ||
        registrations.filter((t) => t.binding.agentId === b.agentId).length !==
          1
      )
        return [];
      const gateway = orgAgentsHttpGateway({
        ...r.connection,
        tenantId: b.tenantId,
        ownerId: b.ownerId,
      });
      const bindingHash = digest(
        JSON.stringify([
          new URL(r.connection.origin).origin,
          b.organizationId,
          b.roomId,
          b.memberId,
          r.source,
          b.agentId,
          b.tenantId,
          b.ownerId,
          b.projectId,
          b.channelId,
          b.botId,
          r.label,
        ]),
      );
      return [
        {
          bindingHash,
          profile: {
            id: b.agentId,
            label: r.label,
            description: r.description,
            provider: "org-agents" as const,
          },
          port: (isCurrent) =>
            orgAgentsPort({
              gateway: () => gateway,
              authorize: async () =>
                (await isCurrent()) && r.verifyIsolation(b) ? b : null,
            }),
        },
      ];
    });
  };
}
