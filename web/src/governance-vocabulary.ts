import type { Bootstrap } from "./api";

export const structureTerms = {
  circle: "Círculo",
  role: "Papel",
  member: "Membro",
  unit: "Unidade",
  position: "Posição",
} as const;

/** Display vocabulary never changes entity kinds, function identity or grants. */
export function governanceVocabulary(bootstrap?: Bootstrap | null) {
  const source = bootstrap?.organization.vocabulary;
  const value = (key: keyof typeof structureTerms) =>
    typeof source?.[key] === "string" && source[key]!.trim()
      ? source[key]!.trim()
      : structureTerms[key];
  const circle = value("circle"),
    role = value("role"),
    member = value("member");
  return {
    unit: value("unit"),
    position: value("position"),
    circle,
    role,
    member,
    members: member === "Membro" ? "Membros" : member,
    circles: circle === "Círculo" ? "Círculos" : circle,
    roles: role === "Papel" ? "Papéis" : role,
    structure:
      circle === "Círculo" && role === "Papel"
        ? "Círculos e papéis"
        : `${circle} / ${role}`,
    pack:
      circle === "Círculo" && role === "Papel"
        ? "Círculos & papéis"
        : `${circle} / ${role}`,
    directory:
      circle === "Círculo" && role === "Papel"
        ? "Círculos e Papéis"
        : `${circle} / ${role}`,
    agreements: bootstrap?.governanceModel ? "Restrições" : "Políticas",
    agreement: bootstrap?.governanceModel ? "Restrição" : "Política",
    searchLabel: `Pesquisar estrutura e ${member === "Membro" ? "membros" : member}`,
    searchPlaceholder: `Pesquisar ${role === "Papel" ? "papéis" : role}, ${circle === "Círculo" ? "círculos" : circle}, ${member === "Membro" ? "membros" : member}…`,
    entity: (kind: string) => (kind === "CIRCLE" ? circle : role),
  };
}
