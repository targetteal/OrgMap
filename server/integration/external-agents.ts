import { digest } from "../src/core.js";
import type {
  AgentDirectory,
  AgentScope,
  AgentTarget,
} from "../modules/collaboration/agent-directory.js";

// Trusted adapters own credentials and deduplicate requests by commandId.
// Rotate installationId on reinstall, destination, credential or policy changes.
export type BotInstallation = Readonly<
  AgentScope & {
    installationId: string;
    id: string;
    label: string;
    description: string;
    respond: (
      request: Readonly<{ commandId: string; instruction: string }>,
      signal: AbortSignal,
    ) => Promise<{ commandId: string; text: string }>;
  }
>;
export type BotRegistry = (
  scope: Readonly<AgentScope>,
) => readonly BotInstallation[];

export function withExternalBots(
  native: AgentDirectory,
  registry: BotRegistry,
): AgentDirectory {
  return (scope) => {
    const entries = registry(Object.freeze({ ...scope }));
    const bots: AgentTarget[] = [];
    for (const entry of entries) {
      const {
        organizationId,
        memberId,
        roomId,
        source,
        id,
        installationId,
        label,
        description,
        respond,
      } = entry;
      if (
        organizationId !== scope.organizationId ||
        memberId !== scope.memberId ||
        roomId !== scope.roomId ||
        source !== scope.source ||
        !installationId.trim() ||
        !/^bot_[a-z0-9_-]{1,60}$/.test(id) ||
        entries.filter((e) => e.id === id).length !== 1
      )
        continue;
      bots.push({
        profile: { id, label, description, provider: "external" },
        bindingHash: digest(
          JSON.stringify([
            "external",
            organizationId,
            memberId,
            roomId,
            source,
            id,
            installationId,
            label,
            description,
          ]),
        ),
        port: (isCurrent) => ({
          async run(job, signal, cursor) {
            if (
              cursor ||
              job.agentId !== id ||
              job.organizationId !== organizationId ||
              job.memberId !== memberId ||
              job.roomId !== roomId ||
              job.source !== source ||
              !(await isCurrent()) ||
              signal.aborted
            )
              return { kind: "denied" };
            const { commandId, instruction, revision } = job;
            const answer = await respond(
              Object.freeze({ commandId, instruction }),
              signal,
            );
            if (signal.aborted || answer?.commandId !== commandId)
              return { kind: "uncertain" };
            if (!(await isCurrent())) return { kind: "denied" };
            if (
              typeof answer.text !== "string" ||
              !answer.text.trim() ||
              answer.text.length > 6000
            )
              return { kind: "blocked" };
            return {
              kind: "proposal",
              commandId,
              receiptId: commandId,
              text: answer.text,
              revision,
            };
          },
        }),
      });
    }
    return [...native(scope), ...bots];
  };
}
