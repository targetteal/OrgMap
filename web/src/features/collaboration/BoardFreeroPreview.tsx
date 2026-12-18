/// <reference types="vite/client" />
import {
  captureLayout,
  planLayout,
  type LayoutChange,
} from "./BoardFreeroFrames";
import { matchesSavedBoard } from "./BoardFreeroSync";
import { planInk } from "./BoardFreeroInk";
import { planDiagram, type DiagramChanges } from "./BoardFreeroChanges";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BoardFreeroPages,
  type PageHost,
  type Camera,
} from "./BoardFreeroPages";
import { BoardFreeroNative, nativeAvailable } from "./BoardFreeroNative";
import { BoardFreeroFind } from "./BoardFreeroFind";
import { readFindItems, type FindItem } from "./BoardFreeroFindModel";
import { PenTool, Search, ScanEye, Workflow, X } from "lucide-react";
import { readCards, type Shape, type Card } from "./boardModel";
import type { BoardFrame } from "./BoardFramesData";
import { projectFreeroGeometry } from "./BoardFreeroProjection";
import "./BoardFreeroPreview.css";

const viewer = import.meta.env?.DEV
  ? Object.values(
      import.meta.glob<string>("./BoardFreero/viewer.generated.txt", {
        query: "?raw",
        import: "default",
      }),
    )[0]
  : undefined;

