import { createPortal } from "react-dom";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { BoardTaskRows, BoardTaskProgress } from "./BoardPageCard";
import { pageOrdinals } from "./BoardFreeroFindModel";
import { urlFor } from "./metadata";
import {
  CopyPlus,
  GripVertical,
  Lock,
  LockOpen,
  FileText,
  PanelRightOpen,
  ArrowUpRight,
  ZoomIn,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { W, H, type Card } from "./boardModel";
import type { Room } from "./model";
import type { PreviewWatch } from "./PreviewWatch";
import { subscribePagePreview, type PagePreview } from "./PagePreviewData";
import { readPreview } from "./PreviewBatch";

export type Camera = { x: number; y: number; zoom: number };
export type PageHost = {
  official?: boolean;
  openingDrawing?: import("./BoardOpening").OpeningDrawing;
  drawingEvents?: EventTarget;
  focusCard?: string;
  focusVersion?: number;
  presentationPages?: React.ReactNode;
  reportWorkshopFrames?: (frames: import("../../../../packages/contracts/workshop-rounds").DrawingWorkshopFrame[]) => void;
  notesPage?: (
    notes: { id: string; body: string }[],
    drawing: { blocked: string; close: () => void },
    show: (card?: Card) => void,
  ) => React.ReactNode;
  geometry?: import("./BoardFreeroGeometry").GeometryHost;
  applyPageMoves?: (
    moves: import("./BoardFreeroPositions").PageMove[],
  ) => boolean;
  dropPage?: (id: string, point: { x: number; y: number }) => Card | undefined;
  duplicatePage?: (pageId: string, cardId: string) => Card | undefined;
  picker?: (show: (card?: Card) => void) => React.ReactNode;
  dock?: {
    locate: React.RefObject<((card: Card) => void) | null>;
    board: HTMLElement | null | undefined;
    reading: boolean;
    readingCard?: string;
    inspecting: boolean;
    inspectCard?: string;
    resumeInspection?: () => void;
  };
  guide?: ReturnType<typeof import("./BoardPresentation").useBoardPresentation>;
  roomId?: string;
  context?: FeatureContext;
  rooms: Room[];
  watch?: PreviewWatch;
  open: (pageId: string, cardId: string, query?: string) => void;
};
export type Placement = Pick<Card, "id" | "pageId" | "x" | "y">;

type Motion =
  { locked: boolean } | { dx: number; dy: number; keyboard?: boolean };
export type NativeBounds = Map<
  string,
  { x: number; y: number; w: number; h: number; locked?: boolean }
>;
// The untrusted frame sends only its camera or visible rectangles. Page metadata stays in the host.
export function BoardFreeroPages({
  native,
  focusPage,
  motion,
  duplicate,
  camera,
  editing,
  placements,
  cards,
  host,
  close,
}: {
  native?: NativeBounds;
  focusPage?: (id: string) => void;
  motion?: (id: string, change: Motion) => void;
  duplicate?: (pageId: string, cardId: string) => void;
  camera: Camera;
  editing: boolean;
  placements: Placement[];
  cards: Card[];
  host: PageHost;
  close: () => void;
}) {
  const pages = useMemo(
    () =>
      new Map(
        host.rooms.filter((r) => r.kind === "page").map((r) => [r.id, r]),
      ),
    [host.rooms],
  );
  const current = useMemo(
    () => new Map(cards.map((c) => [c.id, c.pageId])),
    [cards],
  );
  const { indices, counts } = useMemo(
    () => pageOrdinals(placements, current),
    [placements, current],
  );
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height }),
    );
    observer.observe(layer.current!);
    return () => observer.disconnect();
  }, []);
  // Brief exits from the viewport and overlapping menus should not trigger
  // fresh preview fetches. Retain only recent subscriptions, never hidden text.
  const recent = useRef(new Set<string>());
  useLayoutEffect(() => {
    const set = recent.current;
    if (!native) {
      set.clear();
      return;
    }
    for (const id of native.keys()) {
      set.delete(id);
      set.add(id);
    }
    while (set.size > 100) set.delete(set.values().next().value!);
  }, [native]);
  const { x, y, zoom } = camera;
  return (
    <div className="bf-pages" ref={layer} inert={editing}>
      {placements.map((p) => {
        const rect = native?.get(p.id);
        const hidden = !!native && !rect;
        if (hidden && !recent.current.has(p.id)) return null;
        const left = rect?.x ?? (p.x - x) * zoom,
          top = rect?.y ?? (p.y - y) * zoom;
        const scale = rect ? Math.min(rect.w / W, rect.h / H) : zoom;
        const width = rect ? rect.w / scale : W,
          height = rect ? rect.h / scale : H;
        if (
          !native &&
          (left + width * scale < 0 ||
            top + height * scale < 0 ||
            left > size.w ||
            top > size.h)
        )
          return null;
        const page =
          p.pageId && current.get(p.id) === p.pageId
            ? pages.get(p.pageId)
            : undefined;
        return (
          <div
            key={p.id}
            className={hidden ? undefined : "bf-slot"}
            data-bf-slot={p.id}
            style={
              hidden
                ? { display: "none" }
                : {
                    left: 0,
                    top: 0,
                    width,
                    height,
                    transform: `translate(${left}px,${top}px) scale(${scale})`,
                  }
            }
          >
            {page && host.context ? (
              <PageSlot
                key={JSON.stringify([
                  page.id,
                  host.context.organizationId,
                  host.context.bootstrap.membership.id,
                ])}
                hidden={hidden}
                locked={!!rect?.locked}
                motion={
                  motion && width >= 200
                    ? (change) => motion(p.id, change)
                    : undefined
                }
                duplicate={
                  duplicate ? () => duplicate(page.id, p.id) : undefined
                }
                external={!!native && !host.dock?.board}
                docked={!!native && !!host.dock?.board}
                enlarge={
                  rect &&
                  scale < 0.72 &&
                  focusPage &&
                  width >= 180 &&
                  height >= 110
                    ? () => focusPage(p.id)
                    : undefined
                }
                context={host.context}
                watch={host.watch}
                page={page}
                editing={editing}
                index={(indices.get(p.id) ?? 1) - 1}
                total={counts.get(page.id) ?? 1}
                onOpen={() => {
                  if (!native) close();
                  host.open(page.id, p.id);
                }}
              />
            ) : (
              <span>Página indisponível</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
function PageSlot({
  locked,
  motion,
  duplicate,
  hidden,
  external,
  docked,
  enlarge,
  editing,
  page,
  context,
  watch,
  onOpen,
  index,
  total,
}: {
  total: number;
  editing: boolean;
  hidden: boolean;
  locked: boolean;
  motion?: (change: Motion) => void;
  duplicate?: () => void;
  external: boolean;
  docked: boolean;
  enlarge?: () => void;
  page: Room;
  context: FeatureContext;
  watch?: PreviewWatch;
  onOpen: () => void;
  index: number;
}) {
  const [preview, setPreview] = useState<PagePreview>({ state: "loading" });
  const [copyTrigger, setCopyTrigger] = useState<HTMLButtonElement>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const sub = subscribePagePreview(context, page.id, setPreview);
    const stop = watch?.observe(page.id, sub.invalidate);
    return () => {
      stop?.();
      sub.release();
      request.current?.abort();
    };
  }, [
    context.session,
    context.organizationId,
    context.bootstrap.membership.id,
    page.id,
    watch,
  ]);
  async function visit(action: () => void) {
    if (checking) return;
    setError(false);
    setChecking(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const current = await readPreview(
        context,
        page.id,
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (current?.preview?.state === "ready") action();
      else setPreview({ state: "unavailable" });
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  }
  useLayoutEffect(() => {
    if (
      hidden ||
      !docked ||
      !duplicate ||
      preview.state !== "ready" ||
      preview.offline
    )
      setCopyTrigger(undefined);
  }, [hidden, docked, duplicate, preview]);
  if (hidden) return null;
  if (preview.state !== "ready" || preview.offline)
    return (
      <span>
        {preview.state === "loading"
          ? "Consultando página…"
          : "Página indisponível"}
      </span>
    );
  if (enlarge)
    return (
      <button
        type="button"
        className="bf-enlarge"
        aria-label={"Ampliar " + page.title + " · ocorrência " + (index + 1)}
        onClick={enlarge}
      >
        <span>
          <FileText size={26} />
          Base{total > 1 && " · " + (index + 1) + "/" + total}
          <ZoomIn size={28} />
        </span>
        <strong>{page.title}</strong>
      </button>
    );
  const progress =
    preview.tasks && !checking && !error ? preview.tasks : undefined;
  const description = progress
    ? progress.done + " de " + progress.total + " tarefas concluídas"
    : undefined;
  const details = progress ? (
    <span className="bf-task-summary">
      <span className="bf-task-total">
        <BoardTaskProgress tasks={progress} />
      </span>
      {preview.taskRows ? (
        <BoardTaskRows rows={preview.taskRows} />
      ) : (
        <small>{preview.text}</small>
      )}
    </span>
  ) : null;
  if (external)
    return (
      <a
        aria-description={description}
        href={urlFor(page)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={
          "Abrir " + page.title + " em nova aba · ocorrência " + (index + 1)
        }
      >
        <span>
          <FileText size={15} />
          Base{total > 1 && " · " + (index + 1) + "/" + total}
          <ArrowUpRight size={16} />
        </span>
        <strong>{page.title}</strong>
        {details ?? <small>{preview.text || "Abrir na Base"}</small>}
      </a>
    );
  return (
    <>
      <button
        type="button"
        disabled={checking}
        onClick={() => visit(onOpen)}
        aria-description={description}
        aria-label={"Abrir " + page.title + " · ocorrência " + (index + 1)}
      >
        <span>
          <FileText size={15} />
          Base{total > 1 && " · " + (index + 1) + "/" + total}
          {!editing && !docked && <PanelRightOpen size={16} />}
        </span>
        <strong>{page.title}</strong>
        {details ?? (
          <small>
            {error
              ? "Falha na consulta. Tente novamente."
              : checking
                ? "Verificando acesso…"
                : preview.text ||
                  (editing ? "Página vinculada" : "Abrir na Base")}
          </small>
        )}
      </button>
      {docked && motion && (
        <PageMotion locked={locked} send={motion} index={index} />
      )}
      {docked && duplicate && (
        <button
          type="button"
          disabled={checking}
          className="bf-copy-page"
          title="Criar outro cartão da mesma página"
          aria-label={
            "Duplicar cartão de " + page.title + " · ocorrência " + (index + 1)
          }
          onClick={(event) => setCopyTrigger(event.currentTarget)}
        >
          <CopyPlus size={17} />
        </button>
      )}
      {docked &&
        duplicate &&
        copyTrigger &&
        createPortal(
          <DuplicateDecision
            title={page.title}
            dismiss={() => {
              setCopyTrigger(undefined);
              copyTrigger.focus({ preventScroll: true });
            }}
            accept={() => void visit(duplicate)}
          />,
          copyTrigger.closest(".bf-native") ?? document.body,
        )}
      {docked && (
        <a
          className="bf-page-tab"
          href={urlFor(page)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={
            "Abrir " + page.title + " em nova aba · ocorrência " + (index + 1)
          }
          title="Abrir em nova aba"
        >
          <ArrowUpRight size={17} />
        </a>
      )}
    </>
  );
}

function DuplicateDecision({
  title,
  dismiss,
  accept,
}: {
  title: string;
  dismiss: () => void;
  accept: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function close() {
    ref.current?.close();
    dismiss();
  }
  return (
    <dialog
      className="bf-decision"
      ref={ref}
      aria-label="Duplicar cartão?"
      aria-describedby="bf-copy-description"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <div>
        <FileText size={18} />
        <span title={title}>{title}</span>
      </div>
      <h2>Duplicar cartão?</h2>
      <p id="bf-copy-description">
        O novo cartão também aparece no quadro original. Os dois cartões abrem a
        mesma página da Base. As edições aparecem em ambos.
      </p>
      <footer>
        <button type="button" onClick={close}>
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => {
            close();
            accept();
          }}
        >
          Duplicar cartão
        </button>
      </footer>
    </dialog>
  );
}
function PageMotion({
  locked,
  send,
  index,
}: {
  locked: boolean;
  send: (change: Motion) => void;
  index: number;
}) {
  const start = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const label = locked ? "Destravar cartão" : "Travar cartão";
  const Icon = locked ? Lock : LockOpen;
  function cancel(el: HTMLElement) {
    start.current = null;
    el.parentElement?.style.removeProperty("translate");
  }
  return (
    <>
      <button
        type="button"
        className="bf-lock-page"
        aria-label={label + " · ocorrência " + (index + 1)}
        title={label + " no desenho local"}
        onClick={() => send({ locked: !locked })}
      >
        <Icon size={16} />
      </button>
      {!locked && (
        <button
          type="button"
          className="bf-move-page"
          aria-label={"Mover cartão · ocorrência " + (index + 1)}
          title="Mover no desenho local · arraste ou use as setas (Shift × 10)"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = {
              pointer: e.pointerId,
              x: e.clientX,
              y: e.clientY,
            };
          }}
          onPointerMove={(e) => {
            const origin = start.current;
            if (origin?.pointer !== e.pointerId) return;
            e.currentTarget.parentElement!.style.translate =
              e.clientX - origin.x + "px " + (e.clientY - origin.y) + "px";
          }}
          onPointerUp={(e) => {
            const origin = start.current;
            if (origin?.pointer !== e.pointerId) return;
            cancel(e.currentTarget);
            const dx = e.clientX - origin.x,
              dy = e.clientY - origin.y;
            if (Math.hypot(dx, dy) >= 3) send({ dx, dy });
          }}
          onLostPointerCapture={(e) => cancel(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && start.current) {
              e.preventDefault();
              cancel(e.currentTarget);
              return;
            }
            const dx =
                Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
              dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
            if (!(dx || dy) || start.current) return;
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            send({ dx: dx * step, dy: dy * step, keyboard: true });
          }}
        >
          <GripVertical size={18} />
        </button>
      )}
    </>
  );
}
