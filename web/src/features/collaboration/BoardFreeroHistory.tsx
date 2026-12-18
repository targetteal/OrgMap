import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { History, RotateCcw, X } from "lucide-react";
import { replyToDrawingImage, type DrawingService } from "./BoardFreeroSync";
import "./BoardFreeroHistory.css";

type Timeline = Awaited<ReturnType<DrawingService["history"]>>;
const date = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function BoardFreeroHistory({
  api,
  html,
  memberId,
  close,
  blocked,
  settled,
  refresh,
}: {
  api: DrawingService;
  html: string;
  memberId?: string;
  close: () => void;
  blocked: boolean;
  settled: () => Promise<boolean>;
  refresh: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [timeline, setTimeline] = useState<Timeline>();
  const [selected, select] = useState("");
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const live = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    live.current = true;
    dialog.showModal();
    return () => {
      live.current = false;
      dialog.close();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api
      .history(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setTimeline(data);
        select(data.items[0]?.revision ?? "");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Não foi possível consultar o histórico.");
      });
    return () => controller.abort();
  }, [api, attempt]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { port1, port2 } = new MessageChannel();
    const el = frame.current!;
    const timeout = setTimeout(() => {
      if (!signal.aborted)
        setError("A prévia demorou para abrir. Tente novamente.");
    }, 15000);
    api
      .version(selected, signal)
      .then(({ bytes }) => {
        if (signal.aborted) return;
        port1.onmessage = ({ data }) => {
          if (signal.aborted) return;
          if (data?.type === "image-read") {
            void replyToDrawingImage(api, port1, data, false);
            return;
          }
          if (data === "init")
            port1.postMessage({ history: true, bytes, pages: [] }, [
              bytes.buffer,
            ]);
          if (data === "ready" || data === "failed") {
            clearTimeout(timeout);
            if (data === "ready") setReady(true);
            else setError("Não foi possível exibir esta versão.");
          }
        };
        el.onload = () => {
          if (!signal.aborted)
            el.contentWindow?.postMessage("native-init", "*", [port2]);
        };
        el.srcdoc = html;
      })
      .catch(() => {
        if (!signal.aborted) {
          clearTimeout(timeout);
          setError("Versão indisponível. Atualize o histórico.");
        }
      });
    return () => {
      controller.abort();
      clearTimeout(timeout);
      port1.close();
      port2.close();
      el.onload = null;
    };
  }, [selected, api, html]);
  function reload() {
    setTimeline(undefined);
    setReady(false);
    select("");
    setConfirm(false);
    setError("");
    retry((n) => n + 1);
  }
  function dismiss() {
    if (saving) return;
    if (confirm) setConfirm(false);
    else close();
  }
  async function restore() {
    if (
      !ready ||
      !confirm ||
      !timeline?.canRestore ||
      blocked ||
      saving ||
      error
    )
      return;
    setSaving(true);
    try {
      if (!(await settled())) {
        setError("Aguarde o envio das suas edições e atualize o histórico.");
        return;
      }
      if (!live.current) return;
      const result = await api.restoreVersion(selected, timeline.revision);
      if (!live.current) return;
      setNotice(
        "Versão " +
          selected +
          " restaurada como versão " +
          result.revision +
          ".",
      );
      refresh();
      reload();
    } catch (e) {
      if (!live.current) return;
      const code = (e as { code?: string }).code;
      setError(
        code === "VERSION_CONFLICT"
          ? "O desenho mudou. Atualize o histórico e revise as alterações antes de restaurar."
          : code === "ACTION_DENIED"
            ? "Você não pode restaurar versões deste quadro."
            : "Não foi possível confirmar a restauração. Atualize o histórico.",
      );
    } finally {
      if (live.current) {
        setSaving(false);
        setConfirm(false);
      }
    }
  }
  return (
    <dialog
      className="bf-history"
      ref={ref}
      aria-label="Histórico da equipe"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      }}
    >
      <div className="bf-h-head">
        <History size={20} />
        <h2>Histórico da equipe</h2>
        <button disabled={saving} aria-label="Fechar histórico" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {notice && (
        <p className="bf-h-notice" role="status">
          {notice}
        </p>
      )}
      {error ? (
        <div className="bf-h-empty">
          <p role="alert">{error}</p>
          <button onClick={reload}>Atualizar histórico</button>
        </div>
      ) : !timeline ? (
        <p role="status">Consultando versões…</p>
      ) : !timeline.items.length ? (
        <div className="bf-h-empty">Ainda não há versões anteriores.</div>
      ) : (
        <>
          <div className="bf-h-body">
            <div
              className="bf-h-list"
              aria-label="Versões anteriores"
              role="group"
            >
              {timeline.items.map((item) => (
                <button
                  key={item.revision}
                  disabled={saving || confirm}
                  aria-pressed={item.revision === selected}
                  onClick={() => {
                    if (item.revision !== selected) {
                      setReady(false);
                      select(item.revision);
                      setNotice("");
                    }
                  }}
                >
                  <strong>Versão {item.revision}</strong>
                  <span>
                    {item.at && Number.isFinite(Date.parse(item.at))
                      ? date.format(new Date(item.at))
                      : "Data indisponível"}
                  </span>
                  {item.authorId && item.authorId === memberId && (
                    <small>Você</small>
                  )}
                </button>
              ))}
            </div>
            <div className="bf-h-scene">
              {/* Chromium can suspend animation frames in a hidden sandbox.
                  The preview signals readiness after its first zoom frame. */}
              {!ready && <span className="bf-h-loading" role="status">Abrindo prévia…</span>}
              <iframe
                key={selected}
                ref={frame}
                inert
                sandbox="allow-scripts"
                title={"Prévia da versão " + selected}
                aria-hidden={!ready}
              />
            </div>
          </div>
          <footer>
            <p>
              {confirm
                ? "Restaurar a versão " +
                  selected +
                  " para toda a equipe? A versão atual (" +
                  timeline.revision +
                  ") ficará no histórico."
                : blocked && timeline.canRestore
                  ? "Aguarde a sincronização antes de restaurar."
                  : "Prévia da versão " +
                    selected +
                    " · Atual " +
                    timeline.revision +
                    " · Sem conteúdo das páginas da Base."}
            </p>
            {timeline.canRestore && (
              <div>
                <button
                  key={confirm ? "confirm" : "start"}
                  className="bf-h-primary"
                  disabled={blocked || !ready || saving}
                  onClick={() => (confirm ? void restore() : setConfirm(true))}
                >
                  <RotateCcw size={15} />
                  {saving
                    ? "Restaurando…"
                    : confirm
                      ? "Confirmar restauração"
                      : "Restaurar versão"}
                </button>
                {confirm && (
                  <button autoFocus disabled={saving} onClick={dismiss}>
                    Cancelar
                  </button>
                )}
              </div>
            )}
          </footer>
        </>
      )}
    </dialog>
  );
}
