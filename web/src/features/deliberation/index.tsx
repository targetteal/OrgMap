import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
} from "lucide-react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import { RequestError } from "../../api";
import { useLocalization } from "../../localization";
import { deliberationMetadata } from "./metadata";
import { deliberationService } from "./model";
import type {
  DeliberationDetail,
  DeliberationListItem,
  DeliberationMethod,
  DeliberationOption,
  DeliberationResult,
  DeliberationRound,
} from "./model";
import { deliberationTranslator } from "./messages";
import "./deliberation.css";

type T = ReturnType<typeof deliberationTranslator>;

const METHOD_KEY: Record<DeliberationMethod, string> = {
  POSITION: "Posição",
  CHOOSE: "Escolha múltipla",
  SCORE: "Nota",
  ALLOCATE: "Pontos",
  RANK: "Ranking",
};
const METHODS: DeliberationMethod[] = ["POSITION", "CHOOSE", "SCORE", "ALLOCATE", "RANK"];

function errorText(
  error: unknown,
  t: T,
  formatError: (value: unknown) => string,
): string {
  if (error instanceof RequestError && error.code === "MODULE_DISABLED")
    return t("Plugin desativado para esta organização.");
  return formatError(error) || t("Não foi possível salvar. Tente novamente.");
}

function statusKey(item: DeliberationListItem | DeliberationDetail): { key: string; tone: string } {
  if ("deliberation" in item) {
    const d = item.deliberation;
    const round = item.rounds[item.rounds.length - 1];
    if (d.archivedAt) return { key: "Arquivada", tone: "muted" };
    if (!round) return { key: "Rascunho", tone: "draft" };
    if (round.state === "DRAFT") return { key: "Rascunho", tone: "draft" };
    if (round.state === "CLOSED") return { key: "Encerrada", tone: "closed" };
    if (round.effectiveClosed) return { key: "Encerrada por prazo", tone: "closed" };
    return { key: "Aberta", tone: "open" };
  }
  const round = item.rounds[item.rounds.length - 1];
  if (item.archivedAt) return { key: "Arquivada", tone: "muted" };
  if (!round || round.state === "DRAFT") return { key: "Rascunho", tone: "draft" };
  if (round.effectiveClosed || round.state === "CLOSED")
    return { key: round.expired ? "Encerrada por prazo" : "Encerrada", tone: "closed" };
  return { key: "Aberta", tone: "open" };
}

