import { useLayoutEffect, useRef, useState } from "react";
import {
  FilePlus2,
  StickyNote,
  X,
  ArrowLeft,
  LockKeyhole,
  Users,
} from "lucide-react";
import type { Doc } from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { hydrate, service, type Room } from "./model";
import { type Point } from "./boardModel";
import "./BoardBranch.css";
export type Branch = { from: string; position: Point; screen: Point };
export function BoardBranch({
  branch,
  available,
  context,
  board,
  doc,
  close,
  sticky,
  created,
}: {
  branch: Branch;
  available: boolean;
  context?: FeatureContext;
  board?: Room;
  doc: Doc;
  close: () => void;
  sticky: () => void;
  created?: (id: string, cardId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [page, choose] = useState(false),
    [busy, pending] = useState(false),
    [error, report] = useState("");
  const command = useRef<{ title: string; key: string } | null>(null);
  useLayoutEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useLayoutEffect(() => {
    const d = dialog.current!;
    function place() {
      const box = d.getBoundingClientRect();
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      d.style.maxHeight = Math.max(80, height - 20) + "px";
      d.style.left =
        Math.max(
          left + 10,
          Math.min(
            left + width - box.width - 10,
            branch.screen.x - box.width / 2,
          ),
        ) + "px";
      d.style.top =
        Math.max(
          top + 10,
          Math.min(
            top + height - box.height - 10,
            branch.screen.y - box.height / 2,
          ),
        ) + "px";
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(d);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    if (page) input.current?.focus();
    else d.querySelector<HTMLButtonElement>(".mare-branch-choice")?.focus();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [page, branch]);
  async function save() {
    const title = input.current?.value.trim();
    if (!context || !board || !created || busy || !title) return;
    // A room event can arrive before an interrupted POST is acknowledged.
    // Replaying the original payload is safe even if its new card now occupies the drop.
    if (!available && command.current?.title !== title) return;
    if (command.current?.title !== title)
      command.current = { title, key: crypto.randomUUID() };
    pending(true);
    report("");
    try {
      const r = await service(context).post<{
        id: string;
        cardId: string;
        update: string;
      }>(
        "/rooms/" + board.id + "/linked-page",
        { title, from: branch.from, ...branch.position },
        command.current.key,
      );
      if (!dialog.current) return;
      hydrate(doc, [r.update]);
      created(r.id, r.cardId);
      close();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "VERSION_CONFLICT" || code === "INVALID_REQUEST")
        command.current = null;
      report(
        code === "VERSION_CONFLICT"
          ? "O quadro mudou. Aguarde a sincronização ou escolha outro espaço."
          : "Não foi possível confirmar a criação. Confira a conexão e tente de novo.",
      );
    } finally {
      pending(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="mare-branch"
      aria-label="Criar e conectar"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div>
        <header>
          {page && (
            <button
              aria-label="Voltar às opções"
              disabled={busy}
              onClick={() => {
                report("");
                choose(false);
              }}
            >
              <ArrowLeft size={15} />
            </button>
          )}
          <strong>{page ? "Nova página" : "Criar e conectar"}</strong>
          <button aria-label="Cancelar conexão" disabled={busy} onClick={close}>
            <X size={16} />
          </button>
        </header>
        {!available && !command.current ? (
          <p role="alert">
            A origem ou o espaço mudou. Escolha outro ponto no quadro.
          </p>
        ) : page && board ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input
              aria-label="Título da página"
              placeholder="Título da página"
              ref={input}
              maxLength={200}
              required
              pattern=".*\S.*"
              readOnly={!available && !!command.current}
              disabled={busy}
            />
            <p>
              {board.personal ? <LockKeyhole size={14} /> : <Users size={14} />}{" "}
              {board.personal ? "Só você" : "Toda a organização"}
            </p>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={busy}>
              {busy
                ? "Criando…"
                : error && command.current
                  ? "Confirmar novamente"
                  : "Criar e abrir"}
            </button>
          </form>
        ) : (
          <>
            <button className="mare-branch-choice" onClick={sticky}>
              <StickyNote size={19} />
              Nova nota
            </button>
            {created && board && context && (
              <button
                className="mare-branch-choice"
                onClick={() => choose(true)}
              >
                <FilePlus2 size={19} />
                Nova página
              </button>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
