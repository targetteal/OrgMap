type Entry = {
  revision: number;
  stage: string;
  action: string;
  reason?: string;
  at: string;
  recordedBy: string;
  objectionId?: string;
  valid?: boolean;
};
type Process = {
  history?: Entry[];
  objections: {
    id: string;
    reason: string;
    resolution?: string;
    objectorId?: string;
  }[];
};
const steps: Record<string, string> = {
  PRESENT: "Apresentação",
  REACT: "Rodada de reações",
  ADJUST: "Ajustes",
  OBJECT: "Rodada de objeções",
  INTEGRATE: "Teste e integração",
  APPROVED: "Ausência de objeções confirmada",
};
export function ProcessHistory({
  process,
  person,
}: {
  process?: Process;
  person: (id: string) => string;
}) {
  if (!process?.history?.length) return null;
  return (
    <details className="o2-process-history">
      <summary>Histórico de revisões e rodadas</summary>
      <ol>
        {process.history.map((entry, i) => {
          const index = process.objections.findIndex(
            (o) => o.id === entry.objectionId,
          );
          const objection = process.objections[index];
          const label =
            entry.action === "reaction"
              ? "Reação"
              : entry.action === "objection"
                ? "Objeção " + (index + 1)
                : entry.action === "resolve"
                  ? "Objeção " +
                    (index + 1) +
                    (entry.valid ? " integrada" : " descartada após teste")
                  : steps[entry.stage];
          const reason =
            entry.action === "resolve"
              ? objection?.resolution
              : entry.reason || objection?.reason;
          return (
            <li key={i}>
              <strong>
                v{entry.revision} · {label}
              </strong>
              <small>
                {" "}
                ·{" "}
                {entry.action === "objection" &&
                objection?.objectorId &&
                objection.objectorId !== entry.recordedBy
                  ? person(objection.objectorId) +
                    " · registro por " +
                    person(entry.recordedBy)
                  : person(entry.recordedBy)}{" "}
                ·{" "}
                <time dateTime={entry.at}>
                  {new Date(entry.at).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </small>
              {reason && <p>{reason}</p>}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
