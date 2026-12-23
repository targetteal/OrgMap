import { RequestError } from "../../api";
import type { FeatureContext } from "../../feature-contract";
import type { DeliberationDetail, DeliberationListItem, DeliberationMethod, DeliberationRound } from "./model";
import type { deliberationTranslator } from "./messages";
import { formats, isFormat } from "./formats";

export type T = ReturnType<typeof deliberationTranslator>;

const METHOD_KEY: Record<DeliberationMethod, string> = {
  POSITION: "Posição",
  CHOOSE: "Escolha múltipla",
  SCORE: "Nota",
  ALLOCATE: "Pontos",
  RANK: "Ranking",
};
export function formatName(round: Pick<DeliberationRound,"format"|"method">, t: T) {
  return t(isFormat(round.format) ? formats[round.format].name : METHOD_KEY[round.method]);
}

export function errorText(
  error: unknown,
  t: T,
  formatError: (value: unknown) => string,
): string {
  if (error instanceof RequestError && error.code === "MODULE_DISABLED")
    return t("Plugin desativado para esta organização.");
  if (error instanceof RequestError && error.code === "DELIBERATION_EMPTY_AUDIENCE")
    return t("Nenhuma pessoa pode votar neste destino.");
  return formatError(error) || t("Não foi possível salvar. Tente novamente.");
}

export function statusKey(item: DeliberationListItem | DeliberationDetail): { key: string; tone: string } {
  const d = "deliberation" in item ? item.deliberation : item;
  const round = item.rounds.at(-1);
  if (round?.cancelled) return { key: "Cancelada", tone: "muted" };
  if (d.archivedAt) return { key: "Arquivada", tone: "muted" };
  if (!round || round.state === "DRAFT") return { key: "Rascunho", tone: "draft" };
  if (round.closedByDeadline || (round.state === "OPEN" && round.effectiveClosed))
    return { key: "Encerrada por prazo", tone: "closed" };
  if (round.state === "CLOSED") return { key: "Encerrada", tone: "closed" };
  return { key: "Aberta", tone: "open" };
}

export function destinationName(c: FeatureContext, d: { targetId?: string | null; targetName?: string }, t: T) {
  return d.targetId
    ? d.targetName ?? c.structure.nodes.find(node => node.entityId === d.targetId)?.name ?? t("Unidade da estrutura")
    : t("Organização inteira");
}