type Projection = ReturnType<typeof projectFreeroGeometry>;
export function BoardFreeroPreview({
  workshop,
  direct = false,
  hideLauncher,
  preserveTarget,
  doc,
  cards,
  shapes,
  edges,
  frames,
  apply,
  pages,
}: {
  workshop?: import("./BoardFreeroWorkshop").WorkshopControl;
  direct?: boolean | "native";
  hideLauncher?: boolean;
  preserveTarget?: boolean;
  doc: import("yjs").Doc;
  cards: Card[];
  shapes: import("yjs").Map<Shape>;
  apply: (changes: DiagramChanges, layout: LayoutChange) => void;
  edges: import("yjs").Map<{ from: string; to: string }>;
  frames: () => BoardFrame[];
  pages: PageHost;
}) {
  const revision = useRef(0);
  const [snapshot, setSnapshot] = useState<{
    revision: number;
    initialEditing: boolean;
    layout: ReturnType<typeof captureLayout>;
    ink: Map<string, Shape>;
    original: Map<string, Shape>;
    placements: Pick<Card, "id" | "pageId" | "x" | "y">[];
    projection: Projection;
    omitted: number;
  } | null>(null);
  // Read the live Y.Doc, including edits received while the sandbox encoded
  // the initial team drawing. Never use the private editor as its source.
  function currentElements(updates: string[]) {
    if (!matchesSavedBoard(doc, updates)) return null;
    const live = readCards(doc.getMap<import("yjs").Map<unknown>>("cards"));
    return nativeElements(
      projectFreeroGeometry(new Map(shapes), new Map(edges), live, frames(), true),
      captureLayout(doc, live),
    );
  }
  function openSnapshot(initialEditing: boolean) {
    const projection = projectFreeroGeometry(
      new Map(shapes),
      new Map(edges),
      cards,
      frames(),
      true,
    );
    const occupied = new Set(cards.map((c) => c.id));
    const original = new Map(
      [...shapes].filter(
        ([id, s]) =>
          (s.kind === "rect" || s.kind === "ellipse") && !occupied.has(id),
      ),
    );
    setSnapshot({
      ink: new Map(
        [...shapes].filter(
          ([id, s]) =>
            s.kind === "stroke" && s.points?.length && !occupied.has(id),
        ),
      ),
      revision: ++revision.current,
      initialEditing,
      layout: captureLayout(doc, cards),
      original,
      placements: cards
        .filter((c) => c.pageId !== undefined)
        .map(({ id, pageId, x, y }) => ({ id, pageId, x, y })),
      projection,
      omitted: projection.skipped.length,
    });
  }
  const context = pages.context;
  const [path, search] = context?.path.split("?") ?? [];
  const linked =
    path === "/boards/" + pages.roomId &&
    new URLSearchParams(search).get("drawing") === "team";
  // The parent keys this launcher by organization, membership and room.
  // Returning to the original is scoped to this visit. Never auto-publish
  // an initial drawing, even when entering a shared room for the first time.
  const attempted = useRef<"team" | "default" | undefined>(undefined);
  useLayoutEffect(() => {
    if (direct !== "native" || !nativeAvailable || !context || !pages.roomId)
      return;
    const entry = linked ? "team" : "default";
    if (attempted.current === entry) return;
    if ((!pages.official && hideLauncher) || preserveTarget) {
      attempted.current = entry;
      return;
    }
    if (!pages.dock?.board) return;
    attempted.current = entry;
    if (!snapshot) openSnapshot(false);
  });
  if (direct === "native") {
    if (!nativeAvailable) return null;
    return (
      <>
        {!hideLauncher && !pages.official && (
          <button
            className="bf-launch"
            type="button"
            title="Voltar ao desenho"
            aria-label="Abrir Desenho com Freero"
            aria-haspopup="dialog"
            onClick={() => openSnapshot(false)}
          >
            <PenTool size={16} />
            <span>Desenho</span>
          </button>
        )}
        {snapshot &&
          createPortal(
            <BoardFreeroNative
              key={snapshot.revision}
              linked={linked}
              workshop={workshop}
              currentElements={currentElements}
              elements={nativeElements(snapshot.projection, snapshot.layout)}
              placements={snapshot.placements}
              cards={cards}
              host={pages}
              omitted={snapshot.omitted}
              back={() => {
                setSnapshot(null);
                if (pages.official && context) {
                  context.navigate("/boards");
                  return;
                }
                if (linked && context) {
                  attempted.current = "default";
                  const params = new URLSearchParams(search);
                  params.delete("drawing");
                  context.navigate(
                    path + (params.size ? "?" + params.toString() : ""),
                  );
                }
              }}
            />,
            pages.dock?.board?.parentElement ?? document.body,
          )}
      </>
    );
  }
  if (!viewer) return null;
  const label = direct ? "Criar diagrama" : "Prévia do Freero";
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => openSnapshot(direct)}
      >
        {direct ? (
          <Workflow size={20} strokeWidth={1.8} />
        ) : (
          <ScanEye size={17} />
        )}
      </button>
      {snapshot &&
        createPortal(
          <Preview
            currentElements={currentElements}
            workshop={workshop}
            {...snapshot}
            key={snapshot.revision}
            reload={() => openSnapshot(true)}
            commit={(rows, links, items, names, removed, strokes, erased) => {
              const layout = planLayout(
                doc,
                snapshot.layout,
                items,
                names,
                removed,
              );
              if (typeof layout === "string") return layout;
              const plan = planDiagram(
                snapshot.original,
                shapes,
                edges,
                rows,
                links,
                undefined,
                layout.cardIds,
              );
              if (typeof plan === "string") return plan;
              const ink = planInk(
                snapshot.ink,
                shapes,
                edges.values(),
                strokes,
                [...plan.shapes.keys()].filter((id) => !shapes.has(id)).length,
                erased,
              );
              if (typeof ink === "string") return ink;
              for (const [id, stroke] of ink.writes)
                plan.shapes.set(id, stroke);
              plan.erased = ink.removed;
              if (
                plan.erased.size ||
                plan.shapes.size ||
                plan.edges.size ||
                layout.notes.size ||
                layout.moves.size ||
                layout.names.size
              )
                apply(plan, layout);
              return "";
            }}
            pages={pages}
            cards={cards}
            close={() => setSnapshot(null)}
          />,
          document.body,
        )}
    </>
  );
}
function nativeElements(
  projection: Projection,
  layout: ReturnType<typeof captureLayout>,
) {
  return projection.elements.map((el) => ({
    ...el,
    frameId: layout.cards.get(el.id)?.frameId ?? null,
  }));
}
function Preview({
  currentElements,
  workshop,
  reload,
  initialEditing,
  layout,
  original,
  commit,
  projection,
  placements,
  pages,
  cards,
  omitted,
  close,
}: {
  workshop?: import("./BoardFreeroWorkshop").WorkshopControl;
  currentElements: (updates: string[]) => unknown[] | null;
  original: Map<string, Shape>;
  initialEditing: boolean;
  reload: () => void;
  layout: ReturnType<typeof captureLayout>;
  commit: (
    rows: unknown,
    links: unknown,
    items: unknown,
    names: unknown,
    removed: unknown,
    strokes: unknown,
    erased: unknown,
  ) => string;
  placements: Pick<Card, "id" | "pageId" | "x" | "y">[];
  pages: PageHost;
  cards: Card[];
  projection: Projection;
  omitted: number;
  close: () => void;
}) {
  const [native, setNative] = useState(false);
  const [positions, setPositions] = useState(
    new Map<string, { x: number; y: number }>(),
  );
  const [editing, setEditing] = useState(initialEditing);
  const [confirmReload, setConfirmReload] = useState(false);
  const [warning, setWarning] = useState("");
  const [ready, setReady] = useState(false);
  const pending = useRef(false);
  const [finding, setFinding] = useState(false);
  const [entries, setEntries] = useState<FindItem[] | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function find() {
    setEntries(null);
    setFinding(true);
    channel.current?.postMessage("find-items");
  }
  function switchMode(mode: boolean) {
    setFinding(false);
    channel.current?.close();
    pending.current = false;
    setCamera(undefined);
    setConfirmReload(false);
    setWarning("");
    setReady(false);
    setPositions(new Map());
    setEditing(mode);
  }
  const [camera, setCamera] = useState<Camera>();
  const dialog = useRef<HTMLDialogElement>(null);
  const channel = useRef<MessagePort | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState("");
  const [failed, setFailed] = useState(false);
  const count = projection.elements.length;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let active = true;
    viewer!()
      .then((s) => {
        if (active) setHtml(s);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    function receive(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      if (e.data?.type === "orgmap-camera") {
        const { x, y, zoom } = e.data;
        if ([x, y, zoom].every(Number.isFinite) && zoom > 0 && zoom <= 4)
          setCamera({ x, y, zoom });
      }
      if (e.data === "orgmap-close" && !el.hasAttribute("data-editing"))
        el.close();
      if (e.data === "orgmap-error") setFailed(true);
    }
    window.addEventListener("message", receive);
    return () => {
      channel.current?.close();
      active = false;
      window.removeEventListener("message", receive);
      el.close();
    };
  }, [count]);
  return (
    <dialog
      ref={dialog}
      data-editing={editing || undefined}
      onCancel={(e) => {
        if (finding) {
          e.preventDefault();
          setFinding(false);
          trigger.current?.focus();
          return;
        }
        if (editing) {
          e.preventDefault();
          if (confirmReload) setConfirmReload(false);
          else switchMode(false);
        }
      }}
      className="board-freero-preview"
      aria-labelledby="freero-heading"
      onClose={(e) => {
        if (!e.currentTarget.open) close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          !finding &&
          trigger.current &&
          e.key === "/" &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          e.preventDefault();
          find();
        }
      }}
    >
      <header>
        <div>
          <strong id="freero-heading">
            {editing ? "Editar diagrama" : "Freero · Somente leitura"}
          </strong>
          {confirmReload ? (
            <p role="alert">Descartar este rascunho e abrir a versão atual?</p>
          ) : warning ? (
            <p role="alert">{warning}</p>
          ) : (
            <p>
              {editing
                ? "Grupos e travas valem só no rascunho."
                : count +
                  " de " +
                  (count + omitted) +
                  " elementos · Prévia local"}
            </p>
          )}
        </div>
        <div className="bf-actions">
          {ready && !failed && !confirmReload && (
            <button
              type="button"
              ref={trigger}
              title="Buscar no diagrama (/)"
              aria-label="Buscar no diagrama"
              aria-expanded={finding}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (finding ? setFinding(false) : find())}
            >
              <Search size={19} />
            </button>
          )}
          {confirmReload ? (
            <>
              <button type="button" onClick={() => setConfirmReload(false)}>
                Voltar
              </button>
              <button type="button" onClick={reload}>
                Descartar e reabrir
              </button>
            </>
          ) : editing ? (
            <>
              {warning && (
                <button type="button" onClick={() => setConfirmReload(true)}>
                  Reabrir
                </button>
              )}
              <button type="button" onClick={() => switchMode(false)}>
                Cancelar
              </button>
              <button
                type="button"
                disabled={!ready || failed}
                onClick={() => {
                  pending.current = true;
                  channel.current?.postMessage("read-geometry");
                }}
              >
                Aplicar
              </button>
            </>
          ) : (
            <>
              {nativeAvailable && (
                <button type="button" onClick={() => setNative(true)}>
                  Freero nativo
                </button>
              )}
              {!failed && (
                <button type="button" onClick={() => switchMode(true)}>
                  Editar diagrama
                </button>
              )}
              <button
                type="button"
                aria-label="Fechar prévia"
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </>
          )}
        </div>
        {finding && ready && !confirmReload && !failed && (
          <BoardFreeroFind
            items={entries}
            placements={placements}
            cards={cards}
            pages={pages}
            locate={(id) => {
              channel.current?.postMessage({ type: "locate", id });
              setFinding(false);
              frame.current?.focus();
            }}
            close={() => {
              setFinding(false);
              trigger.current?.focus();
            }}
            visit={
              editing
                ? undefined
                : (page, card, query) => {
                    close();
                    pages.open(page, card, query);
                  }
            }
          />
        )}
      </header>
      {!count && !editing ? (
        <p>Escolha Editar diagrama para criar a primeira forma.</p>
      ) : failed ? (
        <p role="alert">
          Não foi possível abrir o diagrama. O quadro original permanece
          intacto.
        </p>
      ) : !html ? (
        <p role="status">Abrindo diagrama…</p>
      ) : (
        <div className="bf-stage">
          <iframe
            key={String(editing)}
            ref={frame}
            title="Diagrama no Freero"
            sandbox="allow-scripts"
            srcDoc={html}
            onLoad={(e) => {
              channel.current?.close();
              const { port1, port2 } = new MessageChannel();
              channel.current = port1;
              port1.onmessage = ({ data }) => {
                if (channel.current !== port1) return;
                if (data === "find-open") {
                  if (trigger.current) find();
                  return;
                }
                if (data?.type === "find-items") {
                  setEntries(readFindItems(data.items));
                  return;
                }
                if (
                  data?.type === "slots" &&
                  editing &&
                  Array.isArray(data.slots) &&
                  data.slots.length <= placements.length
                ) {
                  const next = new Map<string, { x: number; y: number }>();
                  for (const slot of data.slots)
                    if (
                      slot &&
                      layout.cards.has(slot.id) &&
                      Number.isFinite(slot.x) &&
                      Number.isFinite(slot.y)
                    )
                      next.set(slot.id, { x: slot.x, y: slot.y });
                  setPositions(next);
                } else if (data === "ready") {
                  port1.postMessage({
                    elements: projection.elements,
                    cardIds: [...layout.cards.keys()],
                    pageSlots: placements.map((p) => p.id),
                    memberships: [...layout.cards].flatMap(([id, item]) =>
                      item.frameId && layout.names.has(item.frameId)
                        ? [[id, item.frameId]]
                        : [],
                    ),
                    editing,
                    editable: editing ? [...original.keys()] : [],
                  });
                } else if (data === "mounted") {
                  setReady(true);
                } else if (
                  editing &&
                  pending.current &&
                  data?.type === "geometry" &&
                  channel.current === port1
                ) {
                  pending.current = false;
                  const error = commit(
                    data.rows,
                    data.links,
                    data.items,
                    data.frames,
                    data.removed,
                    data.strokes,
                    data.erased,
                  );
                  if (error) setWarning(error);
                  else close();
                }
              };
              e.currentTarget.contentWindow?.postMessage("orgmap-init", "*", [
                port2,
              ]);
            }}
          />
          {camera && placements.length > 0 && (
            <BoardFreeroPages
              editing={editing}
              camera={camera}
              placements={placements.map((p) => ({
                ...p,
                ...positions.get(p.id),
              }))}
              cards={cards}
              host={pages}
              close={close}
            />
          )}
        </div>
      )}
      {native &&
        createPortal(
          <BoardFreeroNative
            workshop={workshop}
            currentElements={currentElements}
            elements={nativeElements(projection, layout)}
            placements={placements}
            cards={cards}
            host={pages}
            omitted={omitted}
            back={() => setNative(false)}
          />,
          document.body,
        )}
    </dialog>
  );
}
