import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { contextPath } from "./transport";
import "./memory.css";

type Props = {
  c: FeatureContext;
  sharedMode: boolean;
  seed?: string;
  onBack: () => void;
  onChange: () => void;
};
type Note = { id: string; text: string; at: string };
type Kind = "question" | "observation";
type Snapshot = {
  circleId: string;
  circle: string;
  revision: string;
  personal: Note[];
  collective: (Note & { author: string; mine: boolean; kind: Kind })[];
  canShare: boolean;
};
type Draft =
  | { action: "remember"; text: string }
  | { action: "edit"; id: string; text: string }
  | { action: "share"; text: string; kind: Kind };
type Operation = Draft | { action: "withdraw" | "forget"; id: string };
export function MemoryPanel(props: Props) {
  const { c, sharedMode } = props;
  const path = contextPath(c).replace("/lume/context", "/lume/memory");
  const url =
    path + (sharedMode ? (path.includes("?") ? "&" : "?") + "shared=1" : "");
  const scope = [
    url,
    c.session.account.id,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
  ];
  const key = JSON.stringify(scope);
  const initialSeed = useRef(props.seed);
  useEffect(() => {
    initialSeed.current = undefined;
  }, []);
  return (
    <ScopedPanel key={key} {...props} url={url} seed={initialSeed.current} />
  );
}

