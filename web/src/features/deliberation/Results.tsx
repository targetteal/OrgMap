import type { DeliberationResult, DeliberationRound } from "./model";
import type { T } from "./view";

export function Results({
  round,
  t,
  members,
}: {
  round: DeliberationRound;
  t: T;
  members: { id: string; displayName: string }[];
}) {
  const result: DeliberationResult | null = round.result;
  if (!result) return null;
  const maxScale = round.config.max ?? 10;
  const total =
    result.method === "CHOOSE"
      ? result.totalSelections ?? 0
      : result.method === "ALLOCATE" || result.method === "RANK"
        ? result.totalPoints ?? 0
        : result.totalBallots;
  const nameOf = (memberId: string) =>
    members.find((member) => member.id === memberId)?.displayName ?? "";

  const metrics = result.options.map(option => result.method === "SCORE" ? option.mean ?? 0 : option.points ?? option.count ?? 0);
  const top = Math.max(...metrics);
  const tied = result.totalBallots > 0 && metrics.filter(value => value === top).length > 1;
  return (
    <section className="delib-results" aria-label={t("Resultado")}>
      <div className="delib-results-head">
        <h3>{t("Resultado")}</h3>
        <span className="delib-meta">{t("Votos: {count}", { count: result.totalBallots })}</span>
      </div>
      {tied && <p className="delib-meta">{t("Empate entre as opções mais bem colocadas. Registre como o grupo seguirá.")}</p>}
      {result.totalBallots === 0 ? (
        <p className="delib-muted">{t("Ainda não há votos.")}</p>
      ) : (
        <>
          <div className="delib-bars">
            {result.options.map((option) => {
              let ratio = 0;
              let value = "";
              if (result.method === "SCORE") {
                ratio = maxScale > 0 ? (option.mean ?? 0) / maxScale : 0;
                value = `${option.mean ?? 0} · ${option.sum ?? 0} pts · ${option.voters ?? 0}`;
              } else if (result.method === "ALLOCATE") {
                ratio = total > 0 ? (option.points ?? 0) / total : 0;
                value = `${option.points ?? 0} pts · ${Math.round(ratio * 100)}%`;
              } else if (result.method === "RANK") {
                ratio = total > 0 ? (option.points ?? 0) / total : 0;
                value = `${option.points ?? 0} pts · ${Math.round(ratio * 100)}%`;
              } else {
                ratio = total > 0 ? (option.count ?? 0) / total : 0;
                value = `${option.count ?? 0} · ${Math.round(ratio * 100)}%`;
              }
              const width = Math.max(0, Math.min(100, Math.round(ratio * 100)));
              return (
                <div className="delib-bar-row" key={option.key}>
                  <div className="delib-bar-head">
                    <span>{option.label}</span>
                    <span className="delib-bar-value">{value}</span>
                  </div>
                  <div className="delib-bar-track" aria-hidden="true">
                    <i style={{ width: width + "%" }} />
                  </div>
                </div>
              );
            })}
          </div>
          {result.method === "CHOOSE" && result.totalSelections !== undefined && (
            <p className="delib-meta">{t("Total de {count} seleções", { count: result.totalSelections })}</p>
          )}
          {result.reasons && result.reasons.length > 0 && (
            <div className="delib-reasons">
              <h4>{t("Motivos registrados")}</h4>
              <ul>
                {result.reasons.map((entry, index) => (
                  <li key={index}>
                    <strong>{nameOf(entry.memberId) || "—"}</strong>: {entry.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

