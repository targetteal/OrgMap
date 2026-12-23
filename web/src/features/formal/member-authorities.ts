type Reference = {
  id: string;
  parentId: string | null;
  kind: "ROLE" | "POSITION" | "UNIT" | "CIRCLE";
  people: { id: string }[];
};
type Policy = {
  scopeId: string | null;
  kind: "LINK" | "AUTHORITY";
  startsOn: string | null;
  endsOn: string | null;
  subject: string;
};

export function memberAuthorities<T extends Policy>(
  memberId: string, circleIds: string[], refs: Reference[], rules: T[], today: string,
) {
  const scopes = new Set(circleIds);
  for (const ref of refs) {
    if (!ref.people.some(person => person.id === memberId)) continue;
    scopes.add(ref.id);
    // A position places the member in the unit, even when someone else heads it.
    // Higher groups do not automatically extend their local rules downstream.
    if (ref.parentId && (ref.kind === "ROLE" || ref.kind === "POSITION"))
      scopes.add(ref.parentId);
  }
  return rules.filter(rule => rule.kind === "AUTHORITY" &&
    (!rule.scopeId || scopes.has(rule.scopeId)) &&
    (!rule.startsOn || rule.startsOn <= today) && (!rule.endsOn || rule.endsOn >= today))
    .sort((a, b) => Number(!a.scopeId) - Number(!b.scopeId) ||
      a.subject.localeCompare(b.subject, "pt-BR"));
}
