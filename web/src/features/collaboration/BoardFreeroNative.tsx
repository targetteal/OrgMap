import { BoardFreeroHistory } from "./BoardFreeroHistory";
import {
  drawingService,
  deniedDrawing,
  syncDrawing,
  replyToDrawingImage,
  type Drawing,
  type DrawingService,
} from "./BoardFreeroSync";
import { BoardFreeroDrop, pageDrop, type PageDrop } from "./BoardFreeroDrop";
import { reviewLinks } from "./BoardFreeroLinks";
import {
  BoardFreeroGeometry,
  geometryEdits,
  box,
  sameBox,
  type ShapeEdit,
} from "./BoardFreeroGeometry";
import {
  BoardFreeroPositions,
  readPositions,
  samePlacement,
  type PageMove,
} from "./BoardFreeroPositions";
import { BoardPresentation } from "./BoardPresentation";
import { BoardFreeroBar } from "./BoardFreeroBar";
import { drawingImage } from "./BoardFreeroExport";
import {
  projectFreeroGeometry,
  sameDrawingSource,
} from "./BoardFreeroProjection";
import { nativeRecovery } from "./BoardFreeroRecovery";
import type { DrawingCopy } from "./BoardFreeroRecovery";
import { DrawingLibrary, SaveDrawingVersion } from "./BoardFreeroVersion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BoardFreeroPages,
  type NativeBounds,
  type PageHost,
  type Placement,
} from "./BoardFreeroPages";
import type { Card, Shape } from "./boardModel";
import { BoardFreeroFind } from "./BoardFreeroFind";
import { readFindItems, type FindItem } from "./BoardFreeroFindModel";
import {
  ImageDown,
  MousePointerSquareDashed,
  Scan,
  Frame,
  CloudOff,
  LockKeyhole,
  Users,
  ChevronDown,
  Search,
  Download,
  FolderOpen,
  History,
  X,
  Eye,
  EyeOff,
} from "lucide-react";
import { loadDrawingEngine, mountDrawingEngine } from "./BoardFreeroBundle";
export const nativeAvailable = !!loadDrawingEngine;