function DeliberationFeature({ context: c }: { context: FeatureContext }) {
  const { locale, formatError, formatInstant } = useLocalization();
  const t = deliberationTranslator(locale);
  const service = useMemo(() => deliberationService(c), [c]);
  const path = c.path.split(/[?#]/)[0];
  const isNew = path === "/deliberations/new";
  const detailId =
    path.startsWith("/deliberations/") && !isNew
      ? decodeURIComponent(path.slice("/deliberations/".length))
      : null;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [items, setItems] = useState<DeliberationListItem[]>([]);
  const [detail, setDetail] = useState<DeliberationDetail | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError("");
    if (detailId) {
      setLoading(true);
      service.get<DeliberationDetail>("/" + detailId, controller.signal).then(
        (result) => {
          if (!active) return;
          setDetail(result);
          setLoading(false);
        },
        (reason) => {
          if (!active) return;
          setDetail(null);
          setError(errorText(reason, t, formatError));
          setLoading(false);
        },
      );
    } else if (isNew) {
      setLoading(false);
    } else {
      setLoading(true);
      service
        .get<{ deliberations: DeliberationListItem[] }>("", controller.signal)
        .then(
          (result) => {
            if (!active) return;
            setItems(result.deliberations);
            setLoading(false);
          },
          (reason) => {
            if (!active) return;
            setError(errorText(reason, t, formatError));
            setLoading(false);
          },
        );
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [c.organizationId, c.path, c.bootstrap.membership.id, tick]);

  if (loading)
    return (
      <div className="delib-shell">
        <p role="status" className="delib-muted">
          {t("Carregando…")}
        </p>
      </div>
    );

  if (error && !isNew && !detail)
    return (
      <div className="delib-shell">
        <p role="alert" className="delib-alert">
          {error}
        </p>
        <button type="button" className="delib-secondary" onClick={() => c.navigate("/deliberations")}>
          <ArrowLeft size={15} /> {t("Voltar para deliberações")}
        </button>
      </div>
    );

  if (isNew) return <CreateView c={c} t={t} formatError={formatError} />;
  if (detailId && detail)
    return (
      <DetailView
        key={tick}
        c={c}
        detail={detail}
        t={t}
        formatError={formatError}
        formatInstant={formatInstant}
        reload={reload}
      />
    );
  if (detailId && !detail)
    return (
      <div className="delib-shell">
        <p role="alert" className="delib-alert">
          {t("Não foi possível carregar.")}
        </p>
      </div>
    );

  return (
    <div className="delib-shell">
      <header className="delib-head">
        <div>
          <p className="delib-kicker">{t("Deliberações")}</p>
          <h1>{t("Deliberações")}</h1>
          <p className="delib-muted">{t("Decisões leves da organização: consulte, priorize e registre o resultado.")}</p>
        </div>
        <button type="button" className="delib-primary" onClick={() => c.navigate("/deliberations/new")}>
          <Plus size={16} /> {t("Nova deliberação")}
        </button>
      </header>
      {items.length === 0 ? (
        <div className="delib-empty">
          <h2>{t("Nenhuma deliberação ainda")}</h2>
          <p className="delib-muted">{t("Crie a primeira para consultar ou priorizar algo com a organização.")}</p>
          <button type="button" className="delib-primary" onClick={() => c.navigate("/deliberations/new")}>
            <Plus size={16} /> {t("Nova deliberação")}
          </button>
        </div>
      ) : (
        <div className="delib-list">
          {items.map((item) => {
            const status = statusKey(item);
            const round = item.rounds[item.rounds.length - 1];
            return (
              <button
                key={item.id}
                type="button"
                className="delib-card"
                onClick={() => c.navigate("/deliberations/" + item.id)}
              >
                <div className="delib-card-top">
                  <span className={"delib-tag delib-tag--" + status.tone}>{t(status.key)}</span>
                  {round && (
                    <span className="delib-tag delib-tag--method">{t(METHOD_KEY[round.method])}</span>
                  )}
                  <ArrowUpRight size={16} aria-hidden="true" className="delib-card-arrow" />
                </div>
                <h2>{item.title}</h2>
                {item.description && <p className="delib-muted">{item.description}</p>}
                {item.publishedAt && (
                  <p className="delib-meta">{t("Publicada em {date}", { date: formatInstant(item.publishedAt, false) })}</p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CreateView({
  c,
  t,
  formatError,
}: {
  c: FeatureContext;
  t: T;
  formatError: (value: unknown) => string;
}) {
  const service = useMemo(() => deliberationService(c), [c]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState<DeliberationMethod>("POSITION");
  const [options, setOptions] = useState<{ label: string; requireReason: boolean }[]>([
    { label: "", requireReason: false },
    { label: "", requireReason: false },
  ]);
  const [reasonRequired, setReasonRequired] = useState(false);
  const [min, setMin] = useState(1);
  const [max, setMax] = useState(2);
  const [scoreMin, setScoreMin] = useState(0);
  const [scoreMax, setScoreMax] = useState(10);
  const [budget, setBudget] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const labelsOk = title.trim().length > 0 && options.every((option) => option.label.trim().length > 0);
  const safeMax = Math.min(Math.max(max, 1), options.length);
  const safeMin = Math.min(Math.max(min, 0), safeMax);

  function updateOption(index: number, patch: Partial<{ label: string; requireReason: boolean }>) {
    setOptions((current) =>
      current.map((option, i) => (i === index ? { ...option, ...patch } : option)),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!labelsOk || busy) return;
    setBusy(true);
    setError("");
    const config =
      method === "POSITION"
        ? { reason: reasonRequired ? "REQUIRED" : "OPTIONAL" }
        : method === "CHOOSE"
          ? { min: safeMin, max: safeMax }
          : method === "SCORE"
            ? { min: scoreMin, max: scoreMax }
            : method === "ALLOCATE"
              ? { budget }
              : {};
    const payload = {
      title: title.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      method,
      config,
      options: options.map((option) => ({
        label: option.label.trim(),
        ...(method === "POSITION" && option.requireReason ? { requireReason: true } : {}),
      })),
    };
    try {
      const created = await service.post<DeliberationDetail>("", payload);
      c.navigate("/deliberations/" + created.deliberation.id);
    } catch (reason) {
      setError(errorText(reason, t, formatError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="delib-shell">
      <button type="button" className="delib-back" onClick={() => c.navigate("/deliberations")}>
        <ArrowLeft size={15} /> {t("Voltar para deliberações")}
      </button>
      <header className="delib-head delib-head--compact">
        <div>
          <p className="delib-kicker">{t("Nova deliberação")}</p>
          <h1>{t("Nova deliberação")}</h1>
        </div>
      </header>
      <form className="delib-form" onSubmit={(event) => void submit(event)}>
        <label className="delib-field">
          <span>{t("Título")}</span>
          <input value={title} maxLength={200} required onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="delib-field">
          <span>{t("Contexto (opcional)")}</span>
          <textarea
            value={description}
            rows={4}
            maxLength={20000}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <label className="delib-field">
          <span>{t("Tipo de decisão")}</span>
          <select
            value={method}
            onChange={(event) => setMethod(event.target.value as DeliberationMethod)}
          >
            {METHODS.map((value) => (
              <option key={value} value={value}>
                {t(METHOD_KEY[value])}
              </option>
            ))}
          </select>
        </label>

        <section className="delib-block">
          <h2>{t("Opções")}</h2>
          <div className="delib-options">
            {options.map((option, index) => (
              <div className="delib-option-row" key={index}>
                <input
                  aria-label={t("Opção {n}", { n: index + 1 })}
                  placeholder={t("Opção {n}", { n: index + 1 })}
                  value={option.label}
                  maxLength={160}
                  onChange={(event) => updateOption(index, { label: event.target.value })}
                />
                {method === "POSITION" && (
                  <label className="delib-check">
                    <input
                      type="checkbox"
                      checked={option.requireReason}
                      onChange={(event) => updateOption(index, { requireReason: event.target.checked })}
                    />
                    <span>{t("Exigir motivo nesta opção")}</span>
                  </label>
                )}
                <button
                  type="button"
                  className="delib-icon-btn"
                  aria-label={t("Remover opção")}
                  disabled={options.length <= 2}
                  onClick={() => setOptions((current) => current.filter((_, i) => i !== index))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="delib-secondary"
            disabled={options.length >= 30}
            onClick={() => setOptions((current) => [...current, { label: "", requireReason: false }])}
          >
            <Plus size={15} /> {t("Adicionar opção")}
          </button>
        </section>

        <section className="delib-block">
          <h2>{t("Configuração")}</h2>
          {method === "POSITION" && (
            <label className="delib-check">
              <input
                type="checkbox"
                checked={reasonRequired}
                onChange={(event) => setReasonRequired(event.target.checked)}
              />
              <span>{t("Exigir motivo em todas as respostas")}</span>
            </label>
          )}
          {method === "CHOOSE" && (
            <div className="delib-grid-2">
              <label className="delib-field">
                <span>{t("Mínimo de escolhas")}</span>
                <input
                  type="number"
                  min={0}
                  max={safeMax}
                  value={safeMin}
                  onChange={(event) => setMin(Number(event.target.value))}
                />
              </label>
              <label className="delib-field">
                <span>{t("Máximo de escolhas")}</span>
                <input
                  type="number"
                  min={1}
                  max={options.length}
                  value={safeMax}
                  onChange={(event) => setMax(Number(event.target.value))}
                />
              </label>
            </div>
          )}
          {method === "SCORE" && (
            <div className="delib-grid-2">
              <label className="delib-field">
                <span>{t("Nota mínima")}</span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={scoreMin}
                  onChange={(event) => setScoreMin(Number(event.target.value))}
                />
              </label>
              <label className="delib-field">
                <span>{t("Nota máxima")}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={scoreMax}
                  onChange={(event) => setScoreMax(Number(event.target.value))}
                />
              </label>
            </div>
          )}
          {method === "ALLOCATE" && (
            <label className="delib-field">
              <span>{t("Orçamento de pontos")}</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={budget}
                onChange={(event) => setBudget(Number(event.target.value))}
              />
            </label>
          )}
        </section>

        {error && (
          <p role="alert" className="delib-alert">
            {error}
          </p>
        )}
        <div className="delib-actions">
          <button type="submit" className="delib-primary" disabled={!labelsOk || busy}>
            {t("Criar deliberação")}
          </button>
          <button type="button" className="delib-secondary" onClick={() => c.navigate("/deliberations")}>
            {t("Voltar para deliberações")}
          </button>
        </div>
      </form>
    </div>
  );
}

function DetailView({
  c,
  detail,
  t,
  formatError,
  formatInstant,
  reload,
}: {
  c: FeatureContext;
  detail: DeliberationDetail;
  t: T;
  formatError: (value: unknown) => string;
  formatInstant: (value: string | Date | null | undefined, includeTime?: boolean) => string;
  reload: () => void;
}) {
  const service = useMemo(() => deliberationService(c), [c]);
  const deliberation = detail.deliberation;
  const round = detail.rounds[detail.rounds.length - 1];
  const status = statusKey(detail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deadline, setDeadline] = useState("");
  const [outcomeText, setOutcomeText] = useState(round?.outcome?.content ?? "");
  const [reviewAt, setReviewAt] = useState(round?.outcome?.reviewAt ?? "");

  async function act(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      reload();
    } catch (reason) {
      setError(errorText(reason, t, formatError));
    } finally {
      setBusy(false);
    }
  }

  async function archive(archived: boolean) {
    await act(() =>
      service.post("/" + deliberation.id + "/archive", { archived }),
    );
  }

  return (
    <div className="delib-shell">
      <button type="button" className="delib-back" onClick={() => c.navigate("/deliberations")}>
        <ArrowLeft size={15} /> {t("Voltar para deliberações")}
      </button>
      <header className="delib-head delib-head--compact">
        <div>
          <div className="delib-card-top">
            <span className={"delib-tag delib-tag--" + status.tone}>{t(status.key)}</span>
            {round && <span className="delib-tag delib-tag--method">{t(METHOD_KEY[round.method])}</span>}
          </div>
          <h1>{deliberation.title}</h1>
          {deliberation.publishedAt && (
            <p className="delib-meta">
              {t("Publicada em {date}", { date: formatInstant(deliberation.publishedAt, false) })}
            </p>
          )}
        </div>
        {detail.canManage && (
          <button
            type="button"
            className="delib-secondary"
            disabled={busy}
            onClick={() => void archive(!deliberation.archivedAt)}
          >
            {deliberation.archivedAt ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            {deliberation.archivedAt ? t("Desarquivar") : t("Arquivar")}
          </button>
        )}
      </header>
      {deliberation.description && (
        <section className="delib-block">
          <h2>{t("Contexto")}</h2>
          <p className="delib-context">{deliberation.description}</p>
        </section>
      )}

      {round && (
        <section className="delib-block delib-round">
          <div className="delib-round-head">
            <h2>{t(METHOD_KEY[round.method])}</h2>
            <span className="delib-meta">
              {t("Participantes elegíveis: {count}", { count: round.voterCount })}
            </span>
          </div>
          {round.closesAt && round.state !== "CLOSED" && (
            <p className="delib-meta">
              {t("Prazo: {date}", { date: formatInstant(round.closesAt, true) })}
            </p>
          )}
          {!round.closesAt && round.state === "OPEN" && (
            <p className="delib-meta">{t("Sem prazo")}</p>
          )}

          {round.state === "DRAFT" && detail.canManage && (
            <div className="delib-open-panel">
              <h3>{t("Publicar para votação")}</h3>
              <div className="delib-inline">
                <label className="delib-field">
                  <span>{t("Prazo de votação (opcional)")}</span>
                  <input
                    type="datetime-local"
                    value={deadline}
                    onChange={(event) => setDeadline(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="delib-primary"
                  disabled={busy || !!deliberation.archivedAt}
                  onClick={() =>
                    void act(() =>
                      service.post(
                        "/" + deliberation.id + "/rounds/" + round.id + "/open",
                        deadline ? { closesAt: new Date(deadline).toISOString() } : {},
                      ),
                    )
                  }
                >
                  {t("Abrir votação")}
                </button>
              </div>
            </div>
          )}

          {round.state === "OPEN" && !round.effectiveClosed && (
            <>
              {detail.canManage && (
                <button
                  type="button"
                  className="delib-secondary"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      service.post("/" + deliberation.id + "/rounds/" + round.id + "/close", {}),
                    )
                  }
                >
                  {t("Encerrar votação")}
                </button>
              )}
              <VoteBox
                key={round.id + ":" + (round.myBallot?.version ?? 0) + ":" + round.state}
                round={round}
                t={t}
                busy={busy}
                submit={async (response) => {
                  await act(() =>
                    service.put(
                      "/" + deliberation.id + "/rounds/" + round.id + "/ballot",
                      { response },
                    ),
                  );
                }}
              />
            </>
          )}

          {round.effectiveClosed && (
            <>
              {round.state === "OPEN" && detail.canManage && (
                <button
                  type="button"
                  className="delib-primary"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      service.post("/" + deliberation.id + "/rounds/" + round.id + "/close", {}),
                    )
                  }
                >
                  {t("Consolidar encerramento")}
                </button>
              )}
              <Results round={round} t={t} members={c.members} />
            </>
          )}

          {round.effectiveClosed && round.outcome && (
            <section className="delib-outcome">
              <h3>{t("Resultado publicado")}</h3>
              <p>{round.outcome.content}</p>
              {round.outcome.reviewAt && (
                <p className="delib-meta">
                  {t("Revisão sugerida: {date}", { date: round.outcome.reviewAt })}
                </p>
              )}
            </section>
          )}

          {round.effectiveClosed && detail.canManage && (
            <section className="delib-block delib-outcome-form">
              <h3>{round.outcome ? t("Atualizar resultado") : t("Publicar resultado")}</h3>
              <label className="delib-field">
                <span>{t("Resultado")}</span>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={outcomeText}
                  onChange={(event) => setOutcomeText(event.target.value)}
                />
              </label>
              <div className="delib-inline">
                <label className="delib-field">
                  <span>{t("Data de revisão (opcional)")}</span>
                  <input
                    type="date"
                    value={reviewAt}
                    onChange={(event) => setReviewAt(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="delib-primary"
                  disabled={busy || !outcomeText.trim()}
                  onClick={() =>
                    void act(() =>
                      service.put("/" + deliberation.id + "/rounds/" + round.id + "/outcome", {
                        content: outcomeText.trim(),
                        ...(reviewAt ? { reviewAt } : {}),
                      }),
                    )
                  }
                >
                  {round.outcome ? t("Atualizar resultado") : t("Publicar resultado")}
                </button>
              </div>
            </section>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="delib-alert">
          {error}
        </p>
      )}
    </div>
  );
}

function VoteBox({
  round,
  t,
  busy,
  submit,
}: {
  round: DeliberationRound;
  t: T;
  busy: boolean;
  submit: (response: Record<string, unknown>) => Promise<void>;
}) {
  const initial = round.myBallot?.response ?? {};
  const [optionKey, setOptionKey] = useState<string>(initial.option ?? "");
  const [reason, setReason] = useState<string>(initial.reason ?? "");
  const [choices, setChoices] = useState<string[]>(initial.choices ?? []);
  const [scores, setScores] = useState<Record<string, number>>(() => {
    if (initial.scores) return { ...initial.scores };
    const min = round.config.min ?? 0;
    const max = round.config.max ?? 10;
    const mid = Math.round(((min + max) / 2) * 2) / 2;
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

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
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
                <li key={key} className="delib-rank-row">
                  <span className="delib-rank-num">{index + 1}</span>
                  <span className="delib-rank-label">{option.label}</span>
                  <span className="delib-rank-moves">
                    <button
                      type="button"
                      className="delib-icon-btn"
                      aria-label={t("Subir")}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ChevronUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="delib-icon-btn"
                      aria-label={t("Descer")}
                      disabled={index === order.length - 1}
                      onClick={() => move(index, 1)}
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
          {round.myBallot ? t("Atualizar voto") : t("Registrar voto")}
        </button>
      </div>
    </div>
  );
}

function Results({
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

  return (
    <section className="delib-results" aria-label={t("Resultado")}>
      <div className="delib-results-head">
        <h3>{t("Resultado")}</h3>
        <span className="delib-meta">{t("Votos: {count}", { count: result.totalBallots })}</span>
      </div>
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

export const feature: FeatureDefinition = {
  ...deliberationMetadata,
  Component: DeliberationFeature,
};

export default DeliberationFeature;
