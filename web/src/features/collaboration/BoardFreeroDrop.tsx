import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpen, FileText, PanelsTopLeft } from "lucide-react";
import { readPreview } from "./PreviewBatch";
import type { PageHost } from "./BoardFreeroPages";
import type { Card, Point } from "./boardModel";
import { paths } from "./metadata";

export type PageDrop = Point & { id: string };
// A drop is a suggestion from the isolated editor. Only the host can resolve
// a page, check current access and ask the person to change the shared board.
export function pageDrop(data: unknown, origin: string): PageDrop | undefined {
  if (!data || typeof data !== "object") return;
  const { url, x, y } = data as Record<string, unknown>;
  if (
    typeof url !== "string" ||
    url.length > 4096 ||
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  )
    return;
  try {
    const link = new URL(url);
    const [prefix, id, ...rest] = link.pathname.slice(1).split("/");
    if (
      link.origin !== origin ||
      link.username ||
      link.password ||
      "/" + prefix !== paths.pages ||
      (rest.length > 0 && rest.join("/") !== "") ||
      !id ||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
    )
      return;
    return { id: id.toLowerCase(), x, y };
  } catch {
    return;
  }
}
export function BoardFreeroDrop({
  drop,
  host,
  cards,
  close,
}: {
  drop: PageDrop;
  host: PageHost;
  cards: Card[];
  close: (card?: Card) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<
    "checking" | "ready" | "denied" | "failed"
  >("checking");
  const room = host.rooms.find(
    (r) => r.id === host.roomId && r.kind === "board",
  );
  const page = host.rooms.find(
    (r) =>
      r.id === drop.id && r.kind === "page" && (!r.personal || room?.personal),
  );
  const allowed = !!room && !!page && !!host.dropPage;
  const exists = cards.some((c) => c.pageId === drop.id);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!allowed || !host.context) return;
    const controller = new AbortController();
    void readPreview(host.context, drop.id, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted)
          setState(result?.preview?.state === "ready" ? "ready" : "denied");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("denied");
      });
    return () => controller.abort();
  }, [allowed, drop.id, host.context]);
  const denied = !allowed || state === "denied";
  return (
    <dialog
      ref={ref}
      className="bf-positions bf-page-drop"
      aria-label="Vincular página"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <h2>
        <BookOpen size={20} />
        {exists && !denied ? "Localizar página" : "Vincular página da Base"}
      </h2>
      {denied ? (
        <p role="alert">Não foi possível vincular esta página ao quadro.</p>
      ) : state === "checking" ? (
        <p role="status">Verificando acesso…</p>
      ) : state === "failed" ? (
        <p role="alert">
          Não foi possível posicionar o cartão. Confira o espaço disponível.
        </p>
      ) : (
        <>
          <div className="bf-drop-route">
            <div>
              <FileText size={18} />
              <span>
                <small>Página</small>
                <strong>{page.title}</strong>
              </span>
            </div>
            <div>
              <PanelsTopLeft size={18} />
              <span>
                <small>
                  {room?.personal ? "Quadro pessoal" : "Quadro compartilhado"}
                </small>
                <strong>{room?.title}</strong>
              </span>
            </div>
          </div>
          <p>
            {exists
              ? "A página já está no quadro. Você pode localizar o cartão existente."
              : "O cartão abre a página original. Quem já tem acesso à página poderá ler a prévia."}
          </p>
        </>
      )}
      <footer>
        <button autoFocus onClick={() => close()}>
          {denied ? "Fechar" : "Cancelar"}
        </button>
        {!denied && state === "ready" && (
          <button
            onClick={() => {
              const card = host.dropPage?.(drop.id, drop);
              if (card) close(card);
              else setState("failed");
            }}
          >
            {exists ? "Localizar cartão" : "Adicionar ao quadro"}
          </button>
        )}
      </footer>
    </dialog>
  );
}
