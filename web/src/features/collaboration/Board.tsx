import { watchCountdown } from "./watchCountdown";
import { planLinks } from "./BoardFreeroLinks";
import { planShapeEdits } from "./BoardFreeroGeometry";
import { fitsBoard, samePlacement } from "./BoardFreeroPositions";
import { BoardFreeroWorkshop } from "./BoardFreeroWorkshop";
import { applyLayout } from "./BoardFreeroFrames";
import { BoardFreeroPreview } from "./BoardFreeroPreview";
import {
  CORNER_HANDLES,
  handleUnit,
  type Handle,
} from "./BoardFreeroTransform";
import { resizeCorner } from "./BoardResize";
import { useBoardNoteSelection } from "./BoardNoteSelection";
import { BoardVotes } from "./BoardVotes";
import {
  toggleVote,
  tallyVotes,
  type BoardVote,
} from "../../../../packages/content/board-votes";
import {
  placementId,
  insertPageCard,
  observeReplacements,
} from "./BoardPagePlacement";
import type { BoardPageCommand } from "./BoardMapAction";
import { BoardLiveRead } from "./BoardLiveRead";
import { BoardPeers, BoardSharedAreas } from "./BoardPeers";
import { useBoardNavigation } from "./BoardNavigation";
import "./BoardNavigation.css";
import { useBoardPinch } from "./BoardPinch";
import { BoardFind } from "./BoardFind";
import { BoardBranch, type Branch } from "./BoardBranch";
import { availablePosition, branchPosition } from "./branchPosition";
import { useBoardInspection } from "./BoardInspection";
import { anchors, shapePath } from "./BoardAnchors";
import { BoardConnector } from "./BoardConnector";
import { connectorPath } from "./connectorPath";
import type { PreviewWatch } from "./PreviewWatch";
import { PagePicker } from "./PagePicker";
import { BoardMinimap } from "./BoardMinimap";
import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import {
  TouchSelectionButton,
  TouchSelectionNotice,
  TouchNoteSelector,
  touchSelection,
} from "./BoardTouchSelection";
import { BoardNotesPage } from "./BoardNotesPage";
import { BoardPresence } from "./BoardPresence";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  PanelRightOpen,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Check,
  Download,
  Copy,
  Focus,
  Grip,
  Link2,
  Minus,
  Plus,
  Presentation,
  Redo2,
  ThumbsUp,
  Timer,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import * as Y from "yjs";
import "./board.css";
import { BoardShapeInspector, shapeNames } from "./BoardShapeInspector";
import { BoardTools, NoteColors, toolShortcut } from "./BoardTools";
import type { FeatureContext } from "../../feature-contract";
import { BoardPageCard, BoardPageLabel } from "./BoardPageCard";
import {
  BoardPresentation,
  BoardPresentationSpotlight,
  useBoardPresentation,
} from "./BoardPresentation";
import { BoardFrames, BoardFrameActions } from "./BoardFrames";
import { boardFrames, pruneEmptyFrames } from "./BoardFramesData";
import { BoardAgenda } from "./BoardAgenda";
import { BoardImport } from "./BoardImport";
import {
  clamp,
  editText,
  freePosition,
  H,
  HEIGHT,
  readCards,
  readConnections,
  shapeFromGesture,
  placedShape,
  ShapeVisual,
  W,
  WIDTH,
  type Card,
  type Connection,
  type Line,
  type Point,
  type Shape,
  type ShapeKind,
  type Tool,
} from "./boardModel";
import {
  selectionToolbarTop,
  duplicateSelection,
  enclosedSelection,
  selectionRect,
  type SelectionRect,
  arrangeSelection,
  translateSelection,
  type Arrangement,
} from "./BoardSelection";
import { exportSvg } from "./exportBoard";
import type { Open, Room } from "./model";
import { WorkshopStarter } from "./WorkshopStarter";
export {
  editText,
  freePosition,
  readConnections,
  shapeFromGesture,
} from "./boardModel";

