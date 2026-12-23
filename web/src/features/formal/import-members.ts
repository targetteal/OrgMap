type Member = {
  id: string;
  displayName: string;
  status?: string;
  memberType?: string;
};
const normalize = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");

export function memberChoices(members: Member[]): [string, string][] {
  const active = members.filter(
    (m) => m.status === "ACTIVE" && m.memberType !== "GUEST",
  );
  const names = new Map<string, number>();
  for (const m of active) {
    const key = normalize(m.displayName);
    names.set(key, (names.get(key) ?? 0) + 1);
  }
  return active.map((m) => [
    m.id,
    (names.get(normalize(m.displayName)) ?? 0) > 1
      ? m.displayName + " · ID " + m.id
      : m.displayName,
  ]);
}

export function memberKeys(
  rows: string[][],
  column: string | undefined,
  ids: Set<string>,
) {
  const keys = new Map<string, number[]>();
  if (!column) return keys;
  rows.forEach((row, index) => {
    const key = row[Number(column)]?.trim();
    if (!key || ids.has(key)) return;
    const lines = keys.get(key) ?? [];
    lines.push(index + 2);
    keys.set(key, lines);
  });
  return keys;
}

export function resolveMember(
  key: string,
  ids: Set<string>,
  matches: Map<string, string>,
) {
  if (!key) return null;
  if (ids.has(key)) return key;
  const id = matches.get(key);
  if (!id || !ids.has(id))
    throw Error(
      "Identifique cada pessoa da planilha pelo cadastro local antes de continuar.",
    );
  return id;
}
