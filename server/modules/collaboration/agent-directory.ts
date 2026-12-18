import { digest } from "../../src/core.js";
import type { AgentProfile } from "../../../packages/contracts/agent-jobs.js";
import type { AgentJob, AgentPort } from "./agent-port.js";
export type AgentScope = Pick<
  AgentJob,
  "organizationId" | "memberId" | "roomId" | "source"
>;
export type AgentTarget = {
  profile: AgentProfile;
  bindingHash: string;
  port: (isCurrent: () => Promise<boolean>) => AgentPort;
};
// A lookup must be local. No outbound I/O is allowed under the tenant lock.
export type AgentDirectory = (scope: AgentScope) => AgentTarget[];

export function checklist(text: string) {
  const tasks = new Set<string>();
  for (const line of text.split(/[\n;]+/)) {
    const task = line
      .replace(/^\s*(?:[-*•]|\d+[.)])?\s*(?:\[[ xX]\])?\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (task) tasks.add(task);
  }
  return Array.from(tasks, (t) => "☐ " + t).join("\n");
}
const local: AgentTarget = {
  profile: {
    id: "checklist",
    label: "Checklist",
    description:
      "Transforma linhas ou trechos separados por ponto e vírgula em tarefas sem repetições.",
    provider: "local",
  },
  bindingHash: digest("orgmap:checklist:v1"),
  port: (isCurrent) => ({
    async run(job, signal) {
      const result = checklist(job.instruction);
      if (!result || result.length > 6000 || result.split("\n").length > 120)
        return { kind: "blocked" };
      if (signal.aborted || !(await isCurrent())) return { kind: "denied" };
      return {
        kind: "proposal",
        receiptId: job.commandId,
        commandId: job.commandId,
        text: result,
        revision: job.revision,
      };
    },
  }),
};
export function targets(scope: AgentScope, directory?: AgentDirectory) {
  const all = [local];
  for (const entry of directory?.(scope) ?? []) {
    const p = entry.profile;
    if (
      !(
        (p.provider === "org-agents" && /^oa_[a-z0-9_-]{1,61}$/.test(p.id)) ||
        (p.provider === "external" && /^bot_[a-z0-9_-]{1,60}$/.test(p.id))
      ) ||
      !p.label.trim() ||
      p.label.length > 120 ||
      !/^([a-f0-9]{64})$/.test(entry.bindingHash)
    )
      continue;
    if (all.some((t) => t.profile.id === p.id)) continue;
    all.push(entry);
  }
  return all;
}