function ScopedPanel({
  c,
  url,
  seed,
  sharedMode,
  onBack,
  onChange,
}: Props & { url: string }) {
  const [data, setData] = useState<Snapshot>();
  const [circle, setCircle] = useState(sharedMode);
  const [draft, setDraft] = useState<Draft | undefined>(() =>
    !sharedMode && seed ? { action: "remember", text: seed } : undefined,
  );
  const [confirm, setConfirm] = useState<Operation>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);

  async function load(op?: Operation) {
    if (active.current || (op && (!data || sharedMode))) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        cache: "no-store",
        ...(op && data
          ? {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": c.session.csrfToken,
                "Idempotency-Key": crypto.randomUUID(),
              },
              body: JSON.stringify({
                circleId: data.circleId,
                revision: data.revision,
                ...op,
              }),
            }
          : {}),
      });
      if (!res.ok) throw Error();
      const next: Snapshot = (await res.json()).data;
      if (controller.signal.aborted) return;
      setData(next);
      if (
        !op &&
        data &&
        (next.circleId !== data.circleId ||
          next.revision !== data.revision ||
          next.canShare !== data.canShare)
      ) {
        cancel();
        setNotice(
          "A memória mudou. Confira a versão atual antes de continuar.",
        );
      }
      if (op) {
        setCircle(op.action === "share" || op.action === "withdraw");
        setDraft(undefined);
        setConfirm(undefined);
        setNotice(
          {
            remember: "Lembrança salva.",
            edit: "Lembrança atualizada.",
            forget: "Lembrança apagada.",
            share: "Compartilhado com o círculo.",
            withdraw: "Retirado da memória do círculo.",
          }[op.action],
        );
        onChange();
      }
    } catch {
      if (!controller.signal.aborted) {
        setError(
          op
            ? "Não consegui confirmar a alteração. Recarregue a memória para conferir."
            : "Não consegui carregar a memória.",
        );
        setData(undefined);
        setConfirm(undefined);
        setDraft(undefined);
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    void load();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [url]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const focus = () => void load();
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [data, url]);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [draft?.action, confirm, circle, notice]);
  function share() {
    setNotice("");
    setDraft({ action: "share", kind: "question", text: "" });
  }
  function cancel() {
    setConfirm(undefined);
    setDraft(undefined);
  }
  const removal =
    confirm && (confirm.action === "forget" || confirm.action === "withdraw")
      ? confirm
      : undefined;
  return (
    <section
      ref={panel}
      aria-label="Memória da Lume"
      className="lu-log lu-memory"
      aria-busy={busy}
    >
      <div className="lu-row">
        <button disabled={busy} onClick={onBack}>
          ← Voltar
        </button>
        <strong>Memória da Lume</strong>
      </div>
      {error && (
        <>
          <p role="alert">{error}</p>
          <button onClick={() => void load()}>Recarregar</button>
        </>
      )}
      {!data && busy && <p role="status">Carregando…</p>}
      {data && (
        <>
          {notice && <p role="status">{notice}</p>}
          {confirm?.action === "share" ? (
            <>
              <strong>O que o círculo vai ver</strong>
              <article>
                <small>
                  {confirm.kind === "question" ? "Pergunta" : "Observação"} ·{" "}
                  {c.session.account.displayName} · {data.circle}
                </small>
                <p dir="auto">{confirm.text}</p>
              </article>
              <p>
                Participantes atuais e futuros de {data.circle} poderão ler.
                Mesmo sem nomes, detalhes podem identificar pessoas. Retirar
                depois não desfaz leituras anteriores.
              </p>
              <div className="lu-memory-actions">
                <button
                  className="lu-memory-main"
                  disabled={busy}
                  onClick={() => void load(confirm)}
                >
                  Confirmar e compartilhar
                </button>
                <button disabled={busy} onClick={() => setConfirm(undefined)}>
                  Editar
                </button>
                <button disabled={busy} onClick={cancel}>
                  Cancelar
                </button>
              </div>
            </>
          ) : removal ? (
            <>
              <strong>
                {removal.action === "forget"
                  ? "Apagar esta lembrança?"
                  : "Retirar do círculo?"}
              </strong>
              <p>
                {
                  (removal.action === "forget"
                    ? data.personal
                    : data.collective
                  ).find((n) => n.id === removal.id)?.text
                }
              </p>
              <p>
                {removal.action === "forget"
                  ? "A conversa original continua no histórico. O que você compartilhou com o círculo permanece lá."
                  : "Respostas que usaram essa memória ficarão ocultas no histórico. Quem já leu pode ter guardado uma cópia."}
              </p>
              <button disabled={busy} onClick={() => void load(removal)}>
                {removal.action === "forget"
                  ? "Confirmar exclusão"
                  : "Confirmar retirada"}
              </button>
              <button disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </>
          ) : draft ? (
            <>
              <strong>
                {draft.action === "share"
                  ? `Levar ao círculo · ${data.circle}`
                  : "Só para mim"}
              </strong>
              {draft.action === "share" ? (
                <>
                  <p>
                    Escreva um novo texto sem detalhes que identifiquem alguém.
                    A lembrança e a conversa ficam privadas.
                  </p>
                  <div className="lu-memory-actions">
                    {(["question", "observation"] as const).map((kind) => (
                      <button
                        key={kind}
                        aria-pressed={kind === draft.kind}
                        onClick={() => setDraft({ ...draft, kind })}
                      >
                        {kind === "question" ? "Pergunta" : "Observação"}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p>
                  A Lume poderá usar esta lembrança nas suas conversas privadas
                  no círculo {data.circle}.
                </p>
              )}
              <label>
                {draft.action === "share"
                  ? "Texto para o círculo"
                  : "Lembrança privada"}
                <textarea
                  autoFocus
                  disabled={busy}
                  value={draft.text}
                  maxLength={600}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                  rows={4}
                />
              </label>
              <small>{draft.text.length}/600</small>
              <div className="lu-memory-actions">
                <button
                  className="lu-memory-main"
                  disabled={
                    busy || !draft.text.trim() || draft.text.length > 600
                  }
                  onClick={() => {
                    const op = { ...draft, text: draft.text.trim() };
                    if (op.action === "share") setConfirm(op);
                    else void load(op);
                  }}
                >
                  {draft.action === "share" ? "Revisar" : "Salvar lembrança"}
                </button>
                <button disabled={busy} onClick={cancel}>
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <>
              {!sharedMode && (
                <div className="lu-memory-actions">
                  {[false, true].map((v) => (
                    <button
                      key={String(v)}
                      aria-pressed={circle === v}
                      onClick={() => {
                        setNotice("");
                        setCircle(v);
                      }}
                    >
                      {v ? "Círculo" : "Só para mim"}
                    </button>
                  ))}
                </div>
              )}
              {circle ? (
                <>
                  <strong>{data.circle}</strong>
                  <p>Relatos e perguntas podem divergir. Não são acordos.</p>
                  {!sharedMode && data.canShare && (
                    <button className="lu-memory-main" onClick={share}>
                      Levar ao círculo
                    </button>
                  )}
                  {!data.collective.length && (
                    <p>Nada compartilhado aqui ainda.</p>
                  )}
                  {data.collective.map((n) => (
                    <article key={n.id}>
                      <small>
                        {n.kind === "question" ? "Pergunta" : "Observação"} ·{" "}
                        {n.author}
                      </small>
                      <p dir="auto">{n.text}</p>
                      {!sharedMode && n.mine && (
                        <button
                          onClick={() =>
                            setConfirm({ action: "withdraw", id: n.id })
                          }
                        >
                          Retirar
                        </button>
                      )}
                    </article>
                  ))}
                </>
              ) : (
                <>
                  <button
                    className="lu-memory-main"
                    onClick={() => {
                      setNotice("");
                      setDraft({ action: "remember", text: "" });
                    }}
                  >
                    Nova lembrança
                  </button>
                  {!data.personal.length && (
                    <p>
                      Você escolhe o que guardar para suas próximas conversas
                      privadas.
                    </p>
                  )}
                  {data.personal.map((n) => (
                    <article key={n.id}>
                      <p dir="auto">{n.text}</p>
                      <div className="lu-memory-actions">
                        <button
                          onClick={() => {
                            setNotice("");
                            setDraft({
                              action: "edit",
                              id: n.id,
                              text: n.text,
                            });
                          }}
                        >
                          Editar
                        </button>
                        <button
                          onClick={() =>
                            setConfirm({ action: "forget", id: n.id })
                          }
                        >
                          Apagar
                        </button>
                        {data.canShare && (
                          <button onClick={share}>Levar ao círculo</button>
                        )}
                      </div>
                    </article>
                  ))}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
