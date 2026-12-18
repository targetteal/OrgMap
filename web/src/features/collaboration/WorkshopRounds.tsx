import {
  AlertCircle,
  Check,
  Clock3,
  EyeOff,
  FileText,
  History,
  Layers3,
  LockKeyhole,
  Plus,
  RefreshCw,
  TimerReset,
  Vote,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { FeatureContext } from "../../feature-contract";
import type {
  RoundItem,
  WorkshopRound,
} from "../../../../packages/contracts/workshop-rounds";
import type { Card } from "./boardModel";
import { service, type Room } from "./model";
import { useWorkshopRounds } from "./useWorkshopRounds";
import "./WorkshopRounds.css";

type WorkshopRoundsProps = {
  c: FeatureContext;
  roomId: string;
  cards: Card[];
  rooms: Room[];
  frames: { get: (id: string) => string | undefined };
  locate?: (card: Card) => void;
  locateDrawing?: (id: string) => void;
  back: () => void;
  onActive: (id: string | null) => void;
};

type FormState = {
  title: string;
  area: string;
  limit: string;
  minutes: string;
};

const durationOptions = [0, 1, 5, 10, 15, 30, 60, 120];

function readableError(error: unknown, fallback: string) {
  const value = error as {
    code?: unknown;
    status?: unknown;
    message?: unknown;
  };
  const code = String(value?.code ?? value?.status ?? "").toUpperCase();
  if (code === "409" || code === "CONFLICT")
    return "A rodada mudou ou o prazo terminou. Atualize os dados e tente novamente.";
  if (code === "403" || code === "FORBIDDEN")
    return "Você não pode alterar esta rodada.";
  if (code === "404" || code === "NOT_FOUND")
    return "Esta rodada não está mais disponível. Atualize os dados.";
  if (typeof value?.message === "string" && value.message.trim())
    return value.message;
  return fallback;
}

function itemText(item: RoundItem, pages: Map<string, string>) {
  if (item.pageId) return pages.get(item.pageId) ?? "Página indisponível";
  const body = item.body.trim();
  return body || "Nota sem texto";
}

function itemCard(item: RoundItem, cards: Map<string, Card>) {
  return cards.get(item.id);
}

function frameId(card: Card) {
  const value = card.map.get("frameId");
  return typeof value === "string" ? value : "";
}

function formatRemaining(endsAt: string | null, offset: number, now: number) {
  if (!endsAt) return "Sem prazo";
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end)) return "Prazo indisponível";
  const remaining = end - (now + offset);
  if (remaining <= 0) return "Prazo atingido";
  if (remaining <= 60000) return Math.ceil(remaining / 1000) + " s restantes";
  const minutes = Math.ceil(remaining / 60000);
  if (minutes < 60) return `${minutes} min restantes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}min restantes` : `${hours}h restantes`;
}

function formatDate(c: FeatureContext, value: string, includeTime = true) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Data indisponível";
  if (c.formatDate) {
    try {
      return c.formatDate(value, includeTime);
    } catch {
      // Keep the UI useful if a host formatter has not been initialised yet.
    }
  }
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

function CardGlyph({ item, card }: { item: RoundItem; card?: Card }) {
  if (card?.pageId || item.pageId)
    return <FileText size={15} aria-hidden="true" />;
  return (
    <i
      className="wr-card-glyph"
      data-color={card?.color ?? "lemon"}
      aria-hidden="true"
    />
  );
}

function RoundItemLink({
  item,
  cards,
  pages,
  locate,
  locateDrawing,
}: {
  item: RoundItem;
  cards: Map<string, Card>;
  pages: Map<string, string>;
  locate?: (card: Card) => void;
  locateDrawing?: (id: string) => void;
}) {
  const card = itemCard(item, cards);
  const title = itemText(item, pages);
  const nativeId = item.drawingElementId;
  const open = card && locate ? () => locate(card)
    : nativeId && locateDrawing ? () => locateDrawing(nativeId) : undefined;
  return (
    <button
      type="button"
      className="wr-item-link"
      disabled={!open}
      title={open ? `Localizar ${title}` : title}
      aria-label={open ? `Localizar ${title}` : title}
      onClick={open}
    >
      <CardGlyph item={item} card={card} />
      <span>{title}</span>
    </button>
  );
}