// React owns the host for this version. Remounting the host destroys its
// iframe, so a frame that has seen a document can never be adopted again.
function DrawingFrame({
  html,
  inert,
  onLoad,
}: {
  html: string;
  inert: boolean;
  onLoad: (frame: HTMLIFrameElement) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handler = useRef(onLoad);
  useLayoutEffect(() => {
    handler.current = onLoad;
    const node = host.current!;
    if (!node.firstChild) {
      mountDrawingEngine(node, html, (frame) => {
        if (host.current === node) handler.current(frame);
      });
    }
  });
  return <div ref={host} style={{ display: "contents" }} inert={inert} />;
}

const signature = "OrgMap-Freero/1\n";
// Check accidental corruption before replacing a working document. Decoding
// remains inside the sandbox. A checksum does not authenticate file authors.
const digestSize = 32;
const headerSize = signature.length + digestSize;
const digest = (payload: ArrayBuffer) =>
  crypto.subtle.digest("SHA-256", payload);
const limit = 16 * 1024 * 1024;
// Open untrusted bytes in a disposable instance before releasing the current
// editor, its undo stack or its recovery journal. Never decode Yjs in the host.
function probeDrawing(
  html: string,
  payload: { bytes: Uint8Array } | { seedOnly: true; elements: unknown[] },
  pages: string[],
  signal: AbortSignal,
) {
  return new Promise<boolean | Uint8Array>((resolve) => {
    const frame = document.createElement("iframe");
    const { port1, port2 } = new MessageChannel();
    function cancel() {
      finish(false);
    }
    function finish(ok: boolean | Uint8Array) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      port1.close();
      frame.remove();
      resolve(ok);
    }
    const timeout = window.setTimeout(cancel, 15000);
    signal.addEventListener("abort", cancel, { once: true });
    port1.onmessage = ({ data }) => {
      if (data === "init") port1.postMessage({ ...payload, pages });
      if (
        "seedOnly" in payload &&
        data?.type === "seed" &&
        data.bytes instanceof Uint8Array
      )
        finish(data.bytes);
      if (data === "ready" || data === "failed") finish(data === "ready");
    };
    frame.sandbox.add("allow-scripts");
    frame.inert = true;
    frame.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;opacity:0;pointer-events:none";
    frame.onload = () =>
      frame.contentWindow?.postMessage("native-init", "*", [port2]);
    frame.srcdoc = html;
    document.body.append(frame);
  });
}
function DrawingDecision({
  room,
  create = false,
  personal = false,
  omitted = 0,
  cancel,
  accept,
}: {
  room?: string;
  create?: boolean;
  personal?: boolean;
  omitted?: number;
  cancel: () => void;
  accept: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  function dismiss() {
    ref.current?.close();
    cancel();
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="bf-decision"
      aria-labelledby="bf-decision-title"
      aria-describedby="bf-decision-detail"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      }}
    >
      <div>
        {create ? <Users size={18} /> : <CloudOff size={18} />}
        <span>{room ?? "Quadros"}</span>
      </div>
      <h2 id="bf-decision-title">
        {create
          ? personal ? "Criar desenho no quadro pessoal?" : "Criar desenho em equipe?"
          : "Não foi possível abrir o desenho"}
      </h2>
      <p id="bf-decision-detail">
        {create
          ? personal
            ? "O desenho salva neste quadro pessoal e começa com os itens compatíveis do quadro original."
            : "Quem tem acesso ao quadro verá as edições. O desenho começa com os itens compatíveis do quadro original."
          : "Não conseguimos verificar a versão da equipe. Tente se conectar de novo ou volte ao quadro."}
      </p>
      {create && (
        <>
          <p className="bf-private-note">
            <LockKeyhole size={16} />
            Seu rascunho privado fica neste navegador.
          </p>
          {omitted > 0 && (
            <p>
              {omitted === 1 ? "1 item ficará" : omitted + " itens ficarão"}{" "}
              apenas no quadro original.
            </p>
          )}
        </>
      )}
      <footer>
        <button type="button" onClick={dismiss}>
          {create ? "Cancelar" : "Voltar ao quadro"}
        </button>
        <button type="button" onClick={accept}>
          {create ? "Criar desenho" : "Tentar novamente"}
        </button>
      </footer>
    </dialog>
  );
}
export function BoardFreeroNative(
  props: Omit<
    Parameters<typeof DrawingEditor>[0],
    "remote" | "switchMode" | "api" | "denied"
  > & { linked?: boolean },
) {
  const { host } = props;
  const [api] = useState(() =>
    props.workshop &&
    host.context &&
    host.roomId &&
    host.rooms.some(
      (r) => r.id === host.roomId && r.kind === "board" && (!r.personal || host.official),
    )
      ? drawingService(host.context, host.roomId)
      : undefined,
  );
  const [remote, setRemote] = useState<Drawing | null | undefined>(
    api ? undefined : null,
  );
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  function denied() {
    props.back();
    // The in-memory catalog can still contain protected titles. Reload
    // the shell so its organization and room lists are authorized afresh.
    window.location.replace("/boards");
  }
  const unavailable = useRef(() => {});
  unavailable.current = () => {
    host.context?.notify("Este desenho em equipe não está disponível.");
    props.back();
  };
  const exit = useRef(denied);
  exit.current = denied;
  useEffect(() => {
    if (!api) {
      if (props.linked) unavailable.current();
      return;
    }
    const abort = new AbortController();
    const opening = host.openingDrawing?.current;
    if (host.openingDrawing) host.openingDrawing.current = null;
    (opening?.result ?? api.read(abort.signal))
      .then((data) => {
        if (abort.signal.aborted) return;
        if (props.linked && !data) unavailable.current();
        else setRemote(data ?? null);
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        if (deniedDrawing(e)) exit.current();
        else setFailed(true);
      });
    return () => {
      abort.abort();
      opening?.cancel();
    };
  }, [api, attempt, props.linked, host.openingDrawing]);
  if (props.linked && !api) return null;
  if (failed)
    return (
      <DrawingDecision
        room={host.rooms.find((r) => r.id === host.roomId)?.title}
        cancel={props.back}
        accept={() => {
          setFailed(false);
          retry((n) => n + 1);
        }}
      />
    );
  if (remote === undefined)
    return (
      <div className="bf-opening" role="status">
        Abrindo desenho…<button onClick={props.back}>Cancelar</button>
      </div>
    );
  return (
    <DrawingEditor
      {...props}
      key={remote ? "room" : "local"}
      remote={remote}
      denied={denied}
      api={api}
      switchMode={setRemote}
    />
  );
}
function DrawingEditor({
  denied,
  remote,
  api,
  switchMode,
  workshop,
  elements,
  currentElements,
  placements: initialPlacements,
  cards,
  host,
  omitted,
  back,
}: {
  denied: () => void;
  remote: Drawing | null;
  api?: DrawingService;
  switchMode: (value: Drawing | null) => void;
  workshop?: import("./BoardFreeroWorkshop").WorkshopControl;
  elements: unknown[];
  currentElements: (updates: string[]) => unknown[] | null;
  placements: Placement[];
  cards: Card[];
  host: PageHost;
  omitted: number;
  back: () => void;
}) {
  const [placements, setPlacements] = useState(initialPlacements);
  const placementsRef = useRef(placements);
  useLayoutEffect(() => {
    placementsRef.current = placements;
  }, [placements]);
  const [review, setReview] = useState<ReturnType<typeof readPositions>>();
  const [baseline, setBaseline] = useState(
    () =>
      new Map(
        [...(host.geometry?.shapes ?? [])].filter(
          ([id, s]) =>
            (s.kind === "rect" || s.kind === "ellipse") &&
            !cards.some((c) => c.id === id),
        ),
      ),
  );
  const geometryRequest = useRef<typeof baseline | null>(null);
  const [links, setLinks] = useState<ReturnType<typeof reviewLinks>>([]);
  const [knownEdges] = useState(
    () =>
      new Set(Array.from(host.geometry?.edges.entries() ?? [], ([id]) => id)),
  );
  const [shapeReview, reviewShapes] = useState<ShapeEdit[]>();
  const requested = useRef(false);
  const knownPages = useRef(new Set(initialPlacements.map((p) => p.id)));
  function showCard(card?: Card, beside?: string) {
    if (card && !card.pageId) {
      setError("");
      channel.current?.postMessage({
        type: "locate",
        id: card.id,
        sticky: true,
      });
      return;
    }
    if (!card?.pageId) {
      setError("Não foi possível localizar ou adicionar a página ao quadro.");
      return;
    }
    const { id, pageId, x, y } = card;
    const [element] = projectFreeroGeometry(
      new Map(),
      new Map(),
      [card],
      [],
      true,
    ).elements;
    if (!element || !channel.current) return;
    knownPages.current.add(id);
    setPlacements((prev) =>
      prev.some((p) => p.id === id) ? prev : [...prev, { id, pageId, x, y }],
    );
    togglePages(true);
    setError("");
    channel.current.postMessage({ type: "place-page", element, beside });
  }
  const pages = placements.map((p) => p.id);
  const [drop, setDrop] = useState<PageDrop>();
  const [showPages, togglePages] = useState(true);
  const [bounds, setBounds] = useState<NativeBounds>(new Map());
  const [version, setVersion] = useState(0);
  const [source, setSource] = useState<Uint8Array>();
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [drawingRevision, setDrawingRevision] = useState(remote?.revision);
  const reportWorkshopFrames = host.reportWorkshopFrames;
  useEffect(() => {
    if (!api || !drawingRevision || !reportWorkshopFrames) return;
    const request = new AbortController();
    api.frames(request.signal).then(({ frames }) => {
      if (!request.signal.aborted) reportWorkshopFrames(frames);
    }).catch(() => {});
    return () => request.abort();
  }, [api, drawingRevision, reportWorkshopFrames]);
  const [protectedEdits, setProtectedEdits] = useState(false);
  const [sync, setSync] = useState("Conectando…");
  const disconnect = useRef<ReturnType<typeof syncDrawing> | null>(null);
  useEffect(() => {
    if (!remote || !host.drawingEvents) return;
    const wake = () => disconnect.current?.wake();
    host.drawingEvents.addEventListener("drawing", wake);
    return () => host.drawingEvents?.removeEventListener("drawing", wake);
  }, [remote, host.drawingEvents]);
  const [privateImages, setPrivateImages] = useState(false);
  useEffect(() => {
    const target = host.dock?.inspectCard ?? host.focusCard;
    if (ready && target) channel.current?.postMessage({ type: "locate", id: target, select: true });
  }, [ready, host.focusCard, host.focusVersion, host.dock?.inspectCard]);
  const [pendingImage, setPendingImage] = useState(false);
  useEffect(() => {
    if (ready && remote) channel.current?.postMessage({ type: "image-privacy", personal: privateImages });
  }, [ready, remote, privateImages]);
  const rejected = !!remote && sync === "Envio recusado";
  const offline =
    !!remote && (sync === "Envio pendente" || sync === "Sem sincronizar");
  const [movement, setMovement] = useState<{
    count: number;
    local: string;
    current: string;
  }>();
  const [unsaved, setDirty] = useState(false);
  const dirty = unsaved || !!movement;
  const [confirm, setConfirm] = useState(false);
  const channel = useRef<MessagePort | null>(null);
  // Each request holds the trusted room coordinates. The sandbox may only
  // acknowledge known IDs, never set a new baseline for writes to the room.
  const incoming = useRef(
    new Map<string, { moves: PageMove[]; adopt: boolean }>(),
  );
  const attempted = useRef(new Map<string, string>());
  const adopting = useRef<{
    token: string;
    done: (ok: boolean) => void;
  } | null>(null);
  const arrivals = useRef(new Map<string, Shape>());
  const pendingBoxes = useRef(new Map<string, ShapeEdit>());
  useEffect(() => {
    if (!ready || source || shapeReview || !host.geometry || !channel.current)
      return;
    const added = new Map<string, Shape>();
    for (const [id, shape] of host.geometry.shapes) {
      if (baseline.has(id) || arrivals.current.has(id) || !box(id, shape))
        continue;
      added.set(id, shape);
      arrivals.current.set(id, shape);
    }
    if (added.size)
      channel.current.postMessage({
        type: "room-add",
        elements: projectFreeroGeometry(added, new Map()).elements,
      });
    const connections = new Map();
    for (const [id, edge] of host.geometry.edges.entries()) {
      if (
        knownEdges.has(id) ||
        !baseline.has(edge.from) ||
        !baseline.has(edge.to)
      )
        continue;
      connections.set(id, edge);
      knownEdges.add(id);
    }
    if (connections.size)
      channel.current.postMessage({
        type: "room-links",
        elements: projectFreeroGeometry(baseline, connections).elements.filter(
          (el) => el.type === "connector",
        ),
      });
    const moves = [];
    for (const [id, before] of baseline) {
      const live = host.geometry.shapes.get(id);
      if (!live || live === before || live.kind !== before.kind) {
        pendingBoxes.current.delete(id);
        continue;
      }
      const from = box(id, before),
        next = box(id, live);
      if (!from || !next || sameBox(from, next)) {
        pendingBoxes.current.delete(id);
        continue;
      }
      const pending = pendingBoxes.current.get(id);
      if (pending?.before === before && sameBox(next, pending.next)) continue;
      pendingBoxes.current.set(id, { before, next });
      moves.push({ from, next });
    }
    if (moves.length)
      channel.current.postMessage({ type: "room-shapes", moves });
  }, [host.geometry, ready, source, shapeReview, baseline]);
  function receivePositions(moves: PageMove[], adopt = false) {
    if (!channel.current || !moves.length) return;
    const token = crypto.randomUUID();
    incoming.current.set(token, { moves, adopt });
    channel.current.postMessage({
      type: "room-positions",
      token,
      adopt,
      moves: moves.map(({ before, after }) => ({
        id: before.id,
        fromX: before.x,
        fromY: before.y,
        x: after.x,
        y: after.y,
      })),
    });
  }
  useEffect(() => {
    if (!ready || source || review || !host.applyPageMoves) return;
    const current = new Map(cards.map((c) => [c.id, c]));
    const moves: PageMove[] = [];
    for (const before of placements) {
      const live = current.get(before.id);
      if (
        !live ||
        live.pageId !== before.pageId ||
        samePlacement(live, before)
      ) {
        attempted.current.delete(before.id);
        continue;
      }
      const key = [before.x, before.y, live.x, live.y].join("/");
      if (attempted.current.get(before.id) === key) continue;
      attempted.current.set(before.id, key);
      moves.push({ before, after: { x: live.x, y: live.y } });
    }
    receivePositions(moves);
  }, [cards, placements, ready, source, review, host.applyPageMoves]);
  const locate = host.dock?.locate;
  useLayoutEffect(() => {
    if (!locate || !ready || source) return;
    locate.current = showCard;
    return () => {
      locate.current = null;
    };
  }, [locate, ready, source]);
  // A peer may add a page while the editor is already open. Keep preview
  // content outside the drawing and leave the local camera untouched.
  useEffect(() => {
    if (!ready || source || !host.picker || !channel.current) return;
    const arrivals = cards.filter(
      (c) => c.pageId && !knownPages.current.has(c.id),
    );
    if (!arrivals.length) return;
    for (const c of arrivals) knownPages.current.add(c.id);
    setPlacements((prev) => [
      ...prev,
      ...arrivals.map(({ id, pageId, x, y }) => ({ id, pageId, x, y })),
    ]);
    channel.current.postMessage({
      type: "room-pages",
      elements: projectFreeroGeometry(
        new Map(),
        new Map(),
        arrivals,
        [],
        true,
      ).elements.filter((el) => el.type === "shape"),
    });
  }, [cards, ready, source, host.picker]);
  const trigger = useRef<HTMLButtonElement>(null);
  const [items, setItems] = useState<FindItem[] | null>();
  const searching = useRef(false);
  const [branchFrom, setBranchFrom] = useState<string>();
  function find(from?: string) {
    if (!trigger.current || !channel.current) return;
    if (searching.current) return;
    setBranchFrom(from);
    searching.current = true;
    setItems(null);
    channel.current.postMessage("find-items");
  }
  function closeFind() {
    searching.current = false;
    channel.current?.postMessage("find-close");
    setItems(undefined);
    trigger.current?.focus({ preventScroll: true });
  }
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const revision = useRef(0);
  const pending = useRef<false | true | string>(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [versionSaved, setVersionSaved] = useState(false);
  useEffect(() => {
    if (!versionSaved) return;
    const id = setTimeout(() => setVersionSaved(false), 3500);
    return () => clearTimeout(id);
  }, [versionSaved]);
  const download = useRef<HTMLButtonElement>(null);
  const [slide, setSlide] = useState<{
    index: number;
    total: number;
    title: string;
  }>();
  const [noteReview, setNoteReview] =
    useState<{ id: string; body: string }[]>();
  const canReview = !!(ready && remote && host.notesPage && !slide);
  function closeNotes() {
    channel.current?.postMessage("notes-close");
    setNoteReview(undefined);
  }
  useEffect(() => {
    if (!ready) return;
    channel.current?.postMessage({ type: "notes-enabled", enabled: canReview });
    if (!canReview) closeNotes();
  }, [ready, canReview]);
  const notesMatch = noteReview?.every(
    (n) =>
      n.body.trim() &&
      cards.some((c) => !c.pageId && c.id === n.id && c.body === n.body),
  );
  function present(step: number | null) {
    if (step === null) setSlide(undefined);
    channel.current?.postMessage({ type: "present", step });
  }
  const [format, setFormat] = useState<"png" | "svg">("png");
  const exporting = useRef<"png" | "svg" | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [options, setOptions] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const [rendering, setRendering] = useState(false);
  function exportImage(scope: string) {
    if (exporting.current || !channel.current) return;
    setOptions(false);
    menu.current?.focus();
    exporting.current = format;
    setRendering(true);
    setError("");
    channel.current.postMessage({ type: "export-image", scope, format });
  }
  const recovery = useRef<ReturnType<typeof nativeRecovery> | undefined>(
    undefined,
  );
  const [copies, setCopies] = useState<DrawingCopy[]>();
  const [backup, setBackup] = useState<"idle" | "waiting" | "saved" | "failed">(
    "idle",
  );
  const timer = useRef<number | undefined>(undefined);
  const [images, setImages] = useState(false);
  const [saving, setSaving] = useState(false);
  // Keep the sandbox and local undo stack mounted while the authorized room
  // takes over presentation. No private drawing state enters the session.
  const [joining, setJoining] = useState(false);
  const guide = host.guide;
  const guiding = !!(host.official && remote && guide?.present && (joining || guide.mine));
  const live = !host.official && joining && !!guide?.present;
  const frame = guiding ? guide?.shown : undefined;
  useEffect(() => {
    if (joining && !host.guide?.busy && !host.guide?.present) setJoining(false);
  }, [joining, host.guide?.busy, host.guide?.present]);
  const board = host.dock?.board;
  const inspecting = host.dock?.inspecting;
  const yieldToInspection = !host.official && inspecting;
  const split = !!board && host.dock?.reading && !inspecting;
  useEffect(() => {
    if (!ready || !host.official) return;
    channel.current?.postMessage({
      type: "room-guide",
      active: guiding,
      frame: frame && { id: frame.drawingElementId ?? frame.id, x: frame.x, y: frame.y, w: frame.width, h: frame.height },
    });
  }, [ready, host.official, guiding, frame?.id, frame?.drawingElementId, frame?.x, frame?.y, frame?.width, frame?.height]);
  const searchOrigin = useRef<string | null>(null);
  const readerOrigin = useRef<string | null>(null);
  function openPage(pageId: string, cardId: string, query?: string) {
    readerOrigin.current = cardId;
    host.open(pageId, cardId, query);
  }
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (board && !live && !yieldToInspection && !slide) {
      // Keep the same sandbox mounted while the existing Base reader owns
      // navigation, permissions, focus and live editing.
      const resize = () =>
        el.style.setProperty("--bf-pane", board.clientWidth + "px");
      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(board);
      const inert = board.inert;
      board.inert = true;
      el.show();
      return () => {
        observer.disconnect();
        board.inert = inert;
        el.close();
      };
    }
    if (live || yieldToInspection) return;
    el.showModal();
    // Close before React removes the dialog so the browser can restore focus.
    return () => el.close();
  }, [live, board, yieldToInspection, !!slide]);
  useLayoutEffect(() => {
    if (!split || !readerOrigin.current) return;
    const slot = readerOrigin.current;
    // The phone reader hides the iframe. Fitting a card into a zero-sized
    // viewport would return at minimum zoom. Wait until the board has area.
    function locateSearchResult() {
      if (searchOrigin.current !== slot || !dialog.current?.clientWidth) return;
      searchOrigin.current = null;
      channel.current?.postMessage({ type: "locate", id: slot });
    }
    const opening = requestAnimationFrame(locateSearchResult);
    return () => {
      cancelAnimationFrame(opening);
      // The reader temporarily hides the drawing on phones. Restore the
      // exact occurrence after layout without scrolling or changing zoom.
      readerOrigin.current = null;
      const restore = (frames: number) => {
        const el = dialog.current;
        if (!el?.open || el.hasAttribute("data-pane")) return;
        if (searchOrigin.current === slot) locateSearchResult();
        const target = el.querySelector<HTMLButtonElement>(
          `.bf-slot[data-bf-slot="${CSS.escape(slot)}"] > button:first-child`,
        );
        if (
          (!target ||
            target.disabled ||
            target.classList.contains("bf-enlarge")) &&
          frames > 0
        ) {
          requestAnimationFrame(() => restore(frames - 1));
          return;
        }
        if (target && !target.disabled) target.focus({ preventScroll: true });
        else
          el.querySelector<HTMLButtonElement>(
            ".bf-file-toggle, [aria-label='Buscar no diagrama']",
          )?.focus({ preventScroll: true });
      };
      requestAnimationFrame(() => restore(8));
    };
  }, [split]);
  useEffect(() => {
    let active = true;
    const local =
      !remote && host.context && host.roomId
        ? nativeRecovery(host.context, host.roomId)
        : undefined;
    recovery.current = local;
    if (local) {
      void local
        .restore()
        .then((rows) => {
          if (active) setCopies(rows.reverse());
        })
        .catch(() => {
          if (!active) return;
          recovery.current = undefined;
          setBackup("failed");
          setCopies([]);
        });
    } else setCopies([]);
    loadDrawingEngine!()
      .then((s) => {
        if (active) setHtml(s);
      })
      .catch(() => setError("Falha ao carregar o editor."));
    return () => {
      active = false;
      clearTimeout(timer.current);
      disconnect.current?.();
      local?.close();
      channel.current?.close();
      channel.current = null;
    };
  }, []);
  useEffect(() => {
    if (ready || !html || copies?.length !== 0) return;
    const timer = setTimeout(
      () =>
        setError(
          "O documento não abriu. Volte ao quadro ou escolha outra cópia.",
        ),
      15000,
    );
    return () => clearTimeout(timer);
  }, [ready, html, source, copies]);
  useEffect(() => {
    if (!movement && (!dirty || backup === "saved" || protectedEdits)) return;
    const leave = (e: BeforeUnloadEvent) => e.preventDefault();
    // Navigation inside the shell can unmount the sandbox before its
    // debounced checkpoint. Offer the same exit choices as the close button.
    function navigate(e: MouseEvent) {
      const target = e.target;
      if (
        !dialog.current?.open ||
        !(target instanceof Element) ||
        target.closest("dialog[open], .co-board-reader") ||
        !target.closest('a[href]:not([target="_blank"]), .co-back')
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      flushDraft();
      setConfirm(true);
    }
    window.addEventListener("beforeunload", leave);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, backup, protectedEdits, movement]);
  function flushDraft() {
    if (timer.current === undefined || !channel.current) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    channel.current.postMessage("checkpoint");
  }
  useEffect(() => {
    function visibility() {
      if (document.visibilityState === "hidden") flushDraft();
    }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    setLeaving(false);
    if (!dirty) {
      back();
      return;
    }
    flushDraft();
    setConfirm(true);
  }, [leaving, dirty, back]);
  function exit() {
    if (images || saving || checking) {
      setError("Aguarde a conclusão da operação antes de sair.");
      return;
    }
    if (ready && channel.current) channel.current.postMessage("prepare-exit");
    else if (dirty) setConfirm(true);
    else back();
  }
  const [checking, setChecking] = useState(false);
  const probe = useRef<AbortController | null>(null);
  useEffect(() => () => probe.current?.abort(), []);
  const [askTeam, setAskTeam] = useState(false);
  async function shareDrawing(accepted = false) {
    if (
      !api ||
      !html ||
      probe.current ||
      (dirty && backup !== "saved") ||
      remote
    )
      return;
    const start = revision.current;
    const controller = new AbortController();
    probe.current = controller;
    setChecking(true);
    setError("");
    try {
      let current: Drawing | null | undefined = await api.read(
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (current === null) {
        if (!accepted) {
          setAskTeam(true);
          return;
        }
        const seed = await probeDrawing(
          html,
          { seedOnly: true, elements },
          pages,
          controller.signal,
        );
        if (!(seed instanceof Uint8Array) || controller.signal.aborted)
          throw Error();
        const { updates, revision: sourceRevision } = await api.sourceUpdates(controller.signal);
        if (controller.signal.aborted) return;
        const live = currentElements(updates);
        if (!live) {
          setError(
            "O quadro ainda não está sincronizado. Aguarde a sincronização e tente novamente.",
          );
          return;
        }
        if (!sameDrawingSource(elements, live)) {
          setError(
            "O quadro original mudou. Recarregue o quadro antes de criar a versão da equipe.",
          );
          return;
        }
        current = await api.create(seed, sourceRevision, controller.signal);
      }
      if (current && !controller.signal.aborted) {
        if (start !== revision.current) {
          setError(
            "O rascunho mudou. Aguarde o salvamento e abra o desenho da equipe de novo.",
          );
          return;
        }
        switchMode(current);
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        if (deniedDrawing(e)) denied();
        else if ((e as { code?: string })?.code === "VERSION_CONFLICT")
          setError("O quadro original mudou. Recarregue o quadro antes de criar a versão da equipe.");
        else
          setError(
            "Não foi possível abrir o desenho compartilhado. A cópia local foi mantida.",
          );
      }
    } finally {
      probe.current = null;
      setChecking(false);
    }
  }
  async function restore(file: File) {
    if (probe.current) return;
    const controller = new AbortController();
    probe.current = controller;
    setChecking(true);
    setError("");
    try {
      await openCopy(file, controller.signal);
    } finally {
      probe.current = null;
      setChecking(false);
    }
  }
  async function openCopy(file: File, signal: AbortSignal) {
    const previous = channel.current;
    const start = revision.current;
    if (
      file.size > limit + headerSize ||
      file.size <= headerSize ||
      (await file.slice(0, signature.length).text()) !== signature
    ) {
      setError("Escolha uma cópia .omfreero de até 16 MB.");
      return;
    }
    const bytes = new Uint8Array(await file.slice(headerSize).arrayBuffer());
    const expected = new Uint8Array(
      await file.slice(signature.length, headerSize).arrayBuffer(),
    );
    const actual = new Uint8Array(await digest(bytes.buffer));
    if (!actual.every((b, i) => b === expected[i])) {
      setError("Arquivo danificado. A edição atual foi mantida.");
      return;
    }
    if (signal.aborted || channel.current !== previous) return;
    const valid = await probeDrawing(html, { bytes }, pages, signal);
    if (signal.aborted || channel.current !== previous) return;
    if (!valid) {
      setError(
        "Não foi possível abrir esta cópia. A edição atual foi mantida.",
      );
      return;
    }
    if (
      (dirty || revision.current !== start) &&
      !window.confirm("Substituir as edições locais por este arquivo?")
    )
      return;
    clearTimeout(timer.current);
    timer.current = undefined;
    void recovery.current?.detach();
    setBackup(recovery.current ? "idle" : "failed");
    channel.current?.close();
    channel.current = null;
    pending.current = false;
    setSaving(false);
    setError("");
    setReady(false);
    setDirty(false);
    setVersion((v) => v + 1);
    setBounds(new Map());
    setImages(false);
    setSource(bytes);
  }
  return (
    <dialog
      ref={dialog}
      data-shell={board && !slide ? "true" : undefined}
      data-pane={split || undefined}
      data-offline={offline || undefined}
      className="board-freero-preview bf-native"
      aria-label="Freero nativo"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          const dismiss = e.currentTarget.querySelector<HTMLButtonElement>(
            "[data-notification-close]",
          );
          if (dismiss) {
            e.preventDefault();
            dismiss.click();
            return;
          }
        }
        if (
          !slide &&
          items === undefined &&
          e.key === "/" &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          find();
        }
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (slide) present(null);
        else if (options) {
          setOptions(false);
          menu.current?.focus();
        } else if (items !== undefined) closeFind();
        else if (confirm) setConfirm(false);
        else exit();
      }}
    >
      {naming && (
        <SaveDrawingVersion
          cancel={() => setNaming(false)}
          save={(name) => {
            setNaming(false);
            if (!channel.current || pending.current) return;
            setVersionSaved(false);
            pending.current = name;
            setSaving(true);
            channel.current.postMessage("save");
          }}
        />
      )}
      {askTeam && (
        <DrawingDecision
          create
          personal={host.rooms.find((r) => r.id === host.roomId)?.personal}
          omitted={omitted}
          room={host.rooms.find((r) => r.id === host.roomId)?.title}
          cancel={() => {
            setAskTeam(false);
            dialog.current
              ?.querySelector<HTMLButtonElement>(".bf-share")
              ?.focus();
          }}
          accept={() => {
            setAskTeam(false);
            void shareDrawing(true);
          }}
        />
      )}
      {host.official && inspecting && host.dock?.resumeInspection && (
        <div className="mare-inspection">
          <button type="button" autoFocus onClick={host.dock.resumeInspection}>
            Voltar à leitura
          </button>
        </div>
      )}
      {guiding && guide && (
        <div className="mare-board presenting bf-room-guide" data-audience={!guide.mine || undefined}>
          <BoardPresentation guide={guide} reading={host.dock?.readingCard} canStop>
            {host.presentationPages}
          </BoardPresentation>
        </div>
      )}
      {slide ? (
        <header className="bf-show">
          <strong>{slide.title}</strong>
          <div className="bf-actions">
            {slide.total > 1 && (
              <>
                <button
                  disabled={!slide.index}
                  onClick={() => present(slide.index - 1)}
                >
                  Anterior
                </button>
                <span>
                  {slide.index + 1} / {slide.total}
                </span>
                <button
                  disabled={slide.index + 1 >= slide.total}
                  onClick={() => present(slide.index + 1)}
                >
                  Próxima
                </button>
              </>
            )}
            <button autoFocus onClick={() => present(null)}>
              Encerrar apresentação
            </button>
          </div>
        </header>
      ) : (
        <header
          data-compact={
            (board &&
              ready &&
              !split &&
              !confirm &&
              !error &&
              !host.guide?.error &&
              backup !== "failed" &&
              !omitted) ||
            undefined
          }
          data-expanded={toolsOpen || undefined}
        >
          <div>
            {board && (
              <button
                className="bf-file-toggle"
                title={
                  toolsOpen
                    ? "Fechar ferramentas do desenho"
                    : "Ferramentas do desenho"
                }
                aria-expanded={toolsOpen}
                onClick={() => setToolsOpen(!toolsOpen)}
              >
                {remote ? <Users size={15} /> : <LockKeyhole size={14} />}
                {remote
                  ? movement
                    ? "Revisar posição"
                    : offline
                      ? "Em equipe"
                      : sync === "Em equipe" && host.rooms.some((r) => r.id === host.roomId && r.personal)
                        ? "Quadro pessoal"
                        : sync
                  : toolsOpen
                    ? "Ferramentas"
                    : backup === "waiting"
                      ? "Salvando…"
                      : "Só você"}{" "}
                <ChevronDown size={15} />
              </button>
            )}
            {!board && (
              <strong>
                {host.rooms.find((r) => r.id === host.roomId)?.title ??
                  "Freero"}
              </strong>
            )}
            {confirm ? (
              <p role="alert">
                {remote
                  ? movement
                    ? "Sair descarta a posição que você ainda não revisou."
                    : !dirty
                      ? "Desenho salvo na sala."
                      : rejected
                        ? protectedEdits
                          ? "Envio recusado. Só há cópia local desta alteração por até 7 dias na mesma sessão. Reduza o desenho antes de sair."
                          : "Envio recusado e sem cópia local. Se sair, você perderá a alteração."
                        : protectedEdits
                          ? "Envio pendente. Reabra o desenho neste navegador e na mesma sessão em até 7 dias para reenviar."
                          : "Há edições sem confirmação da sala. Sair pode perdê-las."
                  : backup === "saved"
                    ? "Manter o rascunho neste navegador?"
                    : backup === "waiting"
                      ? "Salvando o rascunho neste navegador…"
                      : "Sem recuperação automática. Confira o arquivo baixado antes de descartar."}
              </p>
            ) : error || host.guide?.error ? (
              <p role="alert">{error || host.guide?.error}</p>
            ) : (
              <p>
                {remote
                  ? movement
                    ? "Movimentos simultâneos"
                    : sync === "Em equipe"
                      ? "Desenho salvo na sala"
                      : offline
                        ? "Desenho em equipe"
                        : sync
                  : ready
                    ? (board && backup === "idle" && !dirty
                        ? ""
                        : "Só você · ") +
                      (backup === "failed"
                        ? "Sem recuperação automática · Baixe uma cópia"
                        : backup === "waiting"
                          ? "Salvando nesta sessão…"
                          : backup === "saved"
                            ? "Rascunho salvo nesta sessão"
                            : dirty
                              ? "Alterações locais"
                              : board
                                ? "Rascunho privado"
                                : "Sem alterações")
                    : copies?.length
                      ? "Rascunhos locais"
                      : "Abrindo editor…"}
                {!source && copies?.length === 0 && omitted > 0
                  ? " · " + omitted + " itens omitidos"
                  : ""}
              </p>
            )}
          </div>
          <div className="bf-actions">
            {confirm ? (
              <>
                <button onClick={() => setConfirm(false)}>Continuar</button>
                {(backup === "saved" || backup === "waiting") && (
                  <button disabled={backup !== "saved"} onClick={back}>
                    Manter e sair
                  </button>
                )}
                {remote ? (
                  <button onClick={back}>
                    {movement
                      ? "Descartar e sair"
                      : !dirty
                        ? "Sair"
                        : protectedEdits
                          ? rejected
                            ? "Sair com cópia local"
                            : "Guardar e sair"
                          : rejected
                            ? "Sair sem salvar"
                            : "Sair sem aguardar"}
                  </button>
                ) : (
                  <button
                    onClick={async () => {
                      clearTimeout(timer.current);
                      timer.current = undefined;
                      try {
                        await recovery.current?.discard();
                        back();
                      } catch {
                        setConfirm(false);
                        setError(
                          "Falha ao apagar o rascunho. Baixe uma cópia antes de sair.",
                        );
                        setBackup("failed");
                      }
                    }}
                  >
                    Descartar e sair
                  </button>
                )}
              </>
            ) : (
              <>
                {!copies || copies.length > 0 ? (
                  <button
                    aria-label={host.official ? "Voltar aos quadros" : "Sair do Freero"}
                    title={host.official ? "Voltar aos quadros" : "Voltar ao quadro clássico"}
                    onClick={back}
                  >
                    <X size={18} />
                  </button>
                ) : (
                  <>
                    {ready && (
                      <button
                        ref={trigger}
                        title="Buscar no diagrama (/)"
                        aria-label="Buscar no diagrama"
                        aria-expanded={items !== undefined}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          items === undefined ? find() : closeFind()
                        }
                      >
                        <Search size={18} />
                      </button>
                    )}

                    {ready &&
                      !source &&
                      host.picker?.((card) => {
                        setToolsOpen(false);
                        showCard(card);
                      })}
                    {!!pages.length && (
                      <button
                        className="bf-live"
                        title={
                          showPages
                            ? "Ocultar prévias para editar os cartões"
                            : "Mostrar páginas da Base"
                        }
                        aria-label="Páginas da Base"
                        aria-pressed={showPages}
                        onClick={() => togglePages(!showPages)}
                      >
                        {showPages ? <Eye size={18} /> : <EyeOff size={18} />}
                      </button>
                    )}
                    {remote && api && (
                      <button
                        title="Histórico da equipe"
                        aria-label="Histórico da equipe"
                        disabled={!ready || checking}
                        onClick={() => setHistoryOpen(true)}
                      >
                        <History size={18} />
                      </button>
                    )}
                    {remote && api && (
                      <button
                        aria-label="Restringir novas imagens a mim"
                        title={privateImages ? "Só você vê as novas imagens. A posição é compartilhada." : "Novas imagens são visíveis para quem acessa o quadro."}
                        aria-pressed={privateImages}
                        disabled={!ready || images}
                        onClick={() => setPrivateImages(!privateImages)}
                      >
                        {privateImages ? <LockKeyhole size={16} /> : <Users size={16} />}
                        <span>{privateImages ? "Imagens privadas" : "Imagens da equipe"}</span>
                      </button>
                    )}
                    {remote ? (
                      <button
                        className="bf-local-copies"
                        title="Rascunhos locais"
                        aria-label="Rascunhos locais"
                        disabled={dirty}
                        onClick={() => switchMode(null)}
                      >
                        <LockKeyhole size={16} />
                        <span>Rascunhos locais</span>
                      </button>
                    ) : (
                      <>
                        {recovery.current?.canSaveVersion && (
                          <button
                            type="button"
                            aria-label="Salvar versão local"
                            title="Salvar versão local"
                            disabled={
                              !ready ||
                              checking ||
                              saving ||
                              images ||
                              rendering
                            }
                            onClick={() => setNaming(true)}
                          >
                            <History size={17} />
                          </button>
                        )}
                        <input
                          hidden
                          type="file"
                          accept=".omfreero"
                          ref={input}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file)
                              void restore(file).catch(() =>
                                setError("Não foi possível ler a cópia."),
                              );
                          }}
                        />
                        <button
                          aria-label="Abrir arquivo"
                          title="Abrir arquivo"
                          disabled={checking || saving || images || rendering}
                          onClick={() => input.current?.click()}
                        >
                          <FolderOpen size={17} />{" "}
                          {checking ? "Verificando…" : "Abrir arquivo"}
                        </button>
                      </>
                    )}
                    <div
                      className="bf-download"
                      onBlur={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget))
                          setOptions(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && options) {
                          e.preventDefault();
                          setOptions(false);
                          menu.current?.focus();
                        }
                      }}
                    >
                      <button
                        ref={download}
                        aria-label="Baixar cópia"
                        title="Baixar cópia editável (.omfreero)"
                        disabled={!ready || saving || images || rendering}
                        onClick={() => {
                          pending.current = true;
                          setSaving(true);
                          channel.current?.postMessage("save");
                        }}
                      >
                        <Download size={17} />{" "}
                        <span>
                          {rendering
                            ? "Exportando…"
                            : images
                              ? "Lendo imagens…"
                              : "Baixar cópia"}
                        </span>
                      </button>
                      <button
                        ref={menu}
                        aria-label="Exportar imagem"
                        title="Exportar imagem"
                        aria-expanded={options}
                        disabled={!ready || saving || images || rendering}
                        onClick={() => setOptions(!options)}
                      >
                        <ImageDown size={18} />
                      </button>
                      {options && (
                        <div
                          className="bf-export"
                          role="group"
                          aria-label="Formato e área da imagem"
                        >
                          <strong>Exportar imagem</strong>
                          <div className="bf-formats">
                            {(["png", "svg"] as const).map((f) => (
                              <button
                                key={f}
                                aria-pressed={format === f}
                                onClick={() => setFormat(f)}
                              >
                                {f.toUpperCase()}
                              </button>
                            ))}
                          </div>
                          <button onClick={() => exportImage("board")}>
                            <Frame size={17} />
                            Quadro inteiro
                          </button>
                          <button onClick={() => exportImage("selection")}>
                            <MousePointerSquareDashed size={17} />
                            Seleção
                          </button>
                          <button onClick={() => exportImage("visible")}>
                            <Scan size={17} />
                            Área visível
                          </button>
                          <small>
                            {pages.length > 0 &&
                              "Páginas da Base sem título ou conteúdo. "}
                            {format === "svg"
                              ? "Imagem incorporada em SVG para o navegador."
                              : "Para editar depois, use Baixar cópia."}
                          </small>
                        </div>
                      )}
                    </div>
                    <button
                      aria-label={host.official ? "Voltar aos quadros" : "Sair do Freero"}
                      title={host.official ? "Voltar aos quadros" : "Voltar ao quadro clássico"}
                      onClick={exit}
                    >
                      <X size={18} />
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {ready && !confirm && !split && (
            <BoardFreeroBar
              synced={!!remote}
              shareDrawing={
                api && !remote && (!dirty || backup === "saved") && !checking
                  ? shareDrawing
                  : undefined
              }
              host={host}
              geometry={
                !source && host.geometry
                  ? () => {
                      geometryRequest.current = baseline;
                      channel.current?.postMessage({
                        type: "shape-review",
                        ids: [...baseline.keys()],
                      });
                    }
                  : undefined
              }
              review={
                host.applyPageMoves && placements.length
                  ? () => {
                      requested.current = true;
                      channel.current?.postMessage("page-positions");
                    }
                  : undefined
              }
              guard={dirty && backup !== "saved"}
              join={() => {
                const guide = host.guide;
                if (!guide || guide.busy) return;
                if (host.official && !remote) {
                  setError("Abra o desenho da equipe para apresentar ou acompanhar a oficina.");
                  return;
                }
                setJoining(true);
                if (guide.present) guide.resume();
                else guide.start();
              }}
              present={() => present(0)}
              stamp={(value) => {
                if (!channel.current) return;
                // The frame reports the change asynchronously. Do not display
                // the previous checkpoint as saved during that round trip.
                if (!remote && recovery.current) {
                  setBackup("waiting");
                  setVersionSaved(false);
                  setDirty(true);
                }
                channel.current.postMessage({ type: "stamp", value });
              }}
              download={() => download.current?.click()}
            >
              {workshop?.(showCard, !!remote, (id) => channel.current?.postMessage({ type: "locate", id }))}
            </BoardFreeroBar>
          )}
          {items !== undefined && (
            <BoardFreeroFind
              items={items}
              placements={placements}
              cards={cards}
              pages={host}
              branchFrom={branchFrom}
              shared={!!remote}
              addLinked={
                ready &&
                !source &&
                !offline &&
                !rejected &&
                !checking &&
                !confirm
                  ? (id, text, destination) =>
                      new Promise<string>((resolve) => {
                        const port = channel.current;
                        if (!port)
                          return resolve("O editor ainda não está disponível.");
                        const { port1, port2 } = new MessageChannel();
                        const timeout = setTimeout(() => {
                          port1.close();
                          resolve(
                            "Sem confirmação. Confira o desenho antes de tentar de novo.",
                          );
                        }, 8000);
                        port1.onmessage = ({ data }) => {
                          clearTimeout(timeout);
                          port1.close();
                          resolve(
                            typeof data === "string"
                              ? data
                              : "Falha ao confirmar a nota.",
                          );
                        };
                        port.postMessage(
                          { type: "linked-note", id, text, destination },
                          [port2],
                        );
                      })
                  : undefined
              }
              visit={
                board
                  ? (pageId, cardId, query) => {
                      if (!knownPages.current.has(cardId)) return;
                      togglePages(true);
                      searchOrigin.current = cardId;
                      closeFind();
                      openPage(pageId, cardId, query);
                    }
                  : undefined
              }
              locate={(id) => {
                if (knownPages.current.has(id)) togglePages(true);
                channel.current?.postMessage({ type: "locate", id });
                closeFind();
              }}
              close={closeFind}
            />
          )}
        </header>
      )}
      {movement && !confirm && !slide && !offline && !rejected && (
        <div className="bf-sync-notice bf-movement" role="alert">
          <span>
            {movement.count > 1
              ? movement.count + " movimentos para revisar. "
              : "Outra pessoa moveu o mesmo objeto. "}
            Posição da equipe {movement.current} · Sua posição {movement.local}
          </span>
          <button onClick={() => channel.current?.postMessage("movement-keep")}>
            Manter da equipe
          </button>
          <button
            onClick={() => channel.current?.postMessage("movement-apply")}
          >
            Usar a minha
          </button>
        </div>
      )}
      {versionSaved && !movement && !confirm && !slide && (
        <div className="bf-sync-notice" role="status">
          Versão salva neste navegador.
        </div>
      )}
      {(offline || rejected) && !confirm && !slide && (
        <div className="bf-sync-notice">
          <span role="status">
            {rejected
              ? "A equipe não recebeu a alteração. Desfaça ou reduza o desenho (até 16 MiB e 10 mil itens)." +
                (protectedEdits ? " Cópia local salva." : " Sem cópia local.")
              : !dirty
                ? "Não foi possível atualizar o desenho."
                : protectedEdits
                  ? "Salvo no navegador. Envio à equipe pendente."
                  : "Sem cópia local. Baixe o desenho antes de sair."}
          </span>
          {rejected && pendingImage && (
            <button
              onClick={() =>
                channel.current?.postMessage("locate-pending-image")
              }
            >
              Localizar imagem
            </button>
          )}
          <button onClick={() => disconnect.current?.retry()}>
            Tentar agora
          </button>
        </div>
      )}
      {drop && ready && !source && !slide && !confirm && (
        <BoardFreeroDrop
          host={host}
          cards={cards}
          drop={drop}
          close={(card) => {
            setDrop(undefined);
            if (card) showCard(card);
          }}
        />
      )}
      {shapeReview && (
        <BoardFreeroGeometry
          edits={shapeReview}
          links={links}
          host={host.geometry}
          adopt={(from, next) =>
            new Promise<boolean>((resolve) => {
              const port = channel.current;
              if (!port || adopting.current) return resolve(false);
              const token = crypto.randomUUID();
              const done = (ok: boolean) => {
                clearTimeout(timeout);
                adopting.current = null;
                resolve(ok);
              };
              const timeout = setTimeout(() => done(false), 4000);
              adopting.current = { token, done };
              port.postMessage({
                type: "room-shapes",
                moves: [{ from, next }],
                token,
              });
            })
          }
          close={(batch) => {
            const pairs = batch
              ?.filter((e) => e.localId)
              .map((e) => [e.next.id, e.localId]);
            if (pairs?.length)
              channel.current?.postMessage({ type: "bind-shapes", pairs });
            if (batch)
              setBaseline((prev) => {
                const updated = new Map(prev);
                for (const { before, next } of batch)
                  updated.set(next.id, {
                    ...before,
                    x: next.x,
                    y: next.y,
                    width: next.w,
                    height: next.h,
                  });
                return updated;
              });
            reviewShapes(undefined);
          }}
        />
      )}
      {review && (
        <BoardFreeroPositions
          rows={review}
          adopt={(row, live) => {
            receivePositions(
              [
                {
                  before: { ...row.before, x: row.after.x, y: row.after.y },
                  after: { x: live.x, y: live.y },
                },
              ],
              true,
            );
            setReview(undefined);
          }}
          host={host}
          cards={cards}
          close={() => setReview(undefined)}
          apply={(moves) => {
            if (!host.applyPageMoves?.(moves)) return false;
            const updated = new Map(moves.map((m) => [m.before.id, m.after]));
            setPlacements((prev) =>
              prev.map((p) => ({ ...p, ...updated.get(p.id) })),
            );
            setReview(undefined);
            return true;
          }}
        />
      )}
      {copies && copies.length > 0 && (
        <DrawingLibrary
          copies={copies}
          original={() => setCopies([])}
          open={(row) => {
            setSource(recovery.current!.select(row));
            setDirty(!row.name);
            setBackup(row.name ? "idle" : "saved");
            setCopies([]);
          }}
          remove={async (row) => {
            await recovery.current!.remove(row);
            setCopies((list) => list?.filter((r) => r.key !== row.key));
          }}
        />
      )}
      {html && copies?.length === 0 && (
        <div className="bf-stage" inert={confirm || checking}>
          <DrawingFrame
            inert={!!slide || !!frame}
            key={version}
            html={html}
            onLoad={(editorFrame) => {
              channel.current?.close();
              knownPages.current = new Set(pages);
              const { port1, port2 } = new MessageChannel();
              pendingBoxes.current.clear();
              incoming.current.clear();
              attempted.current.clear();
              setPendingImage(false);
              channel.current = port1;
              port1.onmessage = async ({ data }) => {
                if (channel.current !== port1) return;
                if (api && (data?.type === "image-read" || data?.type === "image-upload")) {
                  await replyToDrawingImage(api, port1, data, !!remote);
                  return;
                }
                if (
                  data?.type === "room-add" &&
                  Array.isArray(data.ids) &&
                  data.ids.length <= 1000
                ) {
                  const acknowledged = new Map<string, Shape>();
                  for (const id of data.ids) {
                    const shape = arrivals.current.get(id);
                    if (shape) acknowledged.set(id, shape);
                    arrivals.current.delete(id);
                  }
                  if (acknowledged.size)
                    setBaseline((prev) => new Map([...prev, ...acknowledged]));
                  if (data.skipped)
                    setError(
                      "Algumas formas novas não couberam no desenho. Reabra a sala para vê-las.",
                    );
                  return;
                }
                if (
                  data?.type === "room-shapes" &&
                  Array.isArray(data.rows) &&
                  data.rows.length <= 1000
                ) {
                  if (data.token) {
                    const pending = adopting.current;
                    if (pending && pending.token === data.token)
                      pending.done(data.rows.length === 1);
                    return;
                  }
                  const applied: ShapeEdit[] = [];
                  for (const row of data.rows) {
                    const pending = pendingBoxes.current.get(row?.id);
                    if (pending && sameBox(pending.next, row))
                      applied.push(pending);
                  }
                  if (applied.length)
                    setBaseline((prev) => {
                      const next = new Map(prev);
                      for (const { before, next: b } of applied)
                        if (prev.get(b.id) === before)
                          next.set(b.id, {
                            ...before,
                            x: b.x,
                            y: b.y,
                            width: b.w,
                            height: b.h,
                          });
                      return next;
                    });
                  return;
                }
                if (data?.type === "room-positions") {
                  const packet = incoming.current.get(data.token);
                  if (!packet) return;
                  incoming.current.delete(data.token);
                  if (
                    !Array.isArray(data.accepted) ||
                    data.accepted.length > packet.moves.length
                  )
                    return;
                  const accepted = new Set(data.accepted);
                  if (packet.adopt && !accepted.size)
                    setError(
                      "Não foi possível reposicionar. Confira se o cartão está travado.",
                    );
                  if (!accepted.size) return;
                  const changes = new Map(
                    packet.moves
                      .filter((m) => accepted.has(m.before.id))
                      .map((m) => [m.before.id, m]),
                  );
                  setPlacements((prev) =>
                    prev.map((p) => {
                      const move = changes.get(p.id);
                      return move &&
                        (packet.adopt || samePlacement(p, move.before))
                        ? { ...p, ...move.after }
                        : p;
                    }),
                  );
                  return;
                }
                if (data?.type === "shape-review" && geometryRequest.current) {
                  const edits = geometryEdits(
                    data.rows,
                    geometryRequest.current,
                  );
                  setLinks(
                    host.geometry
                      ? reviewLinks(
                          data.links,
                          edits,
                          geometryRequest.current,
                          host.geometry.edges,
                        )
                      : [],
                  );
                  reviewShapes(edits);
                  geometryRequest.current = null;
                }
                if (data?.type === "page-drop" && !source) {
                  const point = pageDrop(data, location.origin);
                  if (point) setDrop((prev) => prev ?? point);
                  else setError("Use o link de uma página desta organização.");
                  return;
                }
                if (data?.type === "pending-image")
                  setPendingImage(data.available === true);
                if (data === "exit-ready") setLeaving(true);
                if (data?.type === "page-positions" && requested.current) {
                  requested.current = false;
                  setReview(readPositions(data.rows, placementsRef.current));
                }
                if (
                  data?.type === "notes-review" &&
                  remote &&
                  Array.isArray(data.notes) &&
                  data.notes.length > 0 &&
                  data.notes.length <= 12 &&
                  data.notes.every(
                    (n: unknown) =>
                      n &&
                      typeof n === "object" &&
                      "id" in n &&
                      typeof n.id === "string" &&
                      "body" in n &&
                      typeof n.body === "string",
                  ) &&
                  new Set(data.notes.map((n: { id: string }) => n.id)).size ===
                    data.notes.length
                )
                  setNoteReview((current) =>
                    data.initial === true || current ? data.notes : undefined,
                  );
                if (data === "find-open") find();
                if (
                  data?.type === "branch-open" &&
                  typeof data.id === "string" &&
                  data.id.length <= 128 &&
                  !knownPages.current.has(data.id)
                )
                  find(data.id);
                if (data?.type === "find-items" && searching.current)
                  setItems(readFindItems(data.items, 10000));
                if (remote && data?.type === "movement-review") {
                  const point = (v: { x: number; y: number }) =>
                    Math.round(v.x) + ", " + Math.round(v.y);
                  if (data.count === 0) setMovement(undefined);
                  else if (
                    Number.isInteger(data.count) &&
                    data.count > 0 &&
                    data.count <= 10000 &&
                    [
                      data.current?.x,
                      data.current?.y,
                      data.position?.x,
                      data.position?.y,
                    ].every(Number.isFinite)
                  )
                    setMovement({
                      count: data.count,
                      local: point(data.position),
                      current: point(data.current),
                    });
                }
                if (data === "init") {
                  const style = getComputedStyle(dialog.current!);
                  const theme = Object.fromEntries(
                    [
                      "primary",
                      "primary-ink",
                      "primary-hover",
                      "on-primary",
                      "ink",
                      "muted",
                      "surface",
                      "neutral",
                      "line",
                      "subtle",
                      "map-stroke",
                      "selection",
                    ].map((key) => [
                      key,
                      style.getPropertyValue("--mare-" + key).trim(),
                    ]),
                  );
                  if (remote && api) {
                    const session = new MessageChannel();
                    disconnect.current?.();
                    disconnect.current = syncDrawing(
                      api,
                      remote,
                      session.port1,
                      (label, pending, recoverable, revision) => {
                        if (revision) setDrawingRevision(revision);
                        setProtectedEdits(recoverable);
                        if (!pending) setPendingImage(false);
                        setSync(label);
                        setDirty(pending);
                      },
                      denied,
                    );
                    port1.postMessage({ bytes: remote.bytes, pages, theme, managedImages: true }, [
                      session.port2,
                    ]);
                  } else
                    port1.postMessage({
                      ...(source ? { bytes: source } : { elements }),
                      pages,
                      theme,
                    });
                }
                if (
                  data?.type === "page-bounds" &&
                  Array.isArray(data.slots) &&
                  data.slots.length <= knownPages.current.size
                ) {
                  const next: NativeBounds = new Map();
                  for (const r of data.slots) {
                    if (
                      !r ||
                      !knownPages.current.has(r.id) ||
                      ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
                      r.w < 1 ||
                      r.h < 1 ||
                      r.w > 16384 ||
                      r.h > 16384 ||
                      Math.abs(r.x) > 32768 ||
                      Math.abs(r.y) > 32768
                    )
                      continue;
                    next.set(r.id, {
                      x: r.x,
                      y: r.y,
                      w: r.w,
                      h: r.h,
                      locked: r.locked === true,
                    });
                  }
                  setBounds(next);
                }
                if (
                  data?.type === "slide" &&
                  Number.isInteger(data.index) &&
                  Number.isInteger(data.total) &&
                  typeof data.title === "string"
                )
                  setSlide({
                    index: data.index,
                    total: data.total,
                    title: data.title.slice(0, 160),
                  });
                if (data === "ready") {
                  setReady(true);
                  setError("");
                }
                if (data === "missing-card")
                  setError(
                    "A nota não está visível nesta cópia. Abra o quadro original para localizá-la.",
                  );
                if (data === "page-conflict")
                  setError(
                    "O cartão existe no quadro, mas não pôde ser exibido nesta cópia.",
                  );
                if (data === "failed")
                  setError("Esta cópia não pôde ser aberta.");
                if (data?.type === "image-pending")
                  setImages(data.value === true);
                if (data?.type === "image-export" && exporting.current) {
                  const ext = exporting.current;
                  exporting.current = null;
                  setRendering(false);
                  const image = drawingImage(ext, data.bytes);
                  if (!image) {
                    setError(
                      data.reason === "empty"
                        ? "Selecione pelo menos um elemento."
                        : "Não foi possível exportar. Tente uma área menor.",
                    );
                    return;
                  }
                  const url = URL.createObjectURL(image);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "desenho." + ext;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                  if (data.missing)
                    setError("Uma ou mais imagens ficaram fora da exportação.");
                }
                if (data === "snapshot-failed") {
                  pending.current = false;
                  setSaving(false);
                  setError(
                    "Não foi possível preparar a cópia. A edição continua aberta.",
                  );
                }
                if (data === "image-busy") {
                  pending.current = false;
                  setSaving(false);
                  setError("Aguarde a leitura da imagem para baixar a cópia.");
                }
                if (!remote && data === "dirty") {
                  setVersionSaved(false);
                  revision.current++;
                  setDirty(true);
                  if (recovery.current && timer.current === undefined) {
                    setBackup("waiting");
                    timer.current = window.setTimeout(() => {
                      timer.current = undefined;
                      if (channel.current === port1)
                        port1.postMessage("checkpoint");
                    }, 1200);
                  }
                }
                if (data === "checkpoint-failed") setBackup("failed");
                if (data?.type === "checkpoint" && recovery.current) {
                  const start = revision.current;
                  const bytes = data.bytes;
                  if (
                    !(bytes instanceof Uint8Array) ||
                    !bytes.length ||
                    bytes.length > limit ||
                    data.count > 10000
                  ) {
                    setBackup("failed");
                    return;
                  }
                  try {
                    await recovery.current.write(bytes);
                    if (channel.current === port1 && start === revision.current)
                      setBackup("saved");
                  } catch {
                    if (channel.current === port1) setBackup("failed");
                  }
                }
                if (data?.type === "file" && pending.current) {
                  const intent = pending.current;
                  pending.current = false;
                  const bytes = data.bytes;
                  if (
                    !(bytes instanceof Uint8Array) ||
                    !bytes.length ||
                    bytes.length > limit ||
                    data.count > 10000
                  ) {
                    setSaving(false);
                    setError(
                      "Limite de 16 MB ou 10 mil itens. Remova imagens ou desfaça a última ação para tentar novamente.",
                    );
                    return;
                  }
                  if (typeof intent === "string") {
                    try {
                      if (!recovery.current || remote) throw Error();
                      await recovery.current.pin(intent, bytes);
                      if (channel.current === port1) {
                        setError("");
                        setVersionSaved(true);
                      }
                    } catch {
                      setError(
                        "Não foi possível salvar a versão local. Baixe uma cópia.",
                      );
                    } finally {
                      setSaving(false);
                    }
                    return;
                  }
                  const payload = bytes.slice().buffer;
                  const hash = await digest(payload).catch(() => null);
                  if (channel.current !== port1) return;
                if (api && (data?.type === "image-read" || data?.type === "image-upload")) {
                  await replyToDrawingImage(api, port1, data, !!remote);
                  return;
                }
                  setSaving(false);
                  if (!hash) {
                    setError("Falha ao preparar a cópia.");
                    return;
                  }
                  const url = URL.createObjectURL(
                    new Blob([signature, hash, payload], {
                      type: "application/octet-stream",
                    }),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "diagrama.omfreero";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                  setError("");
                  // Starting a browser download does not confirm that a file
                  // reached disk. Only a committed journal entry protects edits.
                }
              };
              editorFrame.contentWindow?.postMessage("native-init", "*", [
                port2,
              ]);
            }}
          />
          {ready && showPages && !!pages.length && (
            <BoardFreeroPages
              native={bounds}
              motion={
                slide
                  ? undefined
                  : (id, change) =>
                      channel.current?.postMessage({
                        type: "page-motion",
                        id,
                        ...change,
                      })
              }
              duplicate={
                !slide && host.duplicatePage
                  ? (pageId, cardId) => {
                      const card = host.duplicatePage?.(pageId, cardId);
                      if (!card) {
                        setError(
                          "Não foi possível duplicar. Confira o cartão, o acesso e o espaço disponível no quadro.",
                        );
                        return;
                      }
                      showCard(card, cardId);
                    }
                  : undefined
              }
              focusPage={(id) =>
                channel.current?.postMessage({ type: "focus-page", id })
              }
              placements={placements}
              cards={cards}
              host={{ ...host, open: openPage }}
              editing={false}
              camera={{ x: 0, y: 0, zoom: 1 }}
              close={back}
            />
          )}
        </div>
      )}
      {canReview &&
        noteReview &&
        host.notesPage?.(
          noteReview,
          {
            close: closeNotes,
            blocked: !notesMatch
              ? "Use notas do quadro original, com o mesmo texto nas duas versões."
              : dirty || images || sync !== "Em equipe"
                ? "Aguarde o envio das alterações para criar a página."
                : "",
          },
          (card) => {
            channel.current?.postMessage("notes-created");
            closeNotes();
            showCard(card);
          },
        )}
      {historyOpen && api && remote && html && (
        <BoardFreeroHistory
          api={api}
          html={html}
          memberId={host.context?.bootstrap.membership.id}
          close={() => setHistoryOpen(false)}
          blocked={dirty || images || sync !== "Em equipe"}
          settled={() =>
            disconnect.current?.settled() ?? Promise.resolve(false)
          }
          refresh={() => disconnect.current?.retry()}
        />
      )}
    </dialog>
  );
}