export function Board({
  openingDrawing,
  mapCommand,
  previewWatch,
  openResult,
  doc,
  rooms,
  open,
  memberId,
  presence,
  drawingEvents,
  context,
  reading,
  readerFolded,
  inspection,
  readingCard,
  roomId,
  onlineMembers,
  focusCard,
  focusVersion,
  createPage,
}: {
  openingDrawing?: import("./BoardOpening").OpeningDrawing;
  mapCommand?: RefObject<BoardPageCommand | null>;
  previewWatch?: PreviewWatch;
  openResult?: (page: string, card: string, query: string) => void;
  createPage?: (id: string, opener: HTMLElement | null) => void;
  doc: Y.Doc;
  rooms: Room[];
  open: Open;
  memberId?: string;
  presence?: { bus: EventTarget; roomId: string };
  drawingEvents?: EventTarget;
  context?: FeatureContext;
  reading?: string;
  readerFolded?: boolean;
  inspection?: { id: string; resume: () => void };
  readingCard?: string;
  roomId?: string;
  onlineMembers?: string[];
  focusCard?: string;
  focusVersion?: number;
}) {
  const cards = doc.getMap<Y.Map<unknown>>("cards");
  const findTrigger = useRef<HTMLButtonElement>(null);
  const frames = doc.getMap<string>("frames");
  const edges = doc.getMap<Connection>("edges");
  const shapes = doc.getMap<Shape>("shapes");
  const votes = doc.getMap<BoardVote>("votes");
  const workshop = doc.getMap<unknown>("workshop");
  const [tool, setTool] = useState<Tool>("select"),
    [shapeId, setShapeId] = useState<string | null>(null);
  const [draft, renderDraft] = useState<Shape | null>(null);
  const currentDraft = useRef<Shape | null>(null);
  function setDraft(shape: Shape | null) {
    currentDraft.current = shape;
    renderDraft(shape);
  }
  const present = workshop.get("presenting") === true;
  const [now, setNow] = useState(Date.now());
  const drawing = useRef<{
    kind: ShapeKind;
    points: Point[];
    id?: string;
    original?: Shape;
    corner?: Handle;
    liveId?: string;
    lastSent?: number;
  } | null>(null);
  const plane = useRef<HTMLDivElement>(null);

  const [, refresh] = useState(0),
    [zoom, setZoom] = useState(1),
    [selection, setSelection] = useState<string[]>([]);
  const [touchMode, setTouchMode] = useState(false);
  const beforeTouch = useRef<string[]>([]);
  function beginTouchSelection() {
    beforeTouch.current = [...selection];
    setTouchMode(true);
    setSelection(touchSelection(selection, readCards(cards)));
    setTool("select");
    setShapeId(null);
    connect(null);
    setEdge(null);
    gesture.current = null;
    previewAt(null);
  }
  function cancelTouchSelection() {
    setTouchMode(false);
    setSelection(beforeTouch.current.filter((id) => cards.has(id)));
  }
  useEffect(() => {
    setTouchMode(false);
  }, [doc, reading, present]);
  const selectedIds = selection.filter((id) => cards.has(id));
  function select(id: string | null) {
    setSelection(id ? [id] : []);
  }
  function toggleSelection(id: string) {
    setSelection((ids) =>
      ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id],
    );
  }
  const [connecting, connect] = useState<string | null>(null),
    [edge, setEdge] = useState<Line | null>(null);
  const [preview, previewAt] = useState<Record<string, Point> | null>(null);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [lasso, setLasso] = useState<SelectionRect | null>(null);
  const lassoGesture = useRef<{ start: Point; previous: string[] } | null>(
    null,
  );
  const [branch, setBranch] = useState<Branch>();
  const [more, tools] = useState(false);
  const [reservedPanel, showReservedPanel] = useState(false);
  const [notice, setNotice] = useState("");
  const [boardRoot, setBoardRoot] = useState<HTMLElement | null>(null);
  const viewport = useRef<HTMLDivElement>(null),
    undo = useRef<Y.UndoManager | null>(null);
  const origin = useRef({}),
    nodes = useRef(new Map<string, HTMLDivElement>());
  const gesture = useRef<{
    id?: string;
    group: (Point & { id: string })[];
    px: number;
    py: number;
    x: number;
    y: number;
    scrollX: number;
    scrollY: number;
    moved: boolean;
  } | null>(null);
  const list = readCards(cards);
  const tally = tallyVotes(votes.values(), memberId);
  const resumeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // The reader identifies a location. Only explicit canvas selection is editable.
    select(null);
    if (inspection) {
      resumeButton.current?.focus({ preventScroll: true });
    }
  }, [inspection?.id, reading, readingCard]);
  const inspecting = useBoardInspection(
    inspection?.id,
    list,
    viewport,
    zoom,
    setZoom,
  );
  const boardRoom = rooms.find((r) => r.id === roomId);
  const pickerPages = useMemo(() => {
    const pages = rooms.filter(
      (r) => r.kind === "page" && (!r.personal || boardRoom?.personal),
    );
    const names = new Map(pages.map((r) => [r.id, r.title]));
    const counts = new Map<string, number>();
    for (const { title } of pages)
      counts.set(title, (counts.get(title) ?? 0) + 1);
    return pages.map((r) => {
      if (counts.get(r.title) === 1) return r;
      const parent = r.parentId && names.get(r.parentId);
      return {
        ...r,
        title: [r.title, parent, r.id.slice(0, 8)].filter(Boolean).join(" · "),
      };
    });
  }, [rooms, boardRoom?.personal]);
  const pageLocations = new Map<string, { cardId: string; frame?: string }[]>();
  for (const card of list) {
    if (!card.pageId) continue;
    const locations = pageLocations.get(card.pageId) ?? [];
    const frameId = card.map.get("frameId");
    locations.push({
      cardId: card.id,
      frame: typeof frameId === "string" ? frames.get(frameId) : undefined,
    });
    pageLocations.set(card.pageId, locations);
  }
  const selectedPage =
    selectedIds.length === 1 &&
    list.find((c) => c.id === selectedIds[0])?.pageId;
  const selectedStickies = selectedIds.filter(
    (id) => !cards.get(id)?.get("pageId"),
  );
  const selectedNotes =
    selectedIds.length <= 12
      ? list
          .filter(
            (c) => selectedIds.includes(c.id) && !c.pageId && c.body.trim(),
          )
          .sort((a, b) => a.y - b.y || a.x - b.x)
      : [];
  useBoardNoteSelection(doc, viewport, cards);
  function change(fn: () => void) {
    doc.transact(fn, origin.current);
  }
  const [drawingFrames, setDrawingFrames] = useState<import("../../../../packages/contracts/workshop-rounds").DrawingWorkshopFrame[]>([]);
  const presentation = useBoardPresentation({
    drawingFrames,
    doc,
    reading,
    viewport,
    zoom,
    setZoom,
    context,
    roomId,
    onlineMembers,
  });
  useEffect(() => {
    const draw = () => refresh((v) => v + 1);
    const manager = new Y.UndoManager(
      [cards, edges, shapes, votes, workshop, frames],
      {
        trackedOrigins: new Set([origin.current]),
        captureTimeout: 450,
      },
    );
    undo.current = manager;
    const hist = () =>
      setHistory({
        undo: manager.undoStack.length > 0,
        redo: manager.redoStack.length > 0,
      });
    const stopWatching = observeReplacements(cards, manager, hist);
    frames.observeDeep(draw);
    cards.observeDeep(draw);
    edges.observeDeep(draw);
    shapes.observeDeep(draw);
    votes.observeDeep(draw);
    workshop.observeDeep(draw);
    manager.on("stack-item-added", hist);
    manager.on("stack-item-popped", hist);
    manager.on("stack-cleared", hist);
    return () => {
      stopWatching();
      frames.unobserveDeep(draw);
      cards.unobserveDeep(draw);
      edges.unobserveDeep(draw);
      shapes.unobserveDeep(draw);
      votes.unobserveDeep(draw);
      workshop.unobserveDeep(draw);
      manager.destroy();
      undo.current = null;
    };
  }, [cards, edges, shapes, votes, workshop, frames, doc]);
  function focus(id: string) {
    select(id);
    setEdge(null);
    requestAnimationFrame(() => {
      const el = nodes.current.get(id),
        v = viewport.current;
      if (el && v) {
        const r = el.getBoundingClientRect(),
          vr = v.getBoundingClientRect();
        if (
          r.left < vr.left ||
          r.right > vr.right ||
          r.top < vr.top ||
          r.bottom > vr.bottom
        )
          v.scrollTo({
            left: v.scrollLeft + r.left - vr.left - 24,
            top: v.scrollTop + r.top - vr.top - 24,
            behavior: "smooth",
          });
        (
          el.querySelector<HTMLElement>("textarea") ??
          el.querySelector<HTMLElement>("button")
        )?.focus({ preventScroll: true });
      }
    });
  }
  function resetTools(next: Tool = "select") {
    setTouchMode(false);
    setTool(next);
    setShapeId(null);
    connect(null);
    setEdge(null);
    tools(false);
  }
  const locateDrawingPage = useRef<((card: Card) => void) | null>(null);
  function placePage(id: string, cardId?: string, background = false) {
    if (
      workshop.get("presenting") === true ||
      !rooms.some(
        (r) =>
          r.kind === "page" &&
          r.id === id &&
          (!r.personal || boardRoom?.personal),
      )
    )
      return false;
    const target = readCards(cards).find(
      (c) => c.pageId?.toLowerCase() === id && (!cardId || c.id === cardId),
    );
    if (target) {
      if (!background) {
        if (locateDrawingPage.current) locateDrawingPage.current(target);
        else locateCard(target);
      }
    } else if (cardId) setNotice("O cartão foi removido do quadro.");
    else {
      const card = add(id, background || !!locateDrawingPage.current);
      if (!card) return false;
      if (!background) locateDrawingPage.current?.(card);
    }
    return true;
  }
  useImperativeHandle(mapCommand, () => placePage);
  function add(
    pageId?: string,
    background = false,
    near?: Card,
    point?: Point,
  ) {
    if (!background) resetTools();
    const v = viewport.current;
    const existing = near || point ? readCards(cards) : list;
    const p = freePosition(
      existing,
      point
        ? { x: Math.round(point.x - W / 2), y: Math.round(point.y - H / 2) }
        : near
          ? { x: near.x + W + 24, y: near.y }
          : {
              x: (v?.scrollLeft ?? 0) / zoom + 32,
              y: (v?.scrollTop ?? 0) / zoom + 32,
            },
    );
    if (
      existing.some(
        (c) =>
          !(
            p.x + W + 12 <= c.x ||
            c.x + W + 12 <= p.x ||
            p.y + H + 12 <= c.y ||
            c.y + H + 12 <= p.y
          ),
      )
    ) {
      setNotice(
        "O quadro está cheio. Mova ou remova um elemento para abrir espaço.",
      );
      return;
    }
    setNotice("");
    const id =
      pageId && roomId && !near
        ? placementId(cards, roomId, pageId)
        : crypto.randomUUID();
    const m = new Y.Map<unknown>();
    m.set("x", p.x);
    m.set("y", p.y);
    m.set("color", "lemon");
    if (pageId) {
      m.set("pageId", pageId);
      insertPageCard(cards, id, m, undo.current, origin.current);
      const target = readCards(cards).find((c) => c.id === id);
      if (target) {
        if (!background) locateCard(target);
        return target;
      }
    } else {
      m.set("body", new Y.Text());
      change(() => cards.set(id, m));
    }
    focus(id);
  }
  function frameOperation(fn: () => void) {
    undo.current?.stopCapturing();
    change(fn);
    undo.current?.stopCapturing();
  }
  function applyPositions(positions: Record<string, Point>) {
    if (
      !Object.entries(positions).some(([id, p]) => {
        const card = cards.get(id);
        return card && (card.get("x") !== p.x || card.get("y") !== p.y);
      })
    )
      return;
    undo.current?.stopCapturing();
    change(() => {
      for (const [id, p] of Object.entries(positions)) {
        const m = cards.get(id);
        if (m) {
          m.set("x", p.x);
          m.set("y", p.y);
        }
      }
    });
    undo.current?.stopCapturing();
  }
  function arrange(mode: Arrangement) {
    applyPositions(
      arrangeSelection(
        list.filter((c) => selectedIds.includes(c.id)),
        mode,
      ),
    );
  }
  function remove(id: string) {
    change(() => {
      const previousFrame = cards.get(id)?.get("frameId");
      cards.delete(id);
      pruneEmptyFrames(
        doc,
        typeof previousFrame === "string" ? [previousFrame] : [],
      );
      for (const [key, e] of edges)
        if (e.from === id || e.to === id) edges.delete(key);
      for (const [, m] of cards) if (m.get("to") === id) m.delete("to");
    });
    select(null);
    connect(null);
  }
  const navigation = useBoardNavigation(
    doc,
    viewport,
    zoom,
    setZoom,
    safeInsets,
    !present && !inspection && !touchMode && !branch,
    () => {
      select(null);
      setShapeId(null);
      setEdge(null);
      connect(null);
    },
  );
  const initiallyFramed = useRef<Y.Doc | null>(null);
  useEffect(() => {
    const view = viewport.current;
    if (!view || !focusCard || present) return;
    const target = list.find((item) => item.id === focusCard);
    if (!target) {
      setNotice("O cartão vinculado não está mais disponível.");
      return;
    }
    return locateCard(target);
  }, [doc, focusCard, focusVersion]);
  function locateCard(target: Card, focusLink = true, fromSearch = false) {
    if (fromSearch) navigation.commitSearch();
    else navigation.checkpoint();
    resetTools();
    setNotice("");
    const view = viewport.current;
    if (!view) return;
    initiallyFramed.current = doc;
    select(target.id);
    setZoom(1);
    const handle = requestAnimationFrame(() => {
      const safe = safeInsets();
      view.scrollTo(
        Math.max(0, safe.x + target.x + W / 2 - (view.clientWidth + 62) / 2),
        Math.max(0, safe.y + target.y + H / 2 - view.clientHeight / 2),
      );
      if (focusLink)
        nodes.current
          .get(target.id)
          ?.querySelector<HTMLElement>(".mare-pagelink")
          ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(handle);
  }

  useEffect(() => {
    const view = viewport.current;
    if (
      !view ||
      initiallyFramed.current === doc ||
      (!list.length && !shapes.size)
    )
      return;
    const frame = requestAnimationFrame(() => {
      initiallyFramed.current = doc;
      if (view.clientWidth < 850 && !present && !reading) fit(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [doc, list.length, shapes.size]);
  const touchStart = useRef<{ x: number; y: number; time: number } | null>(
    null,
  );
  const lastTap = useRef<{
    id: string;
    x: number;
    y: number;
    time: number;
  } | null>(null);
  function interruptGesture() {
    cancelLasso();
    gesture.current = null;
    touchStart.current = lastTap.current = null;
    previewAt(null);
    const live = drawing.current?.liveId;
    if (live && shapes.has(live)) change(() => shapes.delete(live));
    drawing.current = null;
    setDraft(null);
    if (live) setShapeId(null);
  }
  const [pinchCount, setPinchCount] = useState(0);
  const beforePinch = useRef({ selection, shapeId });
  const pinch = useBoardPinch(
    viewport,
    zoom,
    setZoom,
    safeInsets,
    () => {
      beforePinch.current = { selection, shapeId };
    },
    () => {
      presentation.pause();
      interruptGesture();
      setPinchCount((n) => n + 1);
      setSelection(beforePinch.current.selection.filter((id) => cards.has(id)));
      const prior = beforePinch.current.shapeId;
      setShapeId(prior && shapes.has(prior) ? prior : null);
    },
  );
  function approachCard(card: Card) {
    if (zoom >= 0.6) return;
    navigation.checkpoint();
    presentation.pause();
    const view = viewport.current;
    if (!view) return;
    select(card.id);
    setZoom(1);
    requestAnimationFrame(() => {
      const safe = safeInsets();
      // Center within the usable region to the right of the creation rail.
      view.scrollTo(
        Math.max(0, safe.x + card.x + W / 2 - (view.clientWidth + 64) / 2),
        Math.max(0, safe.y + card.y + H / 2 - view.clientHeight / 2),
      );
    });
  }
  function safeInsets(margin = false) {
    const style = viewport.current ? getComputedStyle(viewport.current) : null;
    return {
      x:
        (!margin && parseFloat(style?.getPropertyValue("--origin-x") ?? "")) ||
        parseFloat(style?.getPropertyValue("--board-safe-x") ?? "64") ||
        64,
      y:
        (!margin && parseFloat(style?.getPropertyValue("--origin-y") ?? "")) ||
        parseFloat(style?.getPropertyValue("--board-safe-y") ?? "88") ||
        88,
    };
  }
  function fit(initial = false) {
    presentation.pause();
    const v = viewport.current;
    if (!v) return;
    const safe = safeInsets(),
      margin = safeInsets(true);
    const bounds = [
      ...readCards(cards).map((c) => ({ x: c.x, y: c.y, width: W, height: H })),
      ...Array.from(shapes.values()),
    ];
    if (!bounds.length) {
      setZoom(1);
      v.scrollTo(0, 0);
      return;
    }
    const minX = Math.min(...bounds.map((c) => c.x)),
      minY = Math.min(...bounds.map((c) => c.y));
    const maxX = Math.max(...bounds.map((c) => c.x + c.width)),
      maxY = Math.max(...bounds.map((c) => c.y + c.height));
    const z = clamp(
      Math.min(
        (v.clientWidth - 2 * margin.x) / (maxX - minX),
        (v.clientHeight - 2 * margin.y) / (maxY - minY),
        1,
      ),
      0.1,
      1,
    );
    // Keep Fit as an explicit overview. Open narrow boards at a readable scale.
    if (initial && v.clientWidth <= 540 && z < 0.9) {
      const first = bounds.slice().sort((a, b) => a.y - b.y || a.x - b.x)[0];
      const scale = clamp(
        (v.clientWidth - 78) / Math.min(first.width, W),
        0.7,
        1,
      );
      setZoom(scale);
      requestAnimationFrame(() =>
        v.scrollTo(
          Math.max(
            0,
            safe.x +
              (first.x + first.width / 2) * scale -
              (v.clientWidth + 56) / 2,
          ),
          Math.max(0, safe.y + first.y * scale - 108),
        ),
      );
      return;
    }
    setZoom(z);
    requestAnimationFrame(() =>
      v.scrollTo(
        Math.max(0, safe.x + ((minX + maxX) * z) / 2 - v.clientWidth / 2),
        Math.max(0, safe.y + ((minY + maxY) * z) / 2 - v.clientHeight / 2),
      ),
    );
  }
  function zoomBy(delta: number) {
    presentation.pause();
    const v = viewport.current;
    if (!v) return;
    const safe = safeInsets();
    const z = clamp(Math.round((zoom + delta) * 100) / 100, 0.1, 2);
    if (z === zoom) return;
    let anchorX = v.clientWidth / 2;
    let anchorY = v.clientHeight / 2;
    let shiftY = 0;
    // The zoom buttons lack a pointer anchor. Keep the visible selection in
    // place, nudging it only when it would slip under the mobile inspector.
    if (inspected) {
      const x =
        safe.x + (inspected.x + inspected.width / 2) * zoom - v.scrollLeft;
      const y =
        safe.y + (inspected.y + inspected.height / 2) * zoom - v.scrollTop;
      if (x >= 0 && x <= v.clientWidth && y >= 0 && y <= v.clientHeight) {
        anchorX = x;
        anchorY = y;
        const panel = v.parentElement?.querySelector<HTMLElement>(".bs-panel");
        if (panel && v.clientWidth <= 640 && panel.getClientRects().length) {
          const bounds = panel.getBoundingClientRect();
          const top = v.getBoundingClientRect().top;
          const above = panel.dataset.top === "true";
          const low = above ? bounds.bottom - top : 56;
          const high = above ? v.clientHeight - 96 : bounds.top - top;
          const margin = Math.min(
            (inspected.height * z) / 2 + 22,
            (high - low) / 2,
          );
          if (high > low) shiftY = y - clamp(y, low + margin, high - margin);
        }
      }
    }
    const left =
      ((v.scrollLeft + anchorX - safe.x) * z) / zoom + safe.x - anchorX;
    const top =
      ((v.scrollTop + anchorY - safe.y) * z) / zoom + safe.y - anchorY + shiftY;
    setZoom(z);
    requestAnimationFrame(() =>
      v.scrollTo(Math.max(0, left), Math.max(0, top)),
    );
  }
  useEffect(() => {
    const v = viewport.current;
    if (!v) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      presentation.pause();
      const safe = safeInsets();
      const r = v.getBoundingClientRect(),
        px = e.clientX - r.left,
        py = e.clientY - r.top;
      const z = clamp(zoom * Math.exp(-e.deltaY * 0.002), 0.1, 2),
        cx = (v.scrollLeft + px - safe.x) / zoom,
        cy = (v.scrollTop + py - safe.y) / zoom;
      setZoom(z);
      requestAnimationFrame(() =>
        v.scrollTo(
          Math.max(0, safe.x + cx * z - px),
          Math.max(0, safe.y + cy * z - py),
        ),
      );
    };
    v.addEventListener("wheel", wheel, { passive: false });
    return () => v.removeEventListener("wheel", wheel);
  }, [zoom]);
  function world(e: React.PointerEvent<Element>): Point {
    const r = plane.current!.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) / zoom, 0, MAX_BOARD_X),
      y: clamp((e.clientY - r.top) / zoom, 0, MAX_BOARD_Y),
    };
  }
  function drawStart(e: React.PointerEvent<Element>, id?: string) {
    if (present || touchMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = world(e);
    if (id) {
      const original = shapes.get(id);
      if (!original) return;
      select(null);
      setEdge(null);
      connect(null);
      setShapeId(id);
      drawing.current = { kind: original.kind, points: [p], id, original };
      setDraft(original);
    } else if (tool !== "select" && tool !== "hand") {
      select(null);
      drawing.current = { kind: tool, points: [p] };
      setShapeId(null);
      setDraft(shapeFromGesture(tool, [p]));
      if (tool === "stroke") {
        const liveId = crypto.randomUUID();
        drawing.current.liveId = liveId;
        drawing.current.lastSent = Date.now();
        // A second finger may start a pinch. Keep the initial dot local.
        if (e.pointerType !== "touch")
          change(() => shapes.set(liveId, shapeFromGesture(tool, [p])));
        setShapeId(liveId);
      }
    }
  }
  function drawMove(e: React.PointerEvent<Element>) {
    const d = drawing.current;
    if (!d) return false;
    const p =
        d.corner && plane.current
          ? {
              x:
                (e.clientX - plane.current.getBoundingClientRect().left) / zoom,
              y: (e.clientY - plane.current.getBoundingClientRect().top) / zoom,
            }
          : world(e),
      first = d.points[0];
    if (d.corner && d.original) {
      setDraft(resizeCorner(d.original, d.corner, first, p, e.shiftKey));
      return true;
    }
    if (d.id && d.original) {
      const o = d.original;
      setDraft({
        ...o,
        x: clamp(
          o.x + p.x - first.x,
          0,
          Math.min(MAX_BOARD_X, WIDTH - o.width),
        ),
        y: clamp(
          o.y + p.y - first.y,
          0,
          Math.min(MAX_BOARD_Y, HEIGHT - o.height),
        ),
      });
    } else {
      if (d.kind === "stroke") {
        const last = d.points[d.points.length - 1];
        if (
          d.points.length < 2000 &&
          Math.hypot(p.x - last.x, p.y - last.y) >= 2
        )
          d.points.push(p);
      } else d.points = [first, p];
      const next = shapeFromGesture(d.kind, d.points);
      setDraft(next);
      if (d.liveId && Date.now() - (d.lastSent ?? 0) >= 120) {
        const id = d.liveId;
        change(() => shapes.set(id, next));
        d.lastSent = Date.now();
      }
    }
    return true;
  }
  function drawFinish() {
    const d = drawing.current;
    if (!d) return false;
    const draft = currentDraft.current;
    if (draft) {
      const id = d.id ?? d.liveId ?? crypto.randomUUID();
      if (d.id && d.original) {
        const latest = shapes.get(id);
        // Selection alone must never write, or resurrect a remotely deleted shape.
        if (d.corner) {
          // Drop stale geometry after a remote resize or move. Keep concurrent style edits.
          const original = d.original;
          const keys = ["x", "y", "width", "height"] as const;
          if (
            latest &&
            latest.kind === original.kind &&
            keys.every((k) => latest[k] === original[k]) &&
            keys.some((k) => draft[k] !== original[k])
          ) {
            const { x, y, width, height } = draft;
            shapeCommand(() =>
              shapes.set(id, { ...latest, x, y, width, height }),
            );
          }
        } else if (
          latest &&
          (d.original.x !== draft.x || d.original.y !== draft.y)
        ) {
          shapeCommand(() =>
            shapes.set(id, {
              ...latest,
              x: Math.min(draft.x, WIDTH - latest.width),
              y: Math.min(draft.y, HEIGHT - latest.height),
            }),
          );
        }
      } else if (d.liveId) change(() => shapes.set(id, draft));
      else shapeCommand(() => shapes.set(id, placedShape(draft)));
      setShapeId(id);
    }
    drawing.current = null;
    setDraft(null);
    if (tool !== "stroke") setTool("select");
    return true;
  }
  const endsAt = workshop.get("endsAt"),
    duration = Number(workshop.get("duration") ?? 300);
  // Every tick re-renders the whole board, so only tick during a countdown.
  useEffect(() => {
    if (typeof endsAt !== "number") return;
    return watchCountdown(endsAt, setNow);
  }, [endsAt]);
  const seconds =
    typeof endsAt === "number"
      ? Math.min(duration, Math.max(0, Math.ceil((endsAt - now) / 1000)))
      : duration;
  const running = typeof endsAt === "number" && endsAt > now;
  function adjustTimer(action: "start" | "pause" | "extend" | "finish") {
    change(() => {
      const deadline = workshop.get("endsAt");
      const total = Number(workshop.get("duration") ?? 300);
      const time = Date.now();
      if (action === "start") {
        if (typeof deadline === "number" && deadline > time) return;
        workshop.set("duration", total);
        workshop.set("endsAt", time + total * 1000);
        return;
      }
      if (typeof deadline !== "number" || deadline <= time) return;
      if (action === "pause") {
        workshop.set("duration", Math.min(total, Math.ceil((deadline - time) / 1000)));
        workshop.set("endsAt", null);
      } else if (action === "finish") {
        workshop.set("endsAt", 0);
      } else if (total <= 86400 - 60 && deadline <= 8640000000000000 - 60000) {
        workshop.set("duration", total + 60);
        workshop.set("endsAt", deadline + 60000);
      }
    });
  }
  function vote(cardId: string) {
    if (!memberId || !cards.has(cardId)) return;
    undo.current?.stopCapturing();
    change(() => toggleVote(votes, cardId, memberId));
    undo.current?.stopCapturing();
  }
  function shapeCommand(fn: () => void) {
    undo.current?.stopCapturing();
    change(fn);
    undo.current?.stopCapturing();
  }
  function resizeShape(id: string, axis: "width" | "height", value: number) {
    const s = shapes.get(id);
    if (!s || !Number.isFinite(value)) return;
    const max =
      axis === "width"
        ? Math.min(2400, WIDTH - s.x)
        : Math.min(1800, HEIGHT - s.y);
    const size = clamp(Math.round(value), 1, max),
      ratio = size / s[axis];
    const points = s.points?.map(([x, y]) =>
      axis === "width"
        ? ([clamp(x * ratio, 0, size), y] as [number, number])
        : ([x, clamp(y * ratio, 0, size)] as [number, number]),
    );
    if (size === s[axis]) return;
    shapeCommand(() =>
      shapes.set(id, { ...s, [axis]: size, ...(points ? { points } : {}) }),
    );
  }
  function duplicate() {
    if (present || gesture.current || lassoGesture.current || drawing.current)
      return;
    undo.current?.stopCapturing();
    const result = duplicateSelection(doc, selectedIds, origin.current);
    undo.current?.stopCapturing();
    if (result.error) setNotice(result.error);
    else if (result.ids.length) {
      setSelection(result.ids);
      setNotice(`${result.ids.length} notas duplicadas.`);
    }
  }
  function lassoPoint(e: React.PointerEvent<HTMLElement>): Point {
    const rect = plane.current!.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / zoom, 0, WIDTH),
      y: clamp((e.clientY - rect.top) / zoom, 0, HEIGHT),
    };
  }
  function cancelLasso() {
    if (lassoGesture.current) setSelection(lassoGesture.current.previous);
    lassoGesture.current = null;
    setLasso(null);
  }
  function finish(e: React.PointerEvent<HTMLElement>) {
    if (lassoGesture.current) {
      const rect = selectionRect(lassoGesture.current.start, lassoPoint(e));
      setSelection(
        enclosedSelection(
          touchMode ? list.filter((c) => !c.pageId) : list,
          rect,
        ),
      );
      lassoGesture.current = null;
      setLasso(null);
      return;
    }
    if (drawFinish()) return;
    const g = gesture.current;
    if (!g) return;
    if (g.id && g.moved)
      applyPositions(
        translateSelection(
          g.group,
          (e.clientX - g.px) / zoom,
          (e.clientY - g.py) / zoom,
        ),
      );
    gesture.current = null;
    previewAt(null);
  }
  function start(e: React.PointerEvent<HTMLElement>, c?: Card) {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (c && (e.shiftKey || touchMode)) return;
    if (!c) presentation.pause();
    if (!c && e.shiftKey && !present && tool === "select") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const point = lassoPoint(e);
      lassoGesture.current = { start: point, previous: [...selectedIds] };
      setLasso(selectionRect(point, point));
      setShapeId(null);
      setEdge(null);
      connect(null);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const v = viewport.current!;
    gesture.current = {
      id: c?.id,
      group: c
        ? list.filter((item) =>
            selectedIds.includes(c.id)
              ? selectedIds.includes(item.id)
              : item.id === c.id,
          )
        : [],
      px: e.clientX,
      py: e.clientY,
      x: c?.x ?? 0,
      y: c?.y ?? 0,
      scrollX: v.scrollLeft,
      scrollY: v.scrollTop,
      moved: false,
    };
    if (tool === "select") setShapeId(null);
    if (c && !selectedIds.includes(c.id)) select(c.id);
    if (!c && tool === "select" && !touchMode) select(null);
  }
  function motion(e: React.PointerEvent<HTMLElement>) {
    if (lassoGesture.current) {
      const rect = selectionRect(lassoGesture.current.start, lassoPoint(e));
      setLasso(rect);
      setSelection(
        enclosedSelection(
          touchMode ? list.filter((c) => !c.pageId) : list,
          rect,
        ),
      );
      return;
    }
    if (drawMove(e)) return;
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.px,
      dy = e.clientY - g.py;
    if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true;
    if (g.id && g.moved)
      previewAt(translateSelection(g.group, dx / zoom, dy / zoom));
    else if (!g.id) viewport.current?.scrollTo(g.scrollX - dx, g.scrollY - dy);
  }
  function startBranch(from: string, point: Point, screen: Point) {
    const position = branchPosition(list, point);
    if (!position) {
      setNotice("Escolha um espaço livre para a nova conexão.");
      return;
    }
    setNotice("");
    setBranch({ from, position, screen });
  }
  function extendSticky() {
    if (
      !branch ||
      !cards.has(branch.from) ||
      !availablePosition(list, branch.position) ||
      present
    )
      return;
    const id = crypto.randomUUID();
    frameOperation(() => {
      const item = new Y.Map<unknown>();
      item.set("x", branch.position.x);
      item.set("y", branch.position.y);
      item.set("color", "lemon");
      item.set("body", new Y.Text());
      cards.set(id, item);
      edges.set(crypto.randomUUID(), { from: branch.from, to: id });
    });
    setBranch(undefined);
    focus(id);
  }
  function openCreatedPage(id: string, cardId: string) {
    setTouchMode(false);
    select(null);
    requestAnimationFrame(() =>
      createPage?.(
        id,
        nodes.current.get(cardId)?.querySelector("button.mare-pagelink") ??
          null,
      ),
    );
  }
  function removeShape(id: string) {
    shapeCommand(() => {
      shapes.delete(id);
      if (!cards.has(id))
        for (const [key, e] of edges)
          if (e.from === id || e.to === id) edges.delete(key);
    });
    setShapeId(null);
    connect(null);
  }
  function joinObjects(from: string, id: string) {
    if (present || from === id || !targets.has(from) || !targets.has(id))
      return;
    if (edges.size >= 2000) {
      connect(null);
      setNotice("O quadro atingiu o limite de conexões.");
      return;
    }
    if (
      !readConnections(edges, list).some((e) => e.from === from && e.to === id)
    )
      shapeCommand(() => edges.set(crypto.randomUUID(), { from, to: id }));
    connect(null);
    setShapeId(cards.has(id) ? null : id);
    select(cards.has(id) ? id : null);
    const destination =
      nodes.current.get(id) ??
      plane.current?.querySelector<SVGGElement>(`[data-shape-id="${id}"]`);
    destination?.focus({ preventScroll: true });
    setEdge(null);
  }
  function choose(id: string) {
    if (connecting && connecting !== id) return joinObjects(connecting, id);
    select(id);
    setEdge(null);
  }
  const lines = readConnections(edges, list);
  const selectionMenu = useRef<HTMLDivElement>(null);
  const [selectionAnchor, anchorSelection] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [, scrollChanged] = useState(0);
  useLayoutEffect(() => {
    const menu = selectionMenu.current,
      view = viewport.current;
    if (!menu || !view) return;
    const bounds = selectedIds.flatMap((id) => {
      const el = nodes.current.get(id);
      return el ? [el.getBoundingClientRect()] : [];
    });
    if (!bounds.length) return;
    const surface = view.getBoundingClientRect();
    const minX = Math.min(...bounds.map((r) => r.left)) - surface.left;
    const maxX = Math.max(...bounds.map((r) => r.right)) - surface.left;
    const minY = Math.min(...bounds.map((r) => r.top)) - surface.top;
    const maxY = Math.max(...bounds.map((r) => r.bottom)) - surface.top;
    const w = menu.offsetWidth,
      h = menu.offsetHeight;
    const left = clamp(
      (minX + maxX) / 2,
      80 + w / 2,
      Math.max(80 + w / 2, view.clientWidth - 16 - w / 2),
    );
    // Titles scale with the canvas, while the toolbar stays in screen pixels.
    const header = view.parentElement
      ?.querySelector(".mare-boardbar")
      ?.getBoundingClientRect();
    const ceiling =
      header && surface.left + left + w / 2 >= header.left - 10
        ? header.bottom - surface.top + 10
        : 10;
    const framed = selectedIds.some((id) => cards.get(id)?.get("frameId"));
    const compact = view.clientWidth <= 740;
    const top = selectionToolbarTop({
      minY,
      maxY,
      zoom,
      framed,
      height: view.clientHeight,
      menuHeight: h,
      ceiling: compact ? Math.max(60, ceiling) : ceiling,
      compact,
    });
    anchorSelection((old) =>
      old?.left === left && old.top === top ? old : { left, top },
    );
  });
  useEffect(() => {
    const view = viewport.current;
    if (!view) return;
    const observer = new ResizeObserver(() => scrollChanged((n) => n + 1));
    observer.observe(view);
    if (selectionMenu.current) observer.observe(selectionMenu.current);
    return () => observer.disconnect();
  }, [selectedIds.join(":"), reading, touchMode, branch]);
  const position = (c: Card) => preview?.[c.id] ?? c;
  const obstacles = preview ? list.map(position) : list;
  const targets = anchors(
    list,
    shapes,
    position,
    draft && shapeId ? { id: shapeId, shape: draft } : undefined,
  );
  const pairs = new Set(lines.map((l) => l.from + ":" + l.to));
  const selectedShape = shapeId ? targets.get(shapeId) : undefined;
  const lostSource = !!connecting && !targets.has(connecting);
  useEffect(() => {
    if (present || lostSource) connect(null);
  }, [present, lostSource]);
  function focusDestination(direction: number) {
    const options = Array.from(
      plane.current?.querySelectorAll<HTMLElement | SVGElement>(
        "[data-link-target]",
      ) ?? [],
    );
    if (!options.length) return;
    const index = options.findIndex(
      (element) => element === document.activeElement,
    );
    const next =
      index === -1
        ? direction === 1
          ? 0
          : options.length - 1
        : (index + direction + options.length) % options.length;
    options[next].focus({ preventScroll: true });
    options[next].scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  const showSelectionBar =
    !present && !branch && !touchMode && selectedIds.length > 0;
  const inspected =
    tool === "select" && !present && !connecting && shapeId
      ? shapes.get(shapeId)
      : undefined;
  const view = viewport.current;
  const inset = inspected ? safeInsets() : { x: 0, y: 0 };
  const pendingSource = branch && list.find((c) => c.id === branch.from);
  const workshopTimer = (
    <div className="mare-timer" aria-label="Temporizador do workshop">
      <span className="mare-timer-title">
        <Timer size={16} /> {typeof endsAt === "number" && !running ? "Tempo encerrado" : "Temporizador"}
      </span>
      <output role="timer" aria-label="Tempo restante">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </output>
      <button className="mare-timer-toggle" onClick={() => adjustTimer(running ? "pause" : "start")}>
        {running ? "Pausar" : "Iniciar"}
      </button>
      {running ? (
        <>
          <button aria-label="Acrescentar um minuto" disabled={duration > 86400 - 60} onClick={() => adjustTimer("extend")}>
            +1 min
          </button>
          <button onClick={() => adjustTimer("finish")}>Encerrar</button>
        </>
      ) : (
        <select
          aria-label="Duração do temporizador"
          value={duration}
          onChange={(e) =>
            change(() => {
              workshop.set("duration", Number(e.target.value));
              workshop.set("endsAt", null);
            })
          }
        >
          {Array.from(new Set([60, 180, 300, 600, 900, 1800, duration]))
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {n % 60 === 0 ? `${n / 60} min` : `${n} s`}
              </option>
            ))}
        </select>
      )}
    </div>
  );
  const drawingPicker =
    context && createPage && !present
      ? (show: (card?: Card) => void) => (
          <PagePicker
            context={context}
            room={boardRoom}
            pages={pickerPages}
            onBoard={pageLocations}
            open={(id, cardId) => {
              const ok = placePage(id, cardId, true);
              show(
                ok
                  ? readCards(cards).find(
                      (c) => c.pageId === id && (!cardId || c.id === cardId),
                    )
                  : undefined,
              );
            }}
          />
        )
      : undefined;
  const officialDrawing = !!boardRoom && !!context;
  const presentationPages = context && presentation.shown && (
    <BoardLiveRead
      context={context}
      name={presentation.presenterName}
      area={{ frameId: presentation.shown.id }}
      source={{ cards: list, rooms, frames, watch: previewWatch, open }}
    />
  );
  const freero = (direct: boolean | "native" = false) => (
    <BoardFreeroPreview
      key={JSON.stringify([
        context?.organizationId,
        context?.bootstrap.membership.id,
        roomId,
        direct,
      ])}
      workshop={(showCard, synced, locateDrawing) =>
        context &&
        roomId &&
        !touchMode &&
        !present && (
          <BoardFreeroWorkshop
            synced={synced}
            areas={
              direct === "native" && presence && onlineMembers && !reading
                ? (close) => (
                    <BoardSharedAreas
                      context={context}
                      bus={presence.bus}
                      online={onlineMembers}
                      source={{
                        cards: list,
                        rooms,
                        frames,
                        watch: previewWatch,
                        open: (pageId, cardId) => {
                          if (!cardId || cards.get(cardId)?.get("pageId") !== pageId)
                            return;
                          close();
                          open(pageId, cardId);
                        },
                      }}
                    />
                  )
                : undefined
            }
            peers={(onlineMembers ?? [])
              .filter((id) => id !== context.bootstrap.membership.id)
              .map(
                (id) =>
                  context.members.find((m) => m.id === id)?.displayName ??
                  "Membro",
              )}
            picker={
              drawingPicker
                ? (close) =>
                    drawingPicker((card) => {
                      close();
                      showCard(card);
                    })
                : undefined
            }
            board={() => viewport.current?.closest(".mare-board") ?? null}
            remaining={
              typeof endsAt === "number"
                ? seconds === 0
                  ? "Fim"
                  : Math.floor(seconds / 60) +
                    ":" +
                    String(seconds % 60).padStart(2, "0")
                : undefined
            }
          >
            {(close) => (
              <>
                {workshopTimer}
                <BoardVotes
                  locateDrawing={locateDrawing && ((id) => { close(); locateDrawing(id); })}
                  locate={(card) => {
                    close();
                    showCard(card);
                  }}
                  record={
                    boardRoom && createPage && !reading
                      ? (area, pages, available) => (
                          <BoardNotesPage
                            context={context}
                            board={boardRoom}
                            doc={doc}
                            ballot={{ area, pages, available }}
                            showInDrawing
                            onCreated={({ cardId }) => {
                              close();
                              showCard(
                                readCards(cards).find(
                                  (card) => card.id === cardId,
                                ),
                              );
                            }}
                          />
                        )
                      : undefined
                  }
                  context={context}
                  roomId={roomId}
                  cards={list}
                  rooms={rooms}
                  frames={frames}
                  tally={tally}
                  vote={memberId ? vote : undefined}
                />
              </>
            )}
          </BoardFreeroWorkshop>
        )
      }
      direct={direct}
      preserveTarget={!!reading && !boardRoom}
      hideLauncher={present || !!inspection || !!branch || touchMode}
      doc={doc}
      apply={(changes, layout) =>
        shapeCommand(() => {
          applyLayout(doc, layout);
          for (const id of changes.erased ?? []) shapes.delete(id);
          for (const [id, next] of changes.shapes) shapes.set(id, next);
          for (const [id, next] of changes.edges) edges.set(id, next);
        })
      }
      shapes={shapes}
      edges={edges}
      cards={list}
      frames={() => boardFrames(doc)}
      pages={{
        official: direct === "native" && officialDrawing,
        openingDrawing: direct === "native" && officialDrawing ? openingDrawing : undefined,
        drawingEvents,
        focusCard,
        focusVersion,
        presentationPages,
        reportWorkshopFrames: setDrawingFrames,
        notesPage:
          direct === "native" && boardRoom && context && createPage && !present && !reading
            ? (notes, drawing, show) => (
                <BoardNotesPage
                  context={context}
                  board={boardRoom}
                  doc={doc}
                  notes={notes}
                  drawing={drawing}
                  showInDrawing
                  onCreated={({ cardId }) =>
                    show(readCards(cards).find((card) => card.id === cardId))
                  }
                />
              )
            : undefined,
        geometry:
          direct === "native" && !present
            ? {
                shapes,
                edges,
                apply(edits,links) {
                  if (workshop.get("presenting") === true)
                    return "A apresentação está em andamento.";
                  const plan = planShapeEdits(edits, shapes);
                  if (typeof plan === "string") return plan;
                  const connections = planLinks(links, plan, shapes, edges);
                  if (typeof connections === "string") return connections;
                  shapeCommand(() => {
                    for (const [id, link] of connections) edges.set(id,link);
                    for (const [id, shape] of plan) shapes.set(id, shape);
                  });
                },
              }
            : undefined,
        applyPageMoves:
          direct === "native" && createPage && !present
            ? (moves) => {
                if (!moves.length || workshop.get("presenting") === true)
                  return false;
                const current = new Map(readCards(cards).map((c) => [c.id, c]));
                if (
                  !moves.every(
                    ({ before, after }) =>
                      fitsBoard(after) &&
                      samePlacement(current.get(before.id), before) &&
                      rooms.some(
                        (r) =>
                          r.kind === "page" &&
                          r.id === before.pageId &&
                          (!r.personal || boardRoom?.personal),
                      ),
                  )
                )
                  return false;
                applyPositions(
                  Object.fromEntries(
                    moves.map(({ before, after }) => [before.id, after]),
                  ),
                );
                return true;
              }
            : undefined,
        dropPage:
          direct === "native" && createPage && !present
            ? (pageId, point) => {
                if (
                  workshop.get("presenting") === true ||
                  !pickerPages.some((p) => p.id === pageId)
                )
                  return;
                const prior = readCards(cards).find((c) => c.pageId === pageId);
                return (
                  prior ??
                  (cards.size < 1000
                    ? add(pageId, true, undefined, point)
                    : undefined)
                );
              }
            : undefined,
        duplicatePage:
          direct === "native" && createPage && !present
            ? (pageId, cardId) => {
                if (
                  workshop.get("presenting") === true ||
                  cards.size >= 1000 ||
                  !rooms.some(
                    (r) =>
                      r.kind === "page" &&
                      r.id === pageId &&
                      (!r.personal || boardRoom?.personal),
                  )
                )
                  return;
                const source = readCards(cards).find(
                  (c) => c.id === cardId && c.pageId === pageId,
                );
                if (source) return add(pageId, true, source);
              }
            : undefined,
        picker: direct === "native" ? drawingPicker : undefined,
        dock:
          direct === "native"
            ? {
                locate: locateDrawingPage,
                board: boardRoot,
                reading: !!reading,
                readingCard: reading ? readingCard : undefined,
                inspecting: !!inspection,
                inspectCard: inspection?.id,
                resumeInspection: inspection?.resume,
              }
            : undefined,
        guide:
          direct === "native" && !boardRoom?.personal
            ? presentation
            : undefined,
        roomId,
        context,
        rooms,
        watch: previewWatch,
        open: (pageId, cardId, query) => {
          if (cards.get(cardId)?.get("pageId") !== pageId) return;
          tools(false);
          if (query && openResult) openResult(pageId, cardId, query);
          else open(pageId, cardId);
        },
      }}
    />
  );
  return (
    <section
      ref={setBoardRoot}
      className={`mare-board ${present ? "presenting" : ""} ${touchMode ? "touch-selecting" : ""}`}
      data-inspecting={!!inspection || undefined}
      data-freero-only={officialDrawing || undefined}
      data-audience={(present && !presentation.mine) || undefined}
      aria-label="Quadro colaborativo"
      onKeyDownCapture={(e) => {
        if (e.key === "Escape" && drawing.current?.corner) {
          e.preventDefault();
          e.stopPropagation();
          drawing.current = null;
          setDraft(null);
          return;
        }
        if (!connecting || present || e.altKey || e.ctrlKey || e.metaKey)
          return;
        const el = e.target as Element;
        if (el.closest("textarea,input,select,[contenteditable=true]")) return;
        if (
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
          focusDestination(
            e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1,
          );
        } else if (
          (e.key === "Enter" || e.key === " ") &&
          el.matches("[data-link-target]")
        ) {
          const id =
            el.getAttribute("data-shape-id") ??
            el.getAttribute("data-connector-card");
          if (id) {
            e.preventDefault();
            e.stopPropagation();
            joinObjects(connecting, id);
          }
        }
      }}
      onKeyDown={(e) => {
        const editing =
          e.target instanceof HTMLElement &&
          !!e.target.closest(
            "textarea, input, select, [contenteditable='true']",
          );
        if (
          e.key === "/" &&
          !editing &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          !e.defaultPrevented &&
          findTrigger.current &&
          !(e.target as HTMLElement).closest("dialog")
        ) {
          e.preventDefault();
          findTrigger.current.click();
          return;
        }
        if (
          present &&
          presentation.mine &&
          !reading &&
          !editing &&
          !e.defaultPrevented &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey &&
          !(e.target as HTMLElement).closest(
            "dialog,.mare-route-panel,.mare-overview,.mare-workshopoptions",
          ) &&
          ["ArrowLeft", "ArrowRight"].includes(e.key)
        ) {
          e.preventDefault();
          const index = presentation.frames.findIndex(
            (f) => f.id === presentation.active?.id,
          );
          const next =
            presentation.frames[index + (e.key === "ArrowRight" ? 1 : -1)];
          if (next && !e.repeat && !presentation.busy) presentation.go(next.id);
          return;
        }
        if (e.key === "Escape") {
          if (connecting && shapes.has(connecting)) {
            e.preventDefault();
            connect(null);
            plane.current
              ?.querySelector<SVGGElement>(`[data-shape-id="${connecting}"]`)
              ?.focus({ preventScroll: true });
            return;
          }
          if (
            inspection &&
            !e.defaultPrevented &&
            !(e.target as HTMLElement).closest("dialog")
          ) {
            e.preventDefault();
            inspection.resume();
            return;
          }
          if (touchMode) {
            e.preventDefault();
            cancelTouchSelection();
            return;
          }
          tools(false);
          if (lassoGesture.current) cancelLasso();
          else select(null);
          gesture.current = null;
          previewAt(null);
          const live = drawing.current?.liveId;
          if (live) change(() => shapes.delete(live));
          connect(null);
          setEdge(null);
          setShapeId(null);
          setTool("select");
          drawing.current = null;
          setDraft(null);
        }
        if (
          !present &&
          !editing &&
          !(e.target instanceof HTMLInputElement) &&
          !(e.target instanceof HTMLTextAreaElement) &&
          !(e.target instanceof HTMLSelectElement) &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          if (
            !e.defaultPrevented &&
            !e.shiftKey &&
            ((e.key === "[" && navigation.back) ||
              (e.key === "]" && navigation.forward)) &&
            !(e.target as Element).closest("dialog")
          ) {
            e.preventDefault();
            if (!e.repeat) navigation.go(e.key === "[" ? "back" : "forward");
            return;
          }
          const shortcut = toolShortcut(e.key);
          if (e.key.toLowerCase() === "n" && !e.repeat) {
            e.preventDefault();
            add();
          }
          if (shortcut) resetTools(shortcut);
        }
        if (
          !present &&
          !editing &&
          !e.altKey &&
          !e.shiftKey &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "d" &&
          selectedIds.length
        ) {
          e.preventDefault();
          if (!e.repeat) duplicate();
        }
        if (
          !present &&
          !editing &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "a"
        ) {
          e.preventDefault();
          setSelection(
            list.filter((c) => !touchMode || !c.pageId).map((c) => c.id),
          );
        }
        if (
          !present &&
          !editing &&
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "z"
        ) {
          e.preventDefault();
          if (e.shiftKey) undo.current?.redo();
          else undo.current?.undo();
        }
      }}
    >
      {branch && (
        <BoardBranch
          branch={branch}
          available={
            !present &&
            cards.has(branch.from) &&
            availablePosition(list, branch.position)
          }
          doc={doc}
          context={context}
          board={boardRoom}
          close={() => setBranch(undefined)}
          sticky={extendSticky}
          created={createPage ? openCreatedPage : undefined}
        />
      )}
      {inspection && (
        <div className="mare-inspection">
          <button type="button" ref={resumeButton} onClick={inspection.resume}>
            <ArrowLeft size={16} />
            Voltar à leitura
          </button>
          {!inspecting && <span role="status">Nota indisponível</span>}
        </div>
      )}
      {!officialDrawing && (
        <BoardPresentation guide={presentation} reading={reading}>
          {presentationPages}
        </BoardPresentation>
      )}
      <div className={"mare-boardbar" + (more ? " expanded" : "")}>
        {presence &&
          context &&
          onlineMembers &&
          !present &&
          !inspection &&
          !reading &&
          !branch &&
          !touchMode && (
            <BoardPeers
              {...presence}
              source={{ cards: list, rooms, frames, watch: previewWatch, open }}
              context={context}
              online={onlineMembers}
              viewport={viewport}
              setZoom={setZoom}
              checkpoint={() => {
                navigation.checkpoint();
                resetTools();
                select(null);
              }}
              beforeOpen={() => tools(false)}
            />
          )}
        {!present && !inspection && !branch && !touchMode && (
          <BoardFind
            trigger={findTrigger}
            watch={previewWatch}
            context={context}
            beforeOpen={() => {
              navigation.beginSearch();
              tools(false);
            }}
            cards={list}
            pages={rooms}
            frames={frames}
            nodes={nodes}
            choose={(card, query) => {
              locateCard(card, !query, true);
              if (query && card.pageId && openResult)
                openResult(card.pageId, card.id, query);
              if (!card.pageId)
                nodes.current.get(card.id)?.focus({ preventScroll: true });
            }}
          />
        )}
        {freero("native")}
        <button
          className="mare-options"
          aria-expanded={more}
          aria-controls="board-workshop-options"
          onClick={() => tools(!more)}
        >
          Oficina
          {typeof endsAt === "number" && endsAt > now
            ? ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
            : ""}
        </button>
        <button
          title="Modo apresentação"
          aria-pressed={present}
          disabled={
            presentation.busy ||
            !presentation.available ||
            (present && !presentation.mine)
          }
          onClick={() => {
            if (present) presentation.stop();
            else presentation.start();
            setTool("select");
          }}
        >
          <Presentation size={16} />{" "}
          {present
            ? presentation.mine
              ? "Encerrar apresentação"
              : "Apresentação em curso"
            : "Apresentar"}
        </button>{" "}
        {more && (
          <div
            id="board-workshop-options"
            className="mare-workshopoptions"
            aria-label="Opções de oficina"
          >
            <div className="mare-boardactions">
              {!present && context && (
                <BoardAgenda
                  context={context}
                  doc={doc}
                  rooms={rooms}
                  commit={frameOperation}
                  onDone={() => {
                    tools(false);
                    fit();
                    setNotice(
                      "Pauta criada localmente. Confira o estado de sincronização do quadro.",
                    );
                  }}
                />
              )}
              {!present && <BoardImport doc={doc} commit={change} />}
              {!present && freero()}
              <button
                title="Exportar SVG"
                aria-label="Exportar SVG"
                onClick={() => exportSvg(list, shapes, rooms, lines)}
              >
                <Download size={16} />
              </button>
            </div>
            {workshopTimer}
            <BoardVotes
              onReservedPanel={showReservedPanel}
              context={context}
              roomId={roomId}
              cards={list}
              rooms={rooms}
              frames={frames}
              tally={tally}
              record={
                !present &&
                !reading &&
                !touchMode &&
                context &&
                boardRoom &&
                createPage
                  ? (area, pages, available) => (
                      <BoardNotesPage
                        context={context}
                        board={boardRoom}
                        doc={doc}
                        ballot={{ area, pages, available }}
                        onCreated={({ id, cardId }) => {
                          tools(false);
                          openCreatedPage(id, cardId);
                        }}
                      />
                    )
                  : undefined
              }
              vote={memberId && !touchMode ? vote : undefined}
              locate={
                present || touchMode
                  ? undefined
                  : (card) => {
                      locateCard(card);
                      if (!card.pageId)
                        nodes.current
                          .get(card.id)
                          ?.focus({ preventScroll: true });
                    }
              }
            />
          </div>
        )}
      </div>
      <div className={"mare-workshopbar" + (more ? " expanded" : "")}>
        {!present && (
          <BoardTools
            pinchCount={pinchCount}
            selection={
              inspected && shapeId
                ? shapeId
                : showSelectionBar
                  ? selectedIds.join(":")
                  : ""
            }
            active={tool}
            choose={resetTools}
            add={() => add()}
          >
            {freero(true)}
            {context && createPage && (
              <PagePicker
                context={context}
                room={boardRoom}
                pages={pickerPages}
                onBoard={pageLocations}
                open={placePage}
              />
            )}
            <TouchSelectionButton
              active={touchMode}
              onClick={() =>
                touchMode ? setTouchMode(false) : beginTouchSelection()
              }
            />
          </BoardTools>
        )}
      </div>
      {inspected && shapeId && view && (
        <BoardShapeInspector
          key={shapeId}
          shape={inspected}
          side={
            inset.x +
              (inspected.x + inspected.width / 2) * zoom -
              view.scrollLeft >
            view.clientWidth / 2
          }
          vertical={
            inset.y +
              (inspected.y + inspected.height / 2) * zoom -
              view.scrollTop >
            view.clientHeight / 2
          }
          update={(patch) => {
            const current = shapes.get(shapeId);
            if (!current) return;
            if ("text" in patch) {
              if (current.kind === "text")
                change(() => shapes.set(shapeId, { ...current, ...patch }));
              return;
            }
            if (
              "kind" in patch &&
              (current.kind === patch.kind ||
                !["rect", "ellipse"].includes(current.kind))
            )
              return;
            if ("color" in patch && patch.color === current.color) return;
            shapeCommand(() => shapes.set(shapeId, { ...current, ...patch }));
          }}
          resize={(axis, value) => resizeShape(shapeId, axis, value)}
          close={() => {
            setShapeId(null);
            plane.current
              ?.querySelector<SVGGElement>(`[data-shape-id="${shapeId}"]`)
              ?.focus({ preventScroll: true });
          }}
          startLink={(keyboard) => {
            connect(shapeId);
            if (keyboard) requestAnimationFrame(() => focusDestination(1));
            setEdge(null);
          }}
          remove={() => removeShape(shapeId)}
        />
      )}
      {touchMode && !present && (
        <TouchSelectionNotice
          count={selectedIds.length}
          onCancel={cancelTouchSelection}
          onDone={() => setTouchMode(false)}
        />
      )}
      {notice && (
        <div className="mare-boardhint" role="status">
          {notice}{" "}
          <button onClick={() => setNotice("")} aria-label="Fechar aviso">
            <X size={14} />
          </button>
        </div>
      )}
      {connecting && (
        <div
          className="mare-boardhint mare-linkhint"
          data-shape-source={shapes.has(connecting) || undefined}
        >
          <span role="status">Escolha o destino</span>
          {cards.has(connecting) && (
            <button
              onClick={(e) => {
                const source = list.find((c) => c.id === connecting);
                if (!source) return;
                const box = e.currentTarget.getBoundingClientRect();
                const p = freePosition(list, {
                  x: source.x + W + 48,
                  y: source.y,
                });
                startBranch(
                  source.id,
                  { x: p.x + W / 2, y: p.y + H / 2 },
                  { x: box.left + box.width / 2, y: box.bottom + 65 },
                );
                connect(null);
              }}
            >
              <Plus size={14} />
              Criar e conectar
            </button>
          )}
          <button onClick={() => connect(null)}>
            <X size={14} /> Cancelar
          </button>
        </div>
      )}
      {edge && (
        <div className="mare-boardhint">
          Conexão selecionada{" "}
          <button
            onClick={() => {
              shapeCommand(() => {
                if (edge.legacy) cards.get(edge.from)?.delete("to");
                else edges.delete(edge.id);
              });
              setEdge(null);
            }}
          >
            <Trash2 size={14} /> Remover conexão
          </button>
        </div>
      )}
      {showSelectionBar && (
        <div
          className="mare-selectionbar"
          data-single={selectedIds.length === 1 || undefined}
          ref={selectionMenu}
          style={
            selectionAnchor
              ? {
                  left: selectionAnchor.left,
                  top: selectionAnchor.top,
                  bottom: "auto",
                }
              : undefined
          }
          role="group"
          aria-label="Organizar notas selecionadas"
        >
          {!reading &&
            boardRoom &&
            context &&
            createPage &&
            selectedNotes.length === selectedIds.length && (
              <BoardNotesPage
                context={context}
                board={boardRoom}
                doc={doc}
                notes={selectedNotes}
                onCreated={({ id, cardId }) => openCreatedPage(id, cardId)}
              />
            )}
          {selectedPage &&
            readingCard !== selectedIds[0] &&
            rooms.some((r) => r.kind === "page" && r.id === selectedPage) && (
              <button
                className="bt-page"
                type="button"
                aria-label="Abrir página ao lado"
                title="Abrir página ao lado"
                onClick={() => open(selectedPage, selectedIds[0])}
              >
                <PanelRightOpen size={17} />
                <span>Abrir página</span>
              </button>
            )}
          <BoardFrameActions
            doc={doc}
            ids={selectedIds}
            operation={frameOperation}
          />
          <span
            className={selectedIds.length === 1 ? "bt-single" : undefined}
            role="status"
          >
            {selectedIds.length
              ? `${selectedIds.length} ${selectedIds.length === 1 ? "selecionada" : "selecionadas"}`
              : "Shift + clique para selecionar notas"}
          </span>
          {selectedIds.length >= 2 &&
            (
              [
                ["left", "Alinhar à esquerda", AlignHorizontalJustifyStart],
                [
                  "centerX",
                  "Centralizar horizontalmente",
                  AlignHorizontalJustifyCenter,
                ],
                ["right", "Alinhar à direita", AlignHorizontalJustifyEnd],
                ["top", "Alinhar ao topo", AlignVerticalJustifyStart],
                [
                  "centerY",
                  "Centralizar verticalmente",
                  AlignVerticalJustifyCenter,
                ],
                ["bottom", "Alinhar à base", AlignVerticalJustifyEnd],
                [
                  "horizontal",
                  "Distribuir horizontalmente",
                  AlignHorizontalDistributeCenter,
                ],
                [
                  "vertical",
                  "Distribuir verticalmente",
                  AlignVerticalDistributeCenter,
                ],
              ] as [Arrangement, string, typeof AlignHorizontalJustifyStart][]
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                hidden={
                  (mode === "horizontal" || mode === "vertical") &&
                  selectedIds.length < 3
                }
                title={label}
                aria-label={label}
                disabled={
                  selectedIds.length <
                  (mode === "horizontal" || mode === "vertical" ? 3 : 2)
                }
                onClick={() => arrange(mode)}
              >
                <Icon size={17} aria-hidden="true" />
              </button>
            ))}
          {selectedStickies.length > 0 && (
            <NoteColors
              selected={list
                .filter((card) => selectedStickies.includes(card.id))
                .map((card) => card.color)}
              onPick={(color) =>
                change(() =>
                  selectedStickies.forEach((id) =>
                    cards.get(id)?.set("color", color),
                  ),
                )
              }
            />
          )}
          {selectedIds.length === 1 && (
            <>
              <button
                title={selectedPage ? "Conectar página" : "Conectar nota"}
                aria-label={selectedPage ? "Conectar página" : "Conectar nota"}
                onClick={() => {
                  connect(selectedIds[0]);
                  setEdge(null);
                }}
              >
                <Link2 size={16} />
              </button>
              <button
                className="bt-remove"
                title={
                  selectedPage ? "Remover cartão do quadro" : "Excluir nota"
                }
                aria-label={
                  selectedPage ? "Remover cartão do quadro" : "Excluir nota"
                }
                onClick={() => remove(selectedIds[0])}
              >
                <Trash2 size={16} />
              </button>
            </>
          )}
          <button
            title="Duplicar seleção · Ctrl/Cmd+D"
            aria-label="Duplicar seleção"
            onClick={duplicate}
          >
            <Copy size={17} aria-hidden="true" />
          </button>
          {selectedIds.length > 0 && (
            <button
              title="Limpar seleção"
              aria-label="Limpar seleção"
              onClick={() => select(null)}
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
      <div
        className="mare-boardviewport"
        {...pinch}
        data-zoom={zoom}
        data-map-view={zoom < 0.7 || undefined}
        ref={viewport}
        onScroll={() => scrollChanged((n) => n + 1)}
        onWheel={() => presentation.pause()}
        onPointerDown={(e) => {
          if (
            e.target === e.currentTarget ||
            (e.target instanceof SVGElement && e.target.tagName === "svg")
          )
            start(e);
        }}
        onPointerMove={motion}
        onPointerUp={finish}
        onPointerCancel={interruptGesture}
      >
        <div
          style={{
            width: `calc(${WIDTH * zoom}px + var(--origin-x, var(--board-safe-x)) * 2)`,
            height: `calc(${HEIGHT * zoom}px + var(--origin-y, var(--board-safe-y)) * 2)`,
            position: "relative",
            overflow: "hidden",
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) start(e);
          }}
        >
          <div
            ref={plane}
            className="mare-boardplane"
            style={{
              left: "var(--origin-x, var(--board-safe-x))",
              top: "var(--origin-y, var(--board-safe-y))",
              width: WIDTH,
              height: HEIGHT,
              transform: `scale(${zoom})`,
            }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) start(e);
            }}
          >
            {presence && context && (
              <BoardPresence {...presence} context={context} zoom={zoom} />
            )}
            {lasso && (
              <div
                className="mare-selectionrect"
                aria-hidden="true"
                style={{
                  left: lasso.x,
                  top: lasso.y,
                  width: lasso.width,
                  height: lasso.height,
                }}
              />
            )}
            <BoardFrames
              doc={doc}
              preview={preview}
              zoom={zoom}
              onSelect={setSelection}
              onPreview={previewAt}
              onMove={applyPositions}
              disabled={present || touchMode}
            />
            <BoardPresentationSpotlight guide={presentation} />
            <svg className="mare-boardlines" width={WIDTH} height={HEIGHT}>
              <defs>
                <marker
                  id="mare-arrow"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0 0 L8 4 L0 8Z" fill="#6a969b" />
                </marker>
              </defs>
              {branch && pendingSource && (
                <g className="mare-branch-preview" aria-hidden="true">
                  <path
                    d={connectorPath(
                      pendingSource,
                      branch.position,
                      false,
                      false,
                      list,
                    )}
                    markerEnd="url(#mare-arrow)"
                  />
                  <rect
                    x={branch.position.x}
                    y={branch.position.y}
                    width={W}
                    height={H}
                    rx={6}
                  />
                </g>
              )}
              {lines.map((line, index) => {
                const c = targets.get(line.from),
                  target = targets.get(line.to);
                if (!c || !target || c.id === target.id) return null;
                const reverse = pairs.has(line.to + ":" + line.from);
                const d =
                  c.kind === "card" && target.kind === "card"
                    ? connectorPath(c, target, reverse, false, obstacles)
                    : shapePath(c, target, reverse);
                const active =
                  edge?.id === line.id && edge?.legacy === line.legacy;
                const chooseLine = () => {
                  select(null);
                  setShapeId(null);
                  setEdge(line);
                  connect(null);
                };
                return (
                  <g key={`${line.legacy ? "legacy" : "edge"}-${line.id}`}>
                    <path
                      d={d}
                      className={active ? "mare-line active" : "mare-line"}
                      markerEnd="url(#mare-arrow)"
                    />
                    <path
                      d={d}
                      className="mare-linehit"
                      role="button"
                      tabIndex={0}
                      aria-label={`Selecionar conexão ${index + 1}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={chooseLine}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          chooseLine();
                        }
                      }}
                    />
                  </g>
                );
              })}
              {Array.from(shapes).map(([id, s]) => {
                const v = draft && shapeId === id ? draft : s;
                return (
                  <g
                    key={id}
                    transform={`translate(${v.x} ${v.y})`}
                    className="mare-shape"
                    data-link-target={
                      (!!connecting && connecting !== id && targets.has(id)) ||
                      undefined
                    }
                    data-link-source={connecting === id || undefined}
                    onClick={(e) => {
                      if (connecting && targets.has(id)) {
                        e.stopPropagation();
                        joinObjects(connecting, id);
                      }
                    }}
                    role="button"
                    tabIndex={present || touchMode ? -1 : 0}
                    data-shape-id={id}
                    aria-label={`${connecting && targets.has(id) && connecting !== id ? "Conectar a" : "Selecionar forma"} ${shapeNames[v.kind]}`}
                    onPointerDown={(e) => {
                      if (connecting) {
                        e.stopPropagation();
                        return;
                      }
                      if (tool === "select") drawStart(e, id);
                    }}
                    onKeyDown={(e) => {
                      if (present || touchMode) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (connecting) {
                          joinObjects(connecting, id);
                          return;
                        }
                        select(null);
                        setShapeId(id);
                        setTool("select");
                        requestAnimationFrame(() =>
                          viewport.current?.parentElement
                            ?.querySelector<HTMLElement>(
                              ".bs-text, .bs-types [aria-pressed=true], .bs-paint [aria-pressed=true]",
                            )
                            ?.focus({ preventScroll: true }),
                        );
                      }
                      const delta: Record<string, [number, number]> = {
                        ArrowLeft: [-10, 0],
                        ArrowRight: [10, 0],
                        ArrowUp: [0, -10],
                        ArrowDown: [0, 10],
                      };
                      if (delta[e.key]) {
                        e.preventDefault();
                        const [dx, dy] = delta[e.key];
                        change(() =>
                          shapes.set(id, {
                            ...s,
                            x: clamp(
                              s.x + dx,
                              0,
                              Math.min(MAX_BOARD_X, WIDTH - s.width),
                            ),
                            y: clamp(
                              s.y + dy,
                              0,
                              Math.min(MAX_BOARD_Y, HEIGHT - s.height),
                            ),
                          }),
                        );
                      }
                      if (e.key === "Delete" || e.key === "Backspace") {
                        e.preventDefault();
                        removeShape(id);
                      }
                    }}
                  >
                    <ShapeVisual shape={v} active={shapeId === id} />
                  </g>
                );
              })}
              {draft &&
                !drawing.current?.id &&
                (!drawing.current?.liveId ||
                  !shapes.has(drawing.current.liveId)) && (
                  <g
                    transform={`translate(${draft.x} ${draft.y})`}
                    pointerEvents="none"
                  >
                    <ShapeVisual shape={draft} />
                  </g>
                )}
            </svg>
            {list.map((c) => {
              const p = position(c),
                page = rooms.find(
                  (r) => r.kind === "page" && r.id === c.pageId,
                );
              return (
                <div
                  key={c.id}
                  ref={(el) => {
                    if (el) nodes.current.set(c.id, el);
                    else nodes.current.delete(c.id);
                  }}
                  tabIndex={-1}
                  data-connector-card={c.id}
                  data-link-target={
                    (!!connecting && c.id !== connecting) || undefined
                  }
                  data-outside-stage={
                    (presentation.shown &&
                      presentation.shown.id !== c.map.get("frameId")) ||
                    undefined
                  }
                  data-inspected={
                    (!selectedIds.length && inspection?.id === c.id) ||
                    undefined
                  }
                  data-in-reader={
                    (readingCard === c.id && !!reading) || undefined
                  }
                  className={`mare-boardcard ${c.pageId ? "page-card" : "sticky-note"} ${c.color} ${selectedIds.includes(c.id) ? "selected" : ""}`}
                  style={{ left: p.x, top: p.y }}
                  onDoubleClick={(e) => {
                    if (!touchMode && zoom < 0.6) {
                      e.preventDefault();
                      approachCard(c);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (touchMode || e.pointerType !== "touch" || zoom >= 0.6)
                      return;
                    const start = touchStart.current,
                      prior = lastTap.current,
                      time = Date.now();
                    touchStart.current = null;
                    if (
                      !start ||
                      time - start.time > 350 ||
                      Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8
                    ) {
                      lastTap.current = null;
                      return;
                    }
                    if (
                      prior?.id === c.id &&
                      time - prior.time < 400 &&
                      Math.hypot(e.clientX - prior.x, e.clientY - prior.y) < 20
                    ) {
                      lastTap.current = null;
                      approachCard(c);
                    } else
                      lastTap.current = {
                        id: c.id,
                        x: e.clientX,
                        y: e.clientY,
                        time,
                      };
                  }}
                  onKeyDownCapture={(e) => {
                    if (e.key === "Tab")
                      delete e.currentTarget.dataset.pointerFocus;
                  }}
                  onBlurCapture={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null)
                    )
                      delete e.currentTarget.dataset.pointerFocus;
                  }}
                  onPointerDownCapture={(e) => {
                    if (touchMode) return;
                    e.currentTarget.dataset.pointerFocus = "true";
                    if (e.pointerType === "touch")
                      touchStart.current = {
                        x: e.clientX,
                        y: e.clientY,
                        time: Date.now(),
                      };
                    if (connecting) e.stopPropagation();
                    else if (!present && e.shiftKey) {
                      e.preventDefault();
                      toggleSelection(c.id);
                    } else if (!selectedIds.includes(c.id)) select(c.id);
                  }}
                  onClickCapture={(e) => {
                    if (touchMode) return;
                    if (e.shiftKey && !connecting && !present) {
                      e.preventDefault();
                      e.stopPropagation();
                      return;
                    }
                    if (connecting) {
                      e.preventDefault();
                      e.stopPropagation();
                      choose(c.id);
                    }
                  }}
                >
                  {touchMode && (
                    <TouchNoteSelector
                      selected={selectedIds.includes(c.id)}
                      page={!!c.pageId}
                      onToggle={() => toggleSelection(c.id)}
                    />
                  )}
                  <div className="mare-cardtop">
                    <button
                      disabled={present || touchMode}
                      className="mare-drag"
                      aria-label="Selecionar e mover elemento"
                      title="Arraste ou use as setas. Shift + espaço alterna a seleção."
                      aria-pressed={selectedIds.includes(c.id)}
                      onPointerDown={(e) => start(e, c)}
                      onKeyDown={(e) => {
                        if (e.key === " " && e.shiftKey) {
                          e.preventDefault();
                          toggleSelection(c.id);
                          return;
                        }
                        const d: Record<string, number[]> = {
                          ArrowLeft: [-10, 0],
                          ArrowRight: [10, 0],
                          ArrowUp: [0, -10],
                          ArrowDown: [0, 10],
                        };
                        if (d[e.key]) {
                          e.preventDefault();
                          applyPositions(
                            translateSelection(
                              list.filter((item) =>
                                selectedIds.includes(c.id)
                                  ? selectedIds.includes(item.id)
                                  : item.id === c.id,
                              ),
                              d[e.key][0],
                              d[e.key][1],
                            ),
                          );
                        }
                      }}
                    >
                      <Grip size={16} />
                    </button>

                    {connecting && connecting !== c.id && (
                      <button
                        aria-label="Conectar a este elemento"
                        title="Escolher destino"
                        onClick={() => choose(c.id)}
                      >
                        <Check size={15} />
                      </button>
                    )}
                  </div>
                  {c.pageId ? (
                    <button
                      className="mare-pagelink"
                      disabled={!page || touchMode}
                      onClick={() => {
                        if (!connecting && page) open(page.id, c.id);
                      }}
                    >
                      {zoom < 0.7 ? (
                        <BoardPageLabel page={page} />
                      ) : (
                        <BoardPageCard
                          watch={previewWatch}
                          page={page}
                          context={context}
                          reading={
                            readerFolded ||
                            (readingCard && readingCard !== c.id)
                              ? undefined
                              : reading
                          }
                        />
                      )}
                    </button>
                  ) : (
                    <textarea
                      readOnly={present || touchMode}
                      tabIndex={touchMode ? -1 : undefined}
                      aria-label="Texto da nota"
                      placeholder="Escreva uma ideia…"
                      value={c.body}
                      maxLength={1200}
                      onChange={(e) => {
                        const next = e.target.value;
                        change(() => {
                          let t = c.map.get("body");
                          if (!(t instanceof Y.Text)) {
                            const nt = new Y.Text(
                              typeof t === "string" ? t : "",
                            );
                            c.map.set("body", nt);
                            t = nt;
                          }
                          editText(t as Y.Text, next);
                        });
                      }}
                    />
                  )}
                  {!reservedPanel && (
                    <button
                      className={`mare-vote ${tally.has(c.id) ? "has-votes" : ""}`}
                      disabled={!memberId || touchMode}
                      title="Voto aberto e identificado. Para uma escolha reservada, use Rodadas na oficina."
                      aria-label={
                        (tally.get(c.id)?.mine
                          ? "Retirar voto aberto"
                          : "Votar em aberto") +
                        (c.pageId ? " nesta página" : " nesta nota") +
                        " · " +
                        (tally.get(c.id)?.count ?? 0)
                      }
                      aria-pressed={tally.get(c.id)?.mine ?? false}
                      onClick={() => vote(c.id)}
                    >
                      <ThumbsUp size={13} /> {tally.get(c.id)?.count ?? 0}{" "}
                      <span>Voto aberto</span>
                    </button>
                  )}
                </div>
              );
            })}
            {!present &&
              !reading &&
              !branch &&
              !touchMode &&
              !connecting &&
              !preview &&
              tool === "select" &&
              zoom >= 0.6 &&
              selectedIds.length === 1 &&
              list
                .filter((c) => c.id === selectedIds[0])
                .map((c) => (
                  <BoardConnector
                    key={c.id}
                    origin={targets.get(c.id)!}
                    targets={targets}
                    cards={list}
                    zoom={zoom}
                    arm={() => {
                      connect(c.id);
                      setEdge(null);
                    }}
                    branch={(point, screen) => startBranch(c.id, point, screen)}
                    join={(id) => joinObjects(c.id, id)}
                  />
                ))}
            {inspected &&
              selectedShape &&
              selectedShape.kind !== "card" &&
              !reading &&
              !branch &&
              !touchMode &&
              zoom >= 0.6 &&
              (!draft || drawing.current?.corner) &&
              CORNER_HANDLES.map((corner) => {
                const u = handleUnit(corner);
                const { x, y, width, height, id } = selectedShape;
                if (
                  !draft &&
                  Math.min(width, height) * zoom < 44 &&
                  corner !== "se"
                )
                  return null;
                return (
                  <span
                    key={corner}
                    aria-hidden="true"
                    data-resize-corner={corner}
                    title="Arraste para redimensionar · Shift mantém a proporção"
                    style={{
                      left: x - 5 + u.x * (width + 10),
                      top: y - 5 + u.y * (height + 10),
                      transform: "translate(-50%,-50%) scale(" + 1 / zoom + ")",
                      cursor: corner + "-resize",
                    }}
                    onPointerDown={(e) => {
                      if (
                        e.button !== 0 ||
                        !e.isPrimary ||
                        drawing.current ||
                        !plane.current
                      )
                        return;
                      e.preventDefault();
                      e.stopPropagation();
                      plane.current
                        .querySelector<SVGGElement>(`[data-shape-id="${id}"]`)
                        ?.focus({ preventScroll: true });
                      viewport.current?.setPointerCapture(e.pointerId);
                      const r = plane.current.getBoundingClientRect();
                      drawing.current = {
                        id,
                        original: inspected,
                        kind: inspected.kind,
                        corner,
                        points: [
                          {
                            x: (e.clientX - r.left) / zoom,
                            y: (e.clientY - r.top) / zoom,
                          },
                        ],
                      };
                      setDraft(inspected);
                    }}
                  />
                );
              })}
            {inspected &&
              selectedShape &&
              selectedShape.kind !== "card" &&
              !reading &&
              !draft &&
              !branch &&
              !touchMode &&
              zoom >= 0.6 && (
                <BoardConnector
                  key={selectedShape.id}
                  origin={selectedShape}
                  targets={targets}
                  cards={list}
                  zoom={zoom}
                  arm={() => {
                    connect(selectedShape.id);
                    setEdge(null);
                  }}
                  join={(id) => joinObjects(selectedShape.id, id)}
                />
              )}
            {!present && tool === "hand" && (
              <div
                className="mare-drawlayer hand"
                onPointerDown={(e) => start(e)}
              />
            )}
            {!present && tool !== "select" && tool !== "hand" && (
              <div
                className={`mare-drawlayer ${tool}`}
                onPointerDown={(e) => drawStart(e)}
              />
            )}
          </div>
        </div>
        {!present && !list.length && !shapes.size && tool === "select" && (
          <WorkshopStarter
            doc={doc}
            commit={change}
            frame={() => {
              const view = viewport.current;
              if (view) {
                setZoom(clamp((view.clientWidth - 32) / 824, 0.25, 1));
                view.scrollTo(0, 0);
              }
            }}
          />
        )}
      </div>
      {!present && (
        <div className="mare-boardhistory">
          {" "}
          <button
            title="Desfazer"
            aria-label="Desfazer"
            disabled={!history.undo}
            onClick={() => undo.current?.undo()}
          >
            <Undo2 size={16} />
          </button>
          <button
            title="Refazer"
            aria-label="Refazer"
            disabled={!history.redo}
            onClick={() => undo.current?.redo()}
          >
            <Redo2 size={16} />
          </button>
        </div>
      )}
      <div className="mare-boardzoom">
        {(navigation.back || navigation.forward) && (
          <nav
            className="board-navigation"
            aria-label="Histórico de enquadramentos"
          >
            {(["back", "forward"] as const).map((direction) => {
              const back = direction === "back";
              const label = back
                ? "Voltar ao enquadramento anterior"
                : "Avançar para o próximo enquadramento";
              const key = back ? "[" : "]";
              const Icon = back ? ChevronLeft : ChevronRight;
              return (
                <button
                  key={direction}
                  type="button"
                  aria-disabled={!navigation[direction]}
                  aria-label={label}
                  title={label + " (" + key + ")"}
                  aria-keyshortcuts={key}
                  onClick={() =>
                    navigation[direction] && navigation.go(direction)
                  }
                >
                  <Icon size={18} />
                </button>
              );
            })}
          </nav>
        )}
        <details className="mare-boardhelp">
          <summary aria-label="Ajuda e atalhos do quadro">?</summary>
          <p>
            {present
              ? presentation.mine
                ? "Use ← e → para apresentar outra moldura. Arraste o fundo para explorar sem mover o grupo."
                : "Abra o roteiro para explorar outra moldura. Retomar guia leva você à etapa ao vivo."
              : "Arraste o fundo para navegar · Use dois dedos para mover e ampliar · [ e ] voltam e avançam entre enquadramentos · Shift + arraste seleciona por área · Shift + clique seleciona notas"}
          </p>
        </details>
        <div>
          <button aria-label="Diminuir zoom" onClick={() => zoomBy(-0.1)}>
            <Minus size={16} />
          </button>
          <BoardMinimap
            viewport={viewport}
            zoom={zoom}
            insets={safeInsets}
            cards={list}
            lines={lines}
            doc={doc}
            pause={presentation.pause}
            beginMove={navigation.minimapMove}
          />
          <button aria-label="Aumentar zoom" onClick={() => zoomBy(0.1)}>
            <Plus size={16} />
          </button>
          <button
            aria-label="Enquadrar quadro"
            title="Enquadrar quadro"
            onClick={() => {
              navigation.checkpoint();
              fit();
            }}
          >
            <Focus size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
