import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { DeliberationRound } from "./model";
import type { T } from "./view";

export function VoteBox({
  round,
  t,
  busy,
  submit, preview = false,
}: {
  round: DeliberationRound;
  t: T;
  busy: boolean;
  submit: (response: Record<string, unknown>) => Promise<void>;
  preview?: boolean;
}) {
  const initial = round.myBallot?.response ?? {};
  const [optionKey, setOptionKey] = useState<string>(initial.option ?? "");
  const [reason, setReason] = useState<string>(initial.reason ?? "");
  const [choices, setChoices] = useState<string[]>(initial.choices ?? []);
  const [scores, setScores] = useState<Record<string, number>>(() => {
    if (initial.scores) return { ...initial.scores };
    const min = round.config.min ?? 0;
    const max = round.config.max ?? 10;
    const mid = Math.round((min + max) / 2);
    return Object.fromEntries(round.options.map((option) => [option.key, mid]));
  });
  const [points, setPoints] = useState<Record<string, number>>(() => {
    if (initial.points) return { ...initial.points };
    return Object.fromEntries(round.options.map((option) => [option.key, 0]));
  });
  const [order, setOrder] = useState<string[]>(
    initial.order ?? round.options.map((option) => option.key),
  );
  const [error, setError] = useState("");

  const selectedOption = round.options.find((option) => option.key === optionKey);
  const reasonRequired =
    round.method === "POSITION" &&
    (selectedOption?.requireReason === true || round.config.reason === "REQUIRED");
  const chooseMin = round.config.min ?? 1;
  const chooseMax = round.config.max ?? round.options.length;
  const budget = round.config.budget ?? 1;
  const usedPoints = Object.values(points).reduce((sum, value) => sum + value, 0);

  function toggleChoice(key: string) {
    setError("");
    if (choices.includes(key)) setChoices(choices.filter((value) => value !== key));
    else if (choices.length >= chooseMax) setError(t("Você atingiu o limite de escolhas."));
    else setChoices([...choices, key]);
  }

  function move(index: number, target: number) {
    if (index < 0 || target < 0 || target >= order.length || index === target) return;
    const next = [...order];
    const [moved] = next.splice(index,1);
    next.splice(target,0,moved);
    setOrder(next);
  }

  async function send() {
    setError("");
    if (round.method === "POSITION") {
      if (!optionKey) return setError(t("Selecione uma opção"));
      if (reasonRequired && !reason.trim()) return setError(t("Informe o motivo."));
      await submit({ option: optionKey, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    } else if (round.method === "CHOOSE") {
      if (choices.length < chooseMin) return setError(t("Escolha pelo menos uma opção."));
      await submit({ choices });
    } else if (round.method === "SCORE") {
      await submit({ scores });
    } else if (round.method === "ALLOCATE") {
      if (usedPoints < 1) return setError(t("Distribua pelo menos um ponto."));
      await submit({ points });
    } else if (round.method === "RANK") {
      await submit({ order });
    }
  }

  return (
    <div className="delib-vote">
      <div className="delib-vote-head">
        <h3>{t("Seu voto")}</h3>
        {round.myBallot && (
          <p className="delib-voted" role="status">
            {t("Voto registrado. Você pode alterar enquanto a rodada estiver aberta.")}
          </p>
        )}
      </div>

      {round.method === "POSITION" && (
        <>
          <div className="delib-opt-list">
            {round.options.map((option) => (
              <button
                key={option.key}
                type="button"
                className={"delib-opt" + (optionKey === option.key ? " is-selected" : "")}
                aria-pressed={optionKey === option.key}
                onClick={() => {
                  setOptionKey(option.key);
                  setError("");
                }}
              >
                <span>{option.label}</span>
                {option.description && <small>{option.description}</small>}
                {option.requireReason && <em>*</em>}
              </button>
            ))}
          </div>
          <label className="delib-field">
            <span>
              {t("Motivo")}
              {reasonRequired ? " *" : ""}
            </span>
            <textarea
              rows={2}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {reasonRequired && !reason.trim() && (
            <p className="delib-meta">{t("Motivo obrigatório para esta opção.")}</p>
          )}
        </>
      )}

      {round.method === "CHOOSE" && (
        <>
          <p className="delib-meta">
            {t("Escolha de {min} a {max} opções", { min: chooseMin, max: chooseMax })}
          </p>
          <div className="delib-opt-list">
            {round.options.map((option) => (
              <button
                key={option.key}
                type="button"
                className={"delib-opt" + (choices.includes(option.key) ? " is-selected" : "")}
                aria-pressed={choices.includes(option.key)}
                onClick={() => toggleChoice(option.key)}
              >
                <span>{option.label}</span>
                {option.description && <small>{option.description}</small>}
              </button>
            ))}
          </div>
        </>
      )}

      {round.method === "SCORE" && (
        <>
          <p className="delib-meta">{t("Nota para cada opção")}</p>
          <div className="delib-score-list">
            {round.options.map((option) => (
              <label key={option.key} className="delib-score-row">
                <span className="delib-score-top">
                  <span>{option.label}</span>
                  <output>{scores[option.key]}</output>
                </span>
                <input
                  type="range"
                  min={round.config.min ?? 0}
                  max={round.config.max ?? 10}
                  step={1}
                  value={scores[option.key] ?? 0}
                  aria-label={option.label}
                  onChange={(event) =>
                    setScores({ ...scores, [option.key]: Number(event.target.value) })
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}

      {round.method === "ALLOCATE" && (
        <>
          <p className="delib-meta">
            {t("Distribua até {budget} pontos", { budget })} ·{" "}
            {t("Restam {count} pontos", { count: budget - usedPoints })}
          </p>
          <div className="delib-alloc-list">
            {round.options.map((option) => (
              <div key={option.key} className="delib-alloc-row">
                <span>{option.label}</span>
                <div className="delib-stepper">
                  <button
                    type="button"
                    aria-label={"− " + option.label}
                    disabled={(points[option.key] ?? 0) <= 0}
                    onClick={() =>
                      setPoints({ ...points, [option.key]: (points[option.key] ?? 0) - 1 })
                    }
                  >
                    −
                  </button>
                  <output>{points[option.key] ?? 0}</output>
                  <button
                    type="button"
                    aria-label={"+ " + option.label}
                    disabled={usedPoints >= budget}
                    onClick={() =>
                      setPoints({ ...points, [option.key]: (points[option.key] ?? 0) + 1 })
                    }
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {round.method === "RANK" && (
        <>
          <p className="delib-meta">{t("Ordene as opções")}</p>
          <ol className="delib-rank-list">
            {order.map((key, index) => {
              const option = round.options.find((item) => item.key === key);
              if (!option) return null;
              return (
                <li key={key} className="delib-rank-row" draggable
                  onDragStart={event => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/orgmap-vote-option",key); }}
                  onDragOver={event => { if (event.dataTransfer.types.includes("application/orgmap-vote-option")) event.preventDefault(); }}
                  onDrop={event => {
                    const from = order.indexOf(event.dataTransfer.getData("application/orgmap-vote-option"));
                    if (from >= 0) { event.preventDefault(); move(from,index); }
                  }}>
                  <span className="delib-rank-num">{index + 1}</span>
                  <span className="delib-rank-label">{option.label}</span>
                  <span className="delib-rank-moves">
                    <button
                      type="button"
                      className="delib-icon-btn"
                      aria-label={t("Subir")}
                      disabled={index === 0}
                      onClick={() => move(index, index - 1)}
                    >
                      <ChevronUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="delib-icon-btn"
                      aria-label={t("Descer")}
                      disabled={index === order.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      <ChevronDown size={15} />
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      )}

      {error && (
        <p role="alert" className="delib-alert">
          {error}
        </p>
      )}
      <div className="delib-actions">
        <button type="button" className="delib-primary" disabled={busy} onClick={() => void send()}>
          {preview ? t("Ver exemplo de resultado") : round.myBallot ? t("Atualizar voto") : t("Registrar voto")}
        </button>
      </div>
    </div>
  );
}