function RoundPrivacyNote({ open }: { open: boolean }) {
  return (
    <p className="wr-privacy">
      {open ? (
        <EyeOff size={14} aria-hidden="true" />
      ) : (
        <LockKeyhole size={14} aria-hidden="true" />
      )}
      <span>
        {open
          ? "Só você vê suas escolhas. Ao final, o grupo vê os totais sem os nomes."
          : "O grupo vê somente os totais por cartão."}
      </span>
    </p>
  );
}

function CreateRound({
  form,
  setForm,
  areas,
  maxCards,
  busy,
  error,
  onSubmit,
}: {
  form: FormState;
  setForm: (next: FormState) => void;
  areas: { id: string; label: string; count: number }[];
  maxCards: number;
  busy: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const limitMax = Math.min(12, maxCards);
  return (
    <form
      className="wr-create"
      onSubmit={onSubmit}
      aria-label="Criar rodada de votação"
    >
      <div className="wr-create-heading">
        <div>
          <span className="wr-kicker">
            <LockKeyhole size={13} /> Rodada reservada
          </span>
          <h3>Nova rodada</h3>
        </div>
        <div className="wr-create-mark" aria-hidden="true">
          <Vote size={18} />
        </div>
      </div>
      <RoundPrivacyNote open />
      <label className="wr-field wr-field-wide">
        <span>Título</span>
        <input
          required
          maxLength={100}
          value={form.title}
          placeholder="Ex.: O que devemos levar para o próximo ciclo?"
          onChange={(event) => setForm({ ...form, title: event.target.value })}
        />
        <small>{form.title.length}/100</small>
      </label>
      <div className="wr-form-grid">
        <label className="wr-field">
          <span>Área do quadro</span>
          <select
            value={form.area}
            onChange={(event) => setForm({ ...form, area: event.target.value })}
          >
            <option value="">Todo o quadro</option>
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.label} · {area.count}{" "}
                {area.count === 1 ? "cartão" : "cartões"}
              </option>
            ))}
          </select>
        </label>
        <label className="wr-field">
          <span>Votos por pessoa</span>
          <select
            value={form.limit}
            disabled={!limitMax}
            onChange={(event) =>
              setForm({ ...form, limit: event.target.value })
            }
          >
            {Array.from(
              { length: Math.max(1, limitMax) },
              (_, index) => index + 1,
            ).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="wr-field">
          <span>Prazo</span>
          <select
            value={form.minutes}
            onChange={(event) =>
              setForm({ ...form, minutes: event.target.value })
            }
          >
            {durationOptions.map((value) => (
              <option key={value} value={value}>
                {value ? `${value} min` : "Sem prazo"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="wr-deadline-help">
        {form.minutes === "0"
          ? "Encerre a rodada manualmente."
          : "A rodada termina no prazo escolhido."}{" "}
        O temporizador da oficina é independente.
      </p>
      {error && (
        <p className="wr-form-error" role="alert">
          <AlertCircle size={14} />
          {error}
        </p>
      )}
      <div className="wr-create-footer">
        <span className="wr-form-hint">
          <TimerReset size={14} aria-hidden="true" />
          {maxCards
            ? maxCards === 1
              ? "1 cartão disponível"
              : `${maxCards} cartões disponíveis`
            : "Adicione cartões para começar"}
        </span>
        <button
          className="wr-primary"
          type="submit"
          disabled={busy || !maxCards}
        >
          {busy ? (
            <RefreshCw className="wr-spin" size={15} />
          ) : (
            <Plus size={15} />
          )}
          {busy ? "Abrindo…" : "Abrir rodada"}
        </button>
      </div>
    </form>
  );
}

export function WorkshopRounds({
  c,
  roomId,
  cards,
  rooms,
  frames,
  locate,
  locateDrawing,
  back,
  onActive,
}: WorkshopRoundsProps) {
  const api = useMemo(() => service(c), [c]);
  const path = "/rooms/" + roomId + "/rounds";
  const { inbox, loading, error, setError, serverOffset, reload } =
    useWorkshopRounds(api, path);
  const [formError, setFormError] = useState("");
  const [action, setAction] = useState("");
  const [feedback, setFeedback] = useState("");
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const [now, setNow] = useState(() => Date.now());
  const [form, setForm] = useState<FormState>({
    title: "",
    area: "",
    limit: "1",
    minutes: "10",
  });
  const cardsById = useMemo(
    () => new Map(cards.map((card) => [card.id, card])),
    [cards],
  );
  const pages = useMemo(
    () =>
      new Map(
        rooms
          .filter((room) => room.kind === "page")
          .map((room) => [room.id, room.title]),
      ),
    [rooms],
  );
  const areas = useMemo(() => {
    const seen = new Set<string>();
    return cards.flatMap((card) => {
      const id = frameId(card);
      const label = id ? frames.get(id) : undefined;
      if (!id || !label || seen.has(id)) return [];
      seen.add(id);
      return [
        {
          id,
          label,
          count: cards.filter((candidate) => frameId(candidate) === id).length,
        },
      ];
    });
  }, [cards, frames]);
  const current = inbox?.rounds.find((round) => !round.closed);
  useEffect(() => {
    if (current) setCreating(false);
    if (inbox) onActive(current?.id ?? null);
  }, [current?.id, inbox, onActive]);
  const history = inbox?.rounds.filter((round) => round.closed) ?? [];
  const availableCards = useMemo(
    () => inbox?.candidates
      ? (form.area ? inbox.candidates.areas.find(area => area.id === form.area)?.count ?? 0 : inbox.candidates.total)
      : cards.filter((card) => !form.area || frameId(card) === form.area).length,
    [cards, form.area, inbox?.candidates],
  );

  useEffect(() => {
    let timer: number | undefined;
    if (current?.endsAt)
      timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [current?.endsAt]);

  useEffect(() => {
    const cap = Math.min(12, availableCards);
    const value = Number(form.limit);
    if (cap && (!Number.isFinite(value) || value < 1 || value > cap))
      setForm((old) => ({
        ...old,
        limit: String(Math.min(cap, Math.max(1, value || 1))),
      }));
  }, [availableCards, form.limit]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (current) {
      setFormError("Já existe uma rodada aberta nesta oficina.");
      return;
    }
    const title = form.title.trim();
    const limit = Number(form.limit);
    const minutes = Number(form.minutes);
    if (title.length < 1 || title.length > 100) {
      setFormError("Dê um título de 1 a 100 caracteres.");
      return;
    }
    if (!availableCards) {
      setFormError("Adicione pelo menos um cartão à área escolhida.");
      return;
    }
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 12 ||
      limit > availableCards
    ) {
      setFormError(
        `Escolha entre 1 e ${Math.min(12, availableCards)} cartões por pessoa.`,
      );
      return;
    }
    if (
      !Number.isInteger(minutes) ||
      minutes < 0 ||
      minutes > 120 ||
      (minutes > 0 && minutes < 1)
    ) {
      setFormError("O prazo deve ser sem prazo ou entre 1 e 120 minutos.");
      return;
    }
    setFormError("");
    setFeedback("");
    setAction("create");
    try {
      await api.post(
        path,
        { title, area: form.area, limit, minutes },
        crypto.randomUUID(),
      );
      setCreating(false);
      setForm({ title: "", area: "", limit: "1", minutes: "10" });
      await reload();
    } catch (caught) {
      setFormError(readableError(caught, "Não foi possível abrir a rodada."));
    } finally {
      setAction("");
    }
  };

  const vote = async (
    round: WorkshopRound,
    cardId: string,
    selected: boolean,
  ) => {
    const mine = new Set(round.mine);
    if (selected && !mine.has(cardId) && mine.size >= round.limit) {
      setError(
        `Esta rodada permite até ${round.limit} ${round.limit === 1 ? "escolha" : "escolhas"} por pessoa.`,
      );
      return;
    }
    setError("");
    setFeedback("");
    setAction("vote:" + cardId);
    try {
      await api.post(
        path + "/" + round.id + "/vote",
        { cardId, selected },
        crypto.randomUUID(),
      );
      setFeedback(
        selected
          ? "Escolha guardada na rodada."
          : "Escolha retirada da rodada.",
      );
      await reload();
    } catch (caught) {
      setError(readableError(caught, "Não foi possível guardar essa escolha."));
    } finally {
      setAction("");
    }
  };

  const close = async (round: WorkshopRound) => {
    setError("");
    setFeedback("");
    setAction("close:" + round.id);
    try {
      await api.post(path + "/" + round.id + "/close", {}, crypto.randomUUID());
      setFeedback("Rodada encerrada. Totais disponíveis para o grupo.");
      await reload();
    } catch (caught) {
      setError(readableError(caught, "Não foi possível encerrar a rodada."));
    } finally {
      setAction("");
    }
  };

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.target instanceof HTMLSelectElement)
      return;
    event.preventDefault();
    event.stopPropagation();
    back();
  };

  return (
    <div
      className="wr-root"
      onKeyDown={keyDown}
      data-state={current ? "open" : "idle"}
    >
      <div className="wr-toolbar">
        <div className="wr-toolbar-status" role="status" aria-live="polite">
          <span
            className={
              current ? "wr-status-dot wr-status-live" : "wr-status-dot"
            }
          />
          {current
            ? "Votação reservada"
            : history.length
              ? "Histórico de rodadas"
              : "Pronto para começar"}
        </div>
        <button
          type="button"
          className="wr-refresh"
          title="Atualizar rodadas"
          aria-label="Atualizar rodadas"
          disabled={loading || !!action}
          onClick={() => void reload()}
        >
          <RefreshCw size={14} className={loading ? "wr-spin" : undefined} />
          <span>Atualizar</span>
        </button>
      </div>

      <div className="wr-feedback" role="status">
        {feedback && (
          <>
            <Check size={15} aria-hidden="true" />
            <span>{feedback}</span>
          </>
        )}
      </div>
      {error && (
        <div className="wr-alert" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{error}</span>
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => setError("")}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {loading && !inbox ? (
        <div className="wr-loading" role="status">
          <RefreshCw size={17} className="wr-spin" />
          Carregando rodadas…
        </div>
      ) : current ? (
        <section
          className="wr-round wr-current-round"
          aria-labelledby="wr-current-title"
        >
          <div className="wr-round-heading">
            <div>
              <span className="wr-kicker">
                <LockKeyhole size={13} /> Em andamento
              </span>
              <h3 id="wr-current-title">{current.title}</h3>
              <p>
                {current.area ? (
                  <>
                    <Layers3 size={13} />
                    {frames.get(current.area) ?? "Área do quadro"}
                    <span className="wr-dot-separator">·</span>
                  </>
                ) : (
                  "Todo o quadro · "
                )}
                {current.items.length}{" "}
                {current.items.length === 1 ? "cartão" : "cartões"} ·{" "}
                {current.limit} {current.limit === 1 ? "escolha" : "escolhas"}{" "}
                por pessoa
              </p>
            </div>
            <div className="wr-round-meta">
              <span className="wr-count-pill">
                <Check size={13} />
                {current.mine.length} de {current.limit}
              </span>
              <span
                className="wr-deadline"
                data-expired={
                  current.endsAt &&
                  formatRemaining(current.endsAt, serverOffset, now) ===
                    "Prazo atingido"
                }
              >
                <Clock3 size={13} />
                {formatRemaining(current.endsAt, serverOffset, now)}
              </span>
            </div>
          </div>
          <RoundPrivacyNote open />
          <p className="wr-deadline-help">
            O temporizador da oficina não altera o prazo da rodada.
          </p>
          {current.endsAt &&
          formatRemaining(current.endsAt, serverOffset, now) ===
            "Prazo atingido" ? (
            <p className="wr-limit-note" role="status">
              Prazo atingido. Aguarde a confirmação do servidor ou atualize para
              ver o resultado.
            </p>
          ) : current.mine.length >= current.limit ? (
            <p className="wr-limit-note">
              Para trocar de cartão, retire uma escolha.
            </p>
          ) : null}
          <div className="wr-items" role="list" aria-label="Cartões da rodada">
            {current.items.map((item) => {
              const selected = current.mine.includes(item.id);
              const busy = action === "vote:" + item.id;
              return (
                <div className="wr-item-row" key={item.id} role="listitem">
                  <RoundItemLink
                    item={item}
                    cards={cardsById}
                    pages={pages}
                    locate={locate}
                    locateDrawing={locateDrawing}
                  />
                  <button
                    type="button"
                    className="wr-choice"
                    aria-label={`${selected ? "Retirar escolha de" : "Escolher"} ${itemText(item, pages)}`}
                    aria-pressed={selected}
                    disabled={
                      !!action ||
                      (current.endsAt !== null &&
                        formatRemaining(current.endsAt, serverOffset, now) ===
                          "Prazo atingido")
                    }
                    title={
                      selected ? "Retirar escolha" : "Escolher este cartão"
                    }
                    onClick={() => void vote(current, item.id, !selected)}
                  >
                    {busy ? (
                      <RefreshCw size={14} className="wr-spin" />
                    ) : selected ? (
                      <Check size={15} />
                    ) : (
                      <span className="wr-choice-ring" />
                    )}
                    <span className="wr-choice-label">
                      {busy
                        ? "Guardando…"
                        : selected
                          ? "Escolhido"
                          : "Escolher"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          {!current.items.length && (
            <p className="wr-empty">Nenhum cartão foi incluído nesta rodada.</p>
          )}
          {current.canClose && (
            <div className="wr-round-footer">
              <button
                type="button"
                className="wr-secondary"
                disabled={!!action}
                onClick={() => void close(current)}
              >
                {action === "close:" + current.id ? (
                  <RefreshCw size={14} className="wr-spin" />
                ) : (
                  <Check size={14} />
                )}
                Encerrar rodada
              </button>
            </div>
          )}
        </section>
      ) : history.length && !creating ? (
        <button
          className="wr-secondary"
          type="button"
          onClick={() => setCreating(true)}
        >
          <Plus size={15} />
          Nova rodada
        </button>
      ) : (
        <>
          {history.length > 0 && (
            <button
              className="wr-secondary"
              type="button"
              onClick={() => setCreating(false)}
            >
              Voltar aos resultados
            </button>
          )}
          <CreateRound
            form={form}
            setForm={(next) => {
              setForm(next);
              setFormError("");
            }}
            areas={inbox?.candidates?.areas ?? areas}
            maxCards={availableCards}
            busy={action === "create"}
            error={formError}
            onSubmit={submit}
          />
        </>
      )}

      {!!history.length && (
        <section className="wr-history" aria-labelledby="wr-history-title">
          <div className="wr-history-heading">
            <div>
              <span className="wr-kicker">
                <History size={13} /> Memória da oficina
              </span>
              <h3 id="wr-history-title">Rodadas encerradas</h3>
            </div>
            <span className="wr-history-count">{history.length}</span>
          </div>
          <div className="wr-history-list">
            {history.map((round) => {
              const items = [...round.items].sort(
                (a, b) =>
                  (b.count ?? 0) - (a.count ?? 0) ||
                  itemText(a, pages).localeCompare(itemText(b, pages)),
              );
              const max = Math.max(1, ...items.map((item) => item.count ?? 0));
              const total = items.reduce(
                (sum, item) => sum + (item.count ?? 0),
                0,
              );
              return (
                <article className="wr-history-card" key={round.id}>
                  <div className="wr-history-card-heading">
                    <div>
                      <h4>{round.title}</h4>
                      <p>
                        {round.area ? (
                          <>
                            <Layers3 size={12} />
                            {frames.get(round.area) ?? "Área do quadro"}
                            <span className="wr-dot-separator">·</span>
                          </>
                        ) : null}
                        Encerrada{" "}
                        {formatDate(c, round.closedAt ?? round.createdAt)}
                      </p>
                    </div>
                    <span
                      className="wr-total-votes"
                      title="Total de escolhas registradas"
                    >
                      {total} {total === 1 ? "escolha" : "escolhas"}
                    </span>
                  </div>
                  <div
                    className="wr-results"
                    role="list"
                    aria-label={`Resultados de ${round.title}`}
                  >
                    {items.map((item) => {
                      const count = item.count ?? 0;
                      return (
                        <div
                          className="wr-result-row"
                          key={item.id}
                          role="listitem"
                        >
                          <RoundItemLink
                            item={item}
                            cards={cardsById}
                            pages={pages}
                            locate={locate}
                            locateDrawing={locateDrawing}
                          />
                          <div
                            className="wr-result-meter"
                            aria-label={`${count} ${count === 1 ? "escolha" : "escolhas"}`}
                          >
                            <span>
                              <i
                                style={{
                                  width: `${Math.round((count / max) * 100)}%`,
                                }}
                              />
                            </span>
                            <strong>{count}</strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {!round.items.length && (
                    <p className="wr-empty">Nenhuma escolha registrada.</p>
                  )}
                  <RoundPrivacyNote open={false} />
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
