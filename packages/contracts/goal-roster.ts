export type GoalSource = {
  kind: "UNIT" | "POSITION" | "CIRCLE" | "ROLE";
  id: string;
  name: string;
  parentId: string | null;
  people: { id: string; name: string }[];
};
export type GoalSelection = Pick<GoalSource, "kind" | "id"> & {
  duty: "NEGOTIATE" | "REVIEW";
  memberIds: string[];
};
export type ResolvedGoalSelection = GoalSelection & { name: string };
export type GoalRoster = {
  participantIds: string[];
  reviewerIds: string[];
  selections: ResolvedGoalSelection[];
};
export type GoalRosterInput = Omit<GoalRoster, "selections"> & { selections: GoalSelection[] };

export function rosterMembers(input: GoalRosterInput, coordinator: string) {
  const reviewerIds = [...new Set([...input.reviewerIds,
    ...input.selections.flatMap(s => s.duty === "REVIEW" ? s.memberIds : [])])];
  const participantIds = [...new Set([coordinator, ...input.participantIds, ...reviewerIds,
    ...input.selections.flatMap(s => s.memberIds)])];
  return { reviewerIds, participantIds };
}

export function currentSelections(input: GoalSelection[], sources: GoalSource[]): ResolvedGoalSelection[] {
  const rows = new Map(sources.map(s => [s.kind + s.id, s]));
  return input.map(s => {
    const source = rows.get(s.kind + s.id);
    return {
      id: s.id, kind: s.kind, duty: s.duty, name: source?.name ?? "Referência indisponível",
      memberIds: [...new Set(source?.people.map(p => p.id) ?? [])].sort(),
    };
  });
}

export function sameOccupants(expected: GoalSelection[], current: GoalSelection[]) {
  return expected.length === current.length && expected.every((s, i) => {
    const t = current[i];
    return s.kind === t.kind && s.id === t.id && s.duty === t.duty &&
      s.memberIds.length === t.memberIds.length &&
      [...s.memberIds].sort().every((id, index) => id === t.memberIds[index]);
  });
}
