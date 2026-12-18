import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Eye,
  LockKeyhole,
  Check,
  AlertCircle,
  ThumbsUp,
  Vote,
} from "lucide-react";
import { voteRows, type Tally } from "../../../../packages/content/board-votes";
import type { Card } from "./boardModel";
import { service, type Room } from "./model";
import type { RoundPulse } from "../../../../packages/contracts/workshop-rounds";
import type { FeatureContext } from "../../feature-contract";
import { WorkshopRounds } from "./WorkshopRounds";
import "./BoardVotes.css";

export function BoardVotes({
  onReservedPanel,
  context,
  roomId,
  cards,
  rooms,
  frames,
  tally,
  vote,
  record,
  locate,
  locateDrawing,
}: {
  onReservedPanel?: (active: boolean) => void;
  context?: FeatureContext;
  roomId?: string;
  cards: Card[];
  rooms: Room[];
  frames: { get: (id: string) => string | undefined };
  tally: Tally;
  record?: (
    area: string,
    pages: Map<string, string>,
    available: boolean,
  ) => React.ReactNode;
  vote?: (id: string) => void;
  locate?: (card: Card) => void;
  locateDrawing?: (id: string) => void;
}) {
  const [mode, setMode] = useState<
    "closed" | "checking" | "unknown" | "public" | "rounds"
  >("closed");
  const open = mode !== "closed";
  const rounds = mode === "rounds";
  const protectedPanel = open && mode !== "public";
  const api = useMemo(() => context && service(context), [context]);
  // Switching to identified voting is explicit and applies to this round only.
  const optedOut = useRef<string | null>(null);
  const [latestId, setLatestId] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!api || !roomId || (mode !== "checking" && mode !== "public")) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const check = async () => {
      try {
        const pulse = await api.get<RoundPulse>(
          "/rooms/" + roomId + "/rounds/pulse",
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const active =
          pulse.latest && !pulse.latest.closed ? pulse.latest.id : null;
        setLatestId(active);
        if (active && active !== optedOut.current) {
          setMode("rounds");
          return;
        }
        if (mode === "checking") setMode("public");
      } catch {
        if (controller.signal.aborted) return;
        if (mode === "checking") setMode("unknown");
      }
      if (mode === "public") timer = window.setTimeout(check, 3500);
    };
    if (mode === "checking") void check();
    else timer = window.setTimeout(check, 3500);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [api, roomId, mode]);
  const [feedback, setFeedback] = useState("");
  const [voteError, setVoteError] = useState(false);
  useLayoutEffect(() => {
    if (!protectedPanel) return;
    onReservedPanel?.(true);
    return () => onReservedPanel?.(false);
  }, [protectedPanel, onReservedPanel]);
  const entry = useRef<HTMLButtonElement>(null);
  function leaveRounds() {
    optedOut.current = latestId;
    setMode("public");
    requestAnimationFrame(() => entry.current?.focus());
  }

  const [ranked, rank] = useState(false);
  const [scope, filter] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = back.current?.closest<HTMLElement>(".bv-panel");
    const board = panel?.closest<HTMLElement>(".mare-board");
    if (!panel || !board) return;
    const resize = () => {
      const remaining =
        board.getBoundingClientRect().bottom -
        panel.getBoundingClientRect().top;
      panel.style.setProperty(
        "--bv-height",
        Math.max(160, Math.floor(remaining) - 26) + "px",
      );
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(board);
    return () => observer.disconnect();
  }, [open]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.scrollTop = 0;
    if (mode === "rounds") back.current?.focus({ preventScroll: true });
  }, [mode]);
  const frame = (card: Card) => String(card.map.get("frameId") ?? "");
  const groups = Array.from(new Set(cards.map(frame))).filter(
    (id) => id && frames.get(id),
  );
  const current = groups.includes(scope) ? scope : "";
  const subset = current ? cards.filter((c) => frame(c) === current) : cards;
  const total = subset.reduce(
    (n, card) => n + (tally.get(card.id)?.count ?? 0),
    0,
  );
  const count = total + " " + (total === 1 ? "voto" : "votos");
  function toggle(next: boolean) {
    optedOut.current = null;
    setLatestId(null);
    setMode(next ? (api && roomId ? "checking" : "public") : "closed");
    setFeedback("");
    if (!next) {
      filter("");
      rank(false);
    }
    requestAnimationFrame(() =>
      (next ? back : trigger).current?.focus({ preventScroll: true }),
    );
  }
  if (!open)
    return (
      <button
        className="bv-start"
        ref={trigger}
        aria-label="Votação"
        onClick={() => toggle(true)}
      >
        <Vote size={17} />
        Votação<span>Rodadas e voto aberto</span>
        <ChevronRight size={15} />
      </button>
    );
  const rows = voteRows(subset, tally, ranked);
  const pages = new Map(
    rooms.filter((r) => r.kind === "page").map((r) => [r.id, r.title]),
  );
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section
      className="bv-panel"
      ref={panelRef}
      aria-label="Votação"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" && !(e.target instanceof HTMLSelectElement)) {
          e.preventDefault();
          toggle(false);
        }
      }}
    >
      <header>
        <button
          ref={back}
          aria-label="Voltar à oficina"
          onClick={() => toggle(false)}
        >
          <ArrowLeft size={17} />
        </button>
        <strong>{rounds ? "Rodadas" : "Votação"}</strong>
        {mode === "public" && <span role="status">{count}</span>}
        {rounds && (
          <button type="button" className="bv-public" onClick={leaveRounds}>
            <Eye size={15} aria-hidden="true" />
            Ir ao voto aberto
          </button>
        )}
      </header>
      {mode === "checking" ? (
        <p className="bv-check" role="status">
          Verificando se há uma rodada em andamento…
        </p>
      ) : mode === "unknown" ? (
        <div className="bv-check">
          <p role="alert">Não foi possível consultar as rodadas reservadas.</p>
          <button type="button" onClick={() => setMode("checking")}>
            Tentar novamente
          </button>
          <button type="button" onClick={leaveRounds}>
            <Eye size={15} aria-hidden="true" />
            Usar voto identificado
          </button>
        </div>
      ) : rounds && context && roomId ? (
        <WorkshopRounds
          key={roomId}
          c={context}
          roomId={roomId}
          cards={cards}
          rooms={rooms}
          frames={frames}
          locate={locate}
          locateDrawing={locateDrawing}
          back={() => toggle(false)}
          onActive={setLatestId}
        />
      ) : (
        <>
          <div className="bv-mode-note">
            <span className="bv-mode-label">
              <Eye size={14} aria-hidden="true" /> Votação aberta
            </span>
            <p>
              Seu voto é identificado e o grupo vê o total na hora. Um voto por
              cartão, sem prazo.
            </p>
          </div>
          {context && roomId && (
            <button
              className="bv-rounds"
              aria-label="Rodadas"
              ref={entry}
              onClick={() => {
                setFeedback("");
                setMode("rounds");
                requestAnimationFrame(() => back.current?.focus());
              }}
            >
              <LockKeyhole size={16} aria-hidden="true" />
              <span>
                <strong>Rodadas</strong>
                <small>
                  {latestId
                    ? "Voltar à votação reservada"
                    : "Escolhas reservadas"}
                </small>
              </span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
          <div className="bv-switch">
            {["Votar", "Resultados"].map((text, i) => (
              <button
                key={text}
                aria-pressed={ranked === !!i}
                onClick={() => rank(!!i)}
              >
                {text}
              </button>
            ))}
          </div>
          {!!groups.length && (
            <label className="bv-area">
              <select
                aria-label="Área da votação"
                value={current}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">Todo o quadro · {cards.length}</option>
                {groups.map((id) => (
                  <option key={id} value={id}>
                    {frames.get(id)} ·{" "}
                    {cards.filter((c) => frame(c) === id).length}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="bv-feedback" role={voteError ? "alert" : "status"}>
            {feedback && (
              <>
                {voteError ? (
                  <AlertCircle size={14} aria-hidden="true" />
                ) : (
                  <Check size={14} aria-hidden="true" />
                )}
                <span>{feedback}</span>
              </>
            )}
          </div>
          <ol
            key={current + ranked}
            aria-label={ranked ? "Resultados por votos" : "Cartões para votar"}
          >
            {rows.map(({ card, count, mine }) => {
              const title = card.pageId
                ? (pages.get(card.pageId) ?? "Página indisponível")
                : card.body.trim() || "Nota sem texto";
              return (
                <li key={card.id}>
                  <button
                    className="bv-locate"
                    disabled={!locate}
                    title={title}
                    aria-label={"Localizar " + title}
                    onClick={() => locate?.(card)}
                  >
                    {card.pageId ? (
                      <FileText size={15} />
                    ) : (
                      <i data-color={card.color} />
                    )}
                    <span>{title}</span>
                    {ranked && (
                      <b aria-hidden="true">
                        <i style={{ width: (100 * count) / max + "%" }} />
                      </b>
                    )}
                  </button>
                  {ranked ? (
                    <strong
                      aria-label={count + (count === 1 ? " voto" : " votos")}
                    >
                      {count}
                    </strong>
                  ) : (
                    <button
                      className="bv-pick"
                      aria-pressed={mine}
                      disabled={!vote}
                      title={mine ? "Retirar voto" : "Votar"}
                      aria-label={
                        (mine ? "Retirar voto de " : "Votar em ") + title
                      }
                      onClick={() => {
                        try {
                          vote?.(card.id);
                          setVoteError(false);
                          setFeedback(
                            mine
                              ? "Voto retirado neste quadro."
                              : "Voto marcado neste quadro.",
                          );
                        } catch {
                          setVoteError(true);
                          setFeedback(
                            "Não foi possível alterar o voto. Tente novamente.",
                          );
                        }
                      }}
                    >
                      <ThumbsUp size={14} />
                      {mine && <Check size={12} aria-hidden="true" />}
                      {count}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {!rows.length && <p>Adicione notas ou páginas para votar.</p>}
          {ranked && record?.(current, pages, total > 0)}
        </>
      )}
    </section>
  );
}
