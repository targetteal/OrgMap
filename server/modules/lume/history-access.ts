import { Failure, fail } from "../../src/core.js";
import type { SavedTurn } from "./history.js";

type Ref = { kind: string; id: string };
type TurnRefs = {
  selection?: string;
  sources?: { id: string }[];
  draft?: {
    roleId: string;
    circleId: string;
    proposalId?: string;
    tensionId?: string;
    tension?: { id?: string };
  };
  tensionDraft?: { circleId: string };
  contributionDraft?: { meetingId: string };
};

function references(message: SavedTurn): Ref[] {
  const refs = [...(message.links ?? [])];
  if (message.record) refs.push(message.record);
  const { selection, sources, draft, tensionDraft, contributionDraft } =
    message as TurnRefs;
  if (selection) refs.push({ kind: "card", id: selection });
  for (const source of sources ?? [])
    refs.push({ kind: "card", id: source.id });
  if (draft) {
    // roleId is an existing card (parent circle when creating a new entity).
    // A proposed target may not yet exist in the current structure.
    refs.push(
      { kind: "card", id: draft.roleId },
      { kind: "card", id: draft.circleId },
    );
    if (draft.proposalId) refs.push({ kind: "proposal", id: draft.proposalId });
    for (const id of [draft.tension?.id, draft.tensionId])
      if (id) refs.push({ kind: "tension", id });
  }
  if (tensionDraft) refs.push({ kind: "card", id: tensionDraft.circleId });
  // Meeting contributions rely on the readable panel, not private proposal access.
  if (contributionDraft)
    refs.push({ kind: "meeting", id: contributionDraft.meetingId });
  return refs;
}

// One checker per authenticated request. Never reuse visibility between sessions.
export function historyReader(
  cards: () => Promise<Set<string>>,
  lookup: (ref: Ref) => Promise<boolean>,
) {
  let ids: Promise<Set<string>> | undefined;
  const visible = new Map<string, boolean>();
  return async (message: SavedTurn): Promise<SavedTurn> => {
    for (const ref of references(message)) {
      const key = ref.kind + ":" + ref.id;
      if (!visible.has(key)) {
        try {
          const readable =
            !!ref.id &&
            (ref.kind === "card"
              ? (await (ids ??= cards())).has(ref.id)
              : await lookup(ref));
          visible.set(key, readable);
        } catch (e) {
          if (e instanceof Failure && [403, 404].includes(e.status))
            visible.set(key, false);
          else throw e;
        }
      }
      if (!visible.get(key))
        return {
          at: message.at,
          question: "Fonte indisponível",
          answer: "Seu acesso a esta fonte mudou.",
          done: true,
          context: "Histórico",
          hidden: true,
        };
    }
    return message;
  };
}

// The local instance uses a single process. The lease includes version read,
// provider streaming and history persistence, including premature disconnection.
export class TurnReservations {
  private busy = new Set<string>();
  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (this.busy.has(key)) return fail(409, "STATE_CONFLICT");
    this.busy.add(key);
    try {
      return await work();
    } finally {
      this.busy.delete(key);
    }
  }
}
