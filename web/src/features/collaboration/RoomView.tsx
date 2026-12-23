import { Avatar } from "./ConversationAvatar";
import "./PageSideview.css";
import { RoomFollow } from "./RoomFollow";
import { PageShare } from "./PageShare";
import { PageTrail } from "./PageTrail";
import { recordSaves } from "./RecordSaveState";
import { signalRecordChange } from "./RecordSignals";
import { BoardMapAction, type BoardPageCommand } from "./BoardMapAction";
import { RoomStream } from "./RoomStream";
import { PageTitle } from "./PageTitle";
import type { PageJump } from "./PageSearchJump";
import { pageMarker } from "./CollectionClipboard";
import { CollectionRescue } from "./CollectionRescue";
import {
  useReaderPair,
  SwitchReader,
  ReaderDivider,
  ReaderToggle,
} from "./ReaderPair";
import { PagePicker } from "./PagePicker";
import { BoardFullscreen } from "./BoardFullscreen";
import { roomEditor } from "./RoomEditor";
import { beginDrawing } from "./BoardOpening";
import { loadDrawingEngine } from "./BoardFreeroBundle";
import { BoardReader, ReaderControls } from "./BoardReader";
import type { ReadingPosition, ReadingPort } from "./ReadingPosition";
import type { Visit } from "./BoardNeighbors";
import { draftJournal, type Batch } from "./DraftJournal";
import { DraftNotice, type BackupState } from "./DraftNotice";
import { PreviewWatch } from "./PreviewWatch";
import { Backlinks } from "./Backlinks";
import { batchScope, sourceResolver, canUndoBatch, undoBatch } from "./sources";
import {
  Suspense,
  useLayoutEffect,
  useSyncExternalStore,
  useMemo,
  useEffect,
  useState,
  useRef,
  useCallback,
} from "react";
import * as Y from "yjs";
import {
  ChevronLeft,
  PanelLeft,
  Maximize2,
  X,
  PanelsLeftBottom,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import {
  outbox,
  hydrate,
  service,
  writer,
  type Detail,
  type Open,
  type Room,
} from "./model";
import { paths } from "./metadata";
import { pluginFor } from "./model";
import { Manage } from "./Library";
const { Editor: Page, preload: loadPage } = roomEditor(() =>
  import("./Page").then((m) => m.Page),
);
const { Editor: BoardTrail } = roomEditor(() =>
  import("./BoardTrail").then((m) => m.BoardTrail),
);
const { Editor: Board, preload: loadBoard } = roomEditor(() =>
  import("./Board").then((m) => m.Board),
);

// Only public editor code is safe to request before the catalog resolves.
// Embedded pages and boards also call this after their kind is known.
export function preloadRoomEditor(path: string) {
  const [root, id] = path.split(/[?#]/, 1)[0].split("/").slice(1);
  if (!id) return;
  if ("/" + root === paths.boards) preloadEditor("board");
  if ("/" + root === paths.pages) preloadEditor("page");
}

function preloadEditor(kind: Room["kind"]) {
  if (kind === "board") {
    void loadBoard().catch(() => {});
    void loadDrawingEngine?.().catch(() => {});
  } else if (kind === "page") {
    void loadPage().catch(() => {});
  }
}

// Older servers send no presenceOnly flag. A new or reconnected stream
// must always reconcile changes that might have occurred during handover.
export function roomNeedsRead(event: { full?: boolean; presenceOnly?: boolean }) {
  return event.full === true || event.presenceOnly !== true;
}

// A board may renew its preview subscription or receive a heartbeat with
// exactly the same peers. Avoid rendering the whole editor again for that.
export function roomMembers(previous: string[], members: string[]) {
  return previous.length === members.length && previous.every((id, i) => id === members[i])
    ? previous : members;
}

export function RoomView(props: Parameters<typeof RoomSession>[0]) {
  const { c, room } = props;
  const identity = useMemo(
    () => crypto.randomUUID(),
    [
      c.session.account.id,
      c.session.csrfToken,
      c.organizationId,
      c.bootstrap.membership.id,
      room.id,
    ],
  );
  return <RoomSession key={identity} {...props} />;
}

function RoomSession({
  c,
  room,
  rooms,
  relationRooms,
  focus,
  open,
  refresh,
  dock,
  pagesEnabled,
  libraryJump,
  listPath,
}: {
  libraryJump?: PageJump;
  listPath?: string;
  pagesEnabled?: boolean;
  dock?: {
    jump?: PageJump;
    trail?: React.ReactNode;
    switcher?: React.ReactNode;
    expand: () => void;
    readingPort?: ReadingPort;
    preview?: PreviewWatch["reader"];
    messages?: Detail["messages"];
    close: () => void;
    itemRoute?: string;
    source: Room;
    dirty: (value: boolean) => void;
  };
  refresh: () => void;
  c: FeatureContext;
  room: Room;
  rooms: Room[];
  relationRooms?: Room[];
  focus?: string;
  open: Open;
}) {
  const [sideTarget, setSideTarget] = useState<{ id: string; route?: string; waiting: boolean }>();
  const sideId = sideTarget?.id;
  const [sideWidth, setSideWidth] = useState(50);
  const [reviewBar, setReviewBar] = useState<HTMLDivElement | null>(null);
  const side = !dock && room.kind === "page" && sideId !== room.id
    ? rooms.find(candidate => candidate.id === sideId && candidate.kind === "page")
    : undefined;
  const sideDirty = useRef(false);
  const mainReading = useRef<HTMLDivElement>(null);
  const sideOpener = useRef<{ focus: HTMLElement | null; top: number } | undefined>(undefined);
  const dirtySide = useCallback((dirty: boolean) => {
    sideDirty.current = dirty;
  }, []);
  function closeSide(force = false) {
    if (!force && sideDirty.current) {
      c.notify("Aguarde a gravação da página lateral antes de fechar.");
      return;
    }
    sideDirty.current = false;
    setSideTarget(undefined);
    const previous = sideOpener.current;
    sideOpener.current = undefined;
    requestAnimationFrame(() => {
      if (mainReading.current && previous) {
        mainReading.current.scrollTop = previous.top;
        previous.focus?.focus({ preventScroll: true });
      }
    });
  }
  function openAlongside(id: string, route?: string) {
    const known = rooms.some(candidate => candidate.id === id && candidate.kind === "page");
    if (id === room.id || (id === sideId && route === sideTarget?.route) || (!known && !route)) return;
    if (sideDirty.current) {
      c.notify("Aguarde a gravação da página lateral antes de trocar.");
      return;
    }
    if (!sideOpener.current)
      sideOpener.current = {
        top: mainReading.current?.scrollTop ?? 0,
        focus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      };
    setSideTarget({ id, route, waiting: !known });
    if (!known) refresh();
  }
  useEffect(() => {
    if (!sideTarget) return;
    if (side && sideTarget.waiting) setSideTarget({ ...sideTarget, waiting: false });
    else if (!side && !sideTarget.waiting) closeSide(true);
    else if (!side) {
      const timer = window.setTimeout(() => {
        closeSide(true);
        c.notify("Não foi possível carregar a página lateral. Tente novamente.");
      }, 9000);
      return () => window.clearTimeout(timer);
    }
  }, [sideTarget, side?.id]);

  const [doc] = useState(
      () =>
        new Y.Doc(
          room.kind === "page"
            ? {
                guid: pageMarker(
                  c.organizationId,
                  c.bootstrap.membership.id,
                  room.id,
                ),
              }
            : undefined,
        ),
    ),
    [detail, set] = useState<Detail>(),
    [issue, report] = useState(""),
    [sync, status] = useState<"saved" | "saving" | "error">("saved");
  const records = recordSaves(doc);
  const recordState = useSyncExternalStore(records.subscribe, records.snapshot, records.snapshot);
  const saveLabel = recordState === "error" ? "Registro pendente"
    : sync === "saving" || recordState === "saving" ? "Salvando…" : "Sincronizado";
  const [backup, setBackup] = useState<BackupState>("clear");
  const pendingReview = useRef(false);
  const pendingWrite = useRef(false);
  const pendingItem = useRef(false);
  const markItemSave = useCallback((pending: boolean) => {
    pendingItem.current = pending;
    dock?.dirty(pending || pendingReview.current || pendingWrite.current);
  }, [dock?.dirty]);
  const markReview = useMemo(
    () => (pending: boolean) => {
      pendingReview.current = pending;
      dock?.dirty(pending || pendingWrite.current || pendingItem.current);
    },
    [room.id],
  );
  const [storageWarning, warn] = useState(false);
  const [wide, expand] = useState(room.kind === "board");
  const [jump, seek] = useState<PageJump>();
  const [pageId, showPage] = useState<string>();
  const boardCommand = useRef<BoardPageCommand | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const page =
    room.kind === "board"
      ? rooms.find((r) => r.id === pageId && r.kind === "page")
      : undefined;
  const capture = useRef<ReadingPort["capture"]["current"]>(null);
  const [trail, setTrail] = useState<
    (Visit & {
      saved?: ReadingPosition;
      expanded?: boolean;
      focused?: string;
    })[]
  >([]);
  const current = trail.at(-1);
  const prior = trail
    .slice(0, -1)
    .filter((v) => rooms.some((r) => r.id === v.pageId && r.kind === "page"));
  const previous = prior.at(-1);
  const [inspection, inspect] = useState<string>();
  const inspecting = !!page && !!inspection;
  function resumeReading() {
    inspect(undefined);
    requestAnimationFrame(() => {
      const active = stage.current?.querySelector<HTMLElement>(
        ".co-board-reader:not([data-behind])",
      );
      const links = active?.querySelectorAll<HTMLElement>("[data-neighbor]");
      const target =
        Array.from(links ?? []).find(
          (el) => el.dataset.neighbor === inspection,
        ) ??
        active?.querySelector<HTMLElement>(
          ".mare-trail-count, .mare-trail-back",
        );
      if (!target) return;
      target.dataset.resuming = "true";
      target.focus({ preventScroll: true });
      delete target.dataset.resuming;
    });
  }
  useLayoutEffect(() => {
    inspect(undefined);
  }, [page?.id]);
  const pair = useReaderPair(stage, page, rooms, room);
  const reference = pair.reference;
  // An archived primary must not take a still-authorized second editor with it.
  useLayoutEffect(() => {
    if (!page && reference) {
      setTrail([{ pageId: reference.id, cardId: pair.cardId }]);
      showPage(reference.id);
    }
  }, [page?.id, reference?.id]);
  const opener = useRef<HTMLElement | null>(null);
  const camera = useRef<{
    element: HTMLElement;
    x: number;
    y: number;
    expectedX: number;
    expectedY: number;
    zoom?: string;
  } | null>(null);
  useLayoutEffect(() => {
    const old = camera.current;
    if (!page && reference) return;
    if (!page) {
      // Undo only the displacement we made for the panel. Keep the reader's manual navigation.
      if (
        old &&
        old.element.dataset.zoom === old.zoom &&
        old.element.scrollLeft === old.expectedX &&
        old.element.scrollTop === old.expectedY
      )
        old.element.scrollTo(old.x, old.y);
      camera.current = null;
      return;
    }
    const card = opener.current?.closest<HTMLElement>(".mare-boardcard");
    const element = card?.closest<HTMLElement>(".mare-boardviewport");
    if (!card || !element) return;
    if (
      !old ||
      old.zoom !== element.dataset.zoom ||
      old.expectedX !== element.scrollLeft ||
      old.expectedY !== element.scrollTop
    ) {
      camera.current = {
        element,
        x: element.scrollLeft,
        y: element.scrollTop,
        expectedX: element.scrollLeft,
        expectedY: element.scrollTop,
        zoom: element.dataset.zoom,
      };
    }
    if (getComputedStyle(element).visibility === "hidden") return;
    const box = card.getBoundingClientRect(),
      area = element.getBoundingClientRect();
    const shift = (lo: number, hi: number) => (lo < 0 ? lo : Math.max(0, hi));
    element.scrollBy(
      shift(box.left - area.left - 70, box.right - area.right + 22),
      shift(box.top - area.top - 70, box.bottom - area.bottom + 60),
    );
    if (camera.current) {
      camera.current.expectedX = element.scrollLeft;
      camera.current.expectedY = element.scrollTop;
    }
  }, [page?.id, current?.cardId]);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (dock) closeButton.current?.focus({ preventScroll: true });
  }, [room.id]);
  function visitBoard(next: Visit, back = false, query?: string) {
    const target = query ? { pageId: next.pageId, query } : undefined;
    if (
      reference &&
      (next.pageId === reference.id || next.pageId === page?.id)
    ) {
      seek(target);
      pair.focus(next.pageId);
      return;
    }
    if (pair.busy(page?.id)) {
      c.notify("Confira as alterações pendentes na página antes de trocar.");
      return;
    }
    if (!rooms.some((r) => r.kind === "page" && r.id === next.pageId)) return;
    const cards = stage.current?.querySelectorAll<HTMLElement>(
      "[data-connector-card]",
    );
    const card = Array.from(cards ?? []).find(
      (el) => el.dataset.connectorCard === next.cardId,
    );
    if (card)
      opener.current = card.querySelector<HTMLElement>(".mare-pagelink");
    else if (!page) opener.current = document.activeElement as HTMLElement;
    inspect(undefined);
    if (reference) pair.focus(next.pageId);
    if (back) setTrail(prior);
    else if (!page || !current) setTrail([next]);
    else if (next.pageId !== current.pageId || next.cardId !== current.cardId)
      setTrail([
        ...trail.slice(-39, -1),
        {
          ...current,
          saved: capture.current?.(),
          expanded: !!stage.current?.querySelector(".mare-trail-list"),
          focused:
            document.activeElement?.getAttribute("data-neighbor") ?? undefined,
        },
        next,
      ]);
    seek(target);
    showPage(next.pageId);
  }
  const viewPage: Open = (id, mid) => {
    if (
      room.kind === "board" &&
      rooms.some((r) => r.id === id && r.kind === "page")
    )
      return visitBoard({ pageId: id, cardId: mid });
    if (pair.busy()) {
      c.notify("Confira as alterações pendentes na página antes de trocar.");
      return;
    }
    if (!rooms.some((r) => r.id === id && r.kind === "page")) {
      open(id, mid);
      return;
    }

    opener.current = document.activeElement as HTMLElement;
    showPage(id);
  };
  function closePage(id = page?.id) {
    if (pair.busy(id)) {
      c.notify("Confira as alterações pendentes na página antes de fechar.");
      return;
    }
    seek(undefined);
    if (reference && page) {
      const keep = id === reference.id ? page : reference;
      if (keep === reference) {
        setTrail([{ pageId: keep.id, cardId: pair.cardId }]);
        showPage(keep.id);
      }
      pair.clear();
      pair.focus(keep.id);
      return;
    }
    showPage(undefined);
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
  }
  const [focusVersion, repeatFocus] = useState(0);
  const locating = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => locating.current?.abort(), [page?.id]);
  async function locateSource(target: string, occurrence?: string) {
    if (reference && (target === reference.id || target === page?.id)) {
      pair.focus(target);
      return;
    }
    if (pair.busy()) {
      c.notify("Aguarde a gravação da página antes de abrir a origem.");
      return;
    }
    if (target !== room.id || !occurrence) {
      if (
        room.kind === "board" &&
        target !== page?.id &&
        rooms.some((r) => r.id === target && r.kind === "page")
      )
        return visitBoard({ pageId: target });
      open(target, occurrence);
      return;
    }
    locating.current?.abort();
    const controller = new AbortController();
    locating.current = controller;
    try {
      // A committed move can precede the corresponding live notification.
      const fresh = await service(c).get<Detail>(
        "/rooms/" + target,
        controller.signal,
      );
      if (controller.signal.aborted || pair.busy()) return;
      hydrate(doc, fresh.updates);
      camera.current = null;
      pair.clear();
      opener.current = null;
      showPage(undefined);
      if (occurrence === focus) repeatFocus((n) => n + 1);
      open(target, occurrence);
    } catch {
      if (!controller.signal.aborted)
        c.notify("Não foi possível localizar a nota de origem.");
    }
  }
  const [people, presence] = useState<string[]>([]);
  const previewWatch = useMemo(() => new PreviewWatch(), [room.id]);
  const canPreview = !!detail && !issue && room.kind === "page";
  useEffect(() => {
    if (canPreview && dock?.preview) return dock.preview.attach(room.id, doc);
  }, [canPreview, dock?.preview, room.id, doc]);
  const cursorBus = useMemo(() => new EventTarget(), [room.id]);
  const online = people.length;
  const names = people.map(
    (id) => c.members.find((m) => m.id === id)?.displayName ?? "Membro",
  );
  const channels = rooms
    .filter((r) => r.kind === "channel")
    .map((r) => r.id)
    .sort()
    .join(",");
  const resolveMessage = useMemo(
    () =>
      sourceResolver(
        c,
        rooms,
        dock?.messages
          ? { id: dock.source.id, messages: dock.messages }
          : undefined,
      ),
    [
      channels,
      c.organizationId,
      c.bootstrap.membership.id,
      c.members,
      dock?.source.id,
      dock?.messages,
    ],
  );
  const acknowledged = useRef<() => Promise<boolean>>(() =>
    Promise.resolve(false),
  );
  const key = batchScope(c, room.id);
  const drawing = useRef<ReturnType<typeof beginDrawing> | null>(null);
  const reload = useRef(() => {}),
    retry = useRef(() => {});
  useEffect(() => {
    preloadEditor(room.kind);
    if (room.kind === "board" && loadDrawingEngine)
      drawing.current = beginDrawing(c, room.id);
    function cancelDrawing() {
      drawing.current?.cancel();
      drawing.current = null;
    }
    const api = service(c),
      path = "/rooms/" + room.id;
    const journal = draftJournal(c, room.id);
    let protectionRevision = 0;
    const updates = writer(
      (update, key) =>
        c.api(
          "/organizations/" +
            c.organizationId +
            "/collaboration" +
            path +
            "/updates",
          {
            method: "POST",
            body: { update, memberId: c.bootstrap.membership.id, ...(protectionRevision ? { protectionRevision } : {}) },
            key,
            expectedSessionCsrf: c.session.csrfToken,
          },
        ),
      (next) => {
        status(next);
        pendingWrite.current = next !== "saved";
        dock?.dirty(pendingReview.current || pendingWrite.current || pendingItem.current);
      },
      outbox(c, room.id),
      journal,
      setBackup,
    );
    acknowledged.current = updates.acknowledged;
    doc.on("update", updates.push);
    const resume = () => {
      if (!document.hidden) {
        if (recovered && updates.dirty()) void updates.flush();
        reload.current();
      }
    };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    retry.current = () => updates.retry();
    const guard = c.registerNavigationGuard?.(() =>
      pendingReview.current
        ? "Revise a cópia local da página antes de sair."
        : updates.dirty()
          ? "Aguarde a gravação das alterações antes de sair."
          : null,
    );
    const unload = (e: BeforeUnloadEvent) => {
      if (updates.dirty() || pendingReview.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", unload);
    let timer: ReturnType<typeof setTimeout>,
      prev: string | undefined,
      stopped = false,
      ctrl: AbortController | undefined;
    let fullRead = false,
      reading = false,
      pending = false,
      recovered = false;
    let retryWatch: ReturnType<typeof setTimeout>;
    const live = new RoomStream(
      (query) =>
        new EventSource(
          "/api/v1/organizations/" +
            c.organizationId +
            "/collaboration" +
            path +
            "/live" +
            query,
        ),
      (current) => {
        current.addEventListener("records", () => {
          if (!stopped && live.current === current && !document.hidden)
            signalRecordChange(doc);
        });
        current.addEventListener("catalog", () => {
          if (!stopped && live.current === current && !document.hidden)
            refresh();
        });
        current.addEventListener("previews", (event) => {
          if (!stopped && live.current === current && !document.hidden)
            previewWatch.invalidate(JSON.parse(event.data));
        });
        if (room.kind === "board") {
          current.addEventListener("drawing", () => {
            if (!stopped && current === live.current && !document.hidden)
              cursorBus.dispatchEvent(new Event("drawing"));
          });
          for (const name of ["cursors", "views"])
            current.addEventListener(name, (e) => {
              if (!stopped && current === live.current && !document.hidden)
                cursorBus.dispatchEvent(
                  new CustomEvent(name, {
                    detail: JSON.parse((e as MessageEvent).data),
                  }),
                );
            });
        }
        current.onmessage = (e) => {
          if (stopped || current !== live.current) return;
          const event = JSON.parse(e.data);
          presence(previous => roomMembers(previous, event.members ?? []));
          if (!document.hidden && roomNeedsRead(event)) void read();
        };
        current.onerror = () => {
          if (current !== live.current) return;
          presence([]);
          if (!stopped) {
            clearTimeout(timer);
            timer = setTimeout(read, 1200);
          }
        };
      },
    );
    let desiredQuery = previewWatch.query;
    let unavailable = false;
    function connect() {
      if (!unavailable && !stopped && typeof EventSource !== "undefined")
        live.connect(desiredQuery);
    }
    previewWatch.changed = () => {
      clearTimeout(retryWatch);
      retryWatch = setTimeout(() => {
        desiredQuery = previewWatch.query;
        connect();
      }, 240);
    };
    connect();
    async function read() {
      if (stopped) return;
      if (reading) {
        pending = true;
        return;
      }
      reading = true;
      clearTimeout(timer);
      const signal = (ctrl = new AbortController()).signal;
      try {
        const full = fullRead;
        fullRead = false;
        const next = await api.get<Detail>(
          path + (prev && !full ? "?known=" + encodeURIComponent(prev) : ""),
          signal,
        );
        if (stopped || signal.aborted) return;
        protectionRevision = next.protectionRevision ?? 0;
        if (next.updates.length) hydrate(doc, next.updates);
        if (!recovered) {
          let saved: Batch[] = [];
          try {
            if (journal) saved = await journal.restore();
          } catch (error) {
            if (stopped || signal.aborted) return;
            if (
              (error as Error)?.message === "DRAFT_AUTH_CHANGED" ||
              typeof (error as { code?: unknown })?.code === "string"
            )
              throw error;
            warn(true);
          }
          if (stopped || signal.aborted) return;
          recovered = true;
          updates.recover(doc, saved);
        }
        prev = next.revision;
        set((old) => old ?? next);
        unavailable = false;
        connect();
        report("");
      } catch (e) {
        fullRead = true;
        if (signal.aborted || stopped) return;
        cancelDrawing();
        if ((e as { code?: string }).code === "NETWORK_ERROR") {
          report("Sem conexão. Tentando reconectar…");
        } else {
          prev = undefined;
          unavailable = true;
          clearTimeout(retryWatch);
          live.close();
          presence([]);
          set(undefined);
          report(
            "Conteúdo indisponível. Verifique o acesso e os módulos ativos.",
          );
          return;
        }
      } finally {
        reading = false;
        if (pending && !stopped) {
          pending = false;
          queueMicrotask(read);
        }
      }
      if (!stopped && !signal.aborted)
        timer = setTimeout(
          read,
          document.hidden
            ? 16000
            : live.current?.readyState === 1
              ? 7500
              : 1600,
        );
    }
    reload.current = () => { void read(); };
    void read();
    return () => {
      stopped = true;
      cancelDrawing();
      previewWatch.changed = undefined;
      clearTimeout(retryWatch);
      live.close();
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      clearTimeout(timer);
      ctrl?.abort();
      guard?.();
      doc.off("update", updates.push);
      updates.close();
      window.removeEventListener("beforeunload", unload);
    };
  }, [
    doc,
    room.id,
    c.organizationId,
    c.bootstrap.membership.id,
    c.session.csrfToken,
  ]);
  return (
    <div className="co-room" data-kind={room.kind} data-wide={wide}>
      <div className="co-title">
        {dock ? (
          <>
            <button
              ref={closeButton}
              aria-label={
                dock.source.kind === "page"
                  ? "Fechar página lateral"
                  : dock.source.kind === "channel"
                  ? "Fechar página no canal"
                  : "Fechar página no quadro"
              }
              title="Fechar página"
              onClick={dock.close}
            >
              <X size={17} />
            </button>
            <ReaderControls />
            <button
              aria-label="Abrir na Base de conhecimento"
              title="Abrir na Base de conhecimento"
              onClick={dock.expand}
            >
              <Maximize2 size={16} />
            </button>
          </>
        ) : (
          <>
            <button
              className="co-expand"
              aria-label={wide ? "Mostrar lista" : "Recolher lista"}
              title={wide ? "Mostrar lista" : "Recolher lista"}
              onClick={() => expand(!wide)}
            >
              <PanelLeft size={17} />
            </button>
            <button
              className="co-back"
              aria-label="Voltar à lista"
              onClick={() =>
                c.navigate(listPath ?? paths[pluginFor[room.kind]])
              }
            >
              <ChevronLeft size={18} />
            </button>
          </>
        )}
        {room.kind === "board" && !dock && (
          <BoardFullscreen notify={c.notify} />
        )}
        {room.kind==="page" && !dock ? <PageTrail room={room} rooms={rooms} open={open} home={()=>c.navigate(listPath ?? paths[pluginFor.page])}>
        <h2 aria-current="page" title={room.title}>{room.title}
            <span className="ls-meta">
              {room.personal && <span>Só você</span>}
              {online > 1 && (
                <span title={names.join(", ")}>{online} aqui</span>
              )}
              {detail && sync !== "error" && (
                <span role="status">
                  {saveLabel}
                </span>
              )}
            </span>
        </h2></PageTrail> : <h2 title={room.title}>
          {room.title}
        </h2>}
        {!dock && !room.personal && c.bootstrap?.modules?.platform !== false && <RoomFollow key={[c.organizationId,c.bootstrap?.membership?.id,c.bootstrap?.authorizationRevision,room.id].join(":")} c={c} id={room.id}/>}
        {reference && page && !inspecting && (
          <ReaderToggle folded={pair.folded} toggle={pair.toggle} />
        )}
        {room.personal && <small>Só você</small>}
        {room.circleId && (
          <button
            className="co-linked"
            onClick={() => c.navigate("/circles/" + room.circleId)}
          >
            {c.structure.nodes.find((n) => n.entityId === room.circleId)
              ?.name ?? "Círculo"}
          </button>
        )}
        {room.kind === "page" && online > 0 && (
          <div className="co-presence" role="group" aria-label={`Pessoas nesta página: ${names.join(", ")}`}>
            {names.slice(0, 4).map((name, index) => (
              <span className="co-presence-avatar" key={people[index]} title={name} aria-label={name}>
                <Avatar id={people[index]} name={name} small />
              </span>
            ))}
            {online > 4 && <span className="co-presence-avatar" title={names.slice(4).join(", ")}>+{online - 4}</span>}
          </div>
        )}
        {room.kind !== "page" && online > 1 && <small className="co-online" title={names.join(", ")}>{online} aqui</small>}
        {detail && !dock && (
          <Backlinks
            context={c}
            room={room}
            open={open}
            board={
              room.kind === "board" && pagesEnabled && !page && !issue
                ? {
                    doc,
                    command: boardCommand,
                    read: (id, source) => {
                      visitBoard({ pageId: id });
                      opener.current = source;
                    },
                    pages: rooms,
                    personal: room.personal,
                  }
                : undefined
            }
          />
        )}
        {room.locked && <small role="status">{room.managedBy === "positions" ? "Atualizado por Cargos" : "Página bloqueada"}</small>}
        {room.kind === "page" && <div className="co-review-bar" ref={setReviewBar} />}
        {!dock && room.kind==="page" && detail && <PageShare key={room.id} refresh={refresh} c={c} room={room} doc={doc} saved={sync==="saved"&&!issue}/>}
        {(!dock || dock.itemRoute) && (
          <Manage
            studio={detail && room.kind==="page" && room.pageStudio ? doc : undefined}
            rooms={rooms}
            c={c}
            room={room}
            refresh={refresh}
            disabled={sync !== "saved"}
          />
        )}
        {detail && sync !== "error" && (
          <small role="status">
            {saveLabel}
          </small>
        )}
      </div>
      {dock?.switcher}
      {!detail && sync === "error" && (
        <p role="status" className="rp-warning">
          Há alterações sem confirmação. Recarregue a página para verificar o
          acesso antes de sincronizar.
        </p>
      )}
      {detail && sync === "error" && (
        <DraftNotice
          backup={backup}
          retry={() => retry.current()}
          doc={doc}
          roomId={room.id}
        />
      )}
      {room.kind === "page" && detail && sync === "error" && (
        <CollectionRescue
          doc={doc}
          roomId={room.id}
          c={c}
          retry={() => retry.current()}
        />
      )}
      {storageWarning && detail && sync !== "error" && (
        <div role="alert">
          Não foi possível abrir a cópia local. Aguarde a sincronização antes de
          fechar esta aba.
        </div>
      )}
      {issue && (
        <div role="alert">
          {issue} <button onClick={() => reload.current()}>Recarregar</button>
        </div>
      )}
      <Suspense fallback={<p role="status">Abrindo espaço…</p>}>
        {!detail ? (
          !issue && <p role="status" className="co-loading-room">Carregando…</p>
        ) : room.kind === "board" ? (
          <div
            ref={stage}
            className="co-board-stage"
            data-reading={!!page && !inspecting && !pair.folded}
            data-folded={pair.folded || undefined}
            data-inspecting={inspecting || undefined}
          >
              <Board
                openingDrawing={drawing}
                mapCommand={boardCommand}
                previewWatch={previewWatch}
                openResult={(pageId, cardId, query) =>
                  visitBoard({ pageId, cardId }, false, query)
                }
                createPage={
                  pagesEnabled
                    ? (id, openerElement) => {
                        setTrail([
                          {
                            pageId: id,
                            cardId: openerElement?.closest<HTMLElement>(
                              "[data-connector-card]",
                            )?.dataset.connectorCard,
                          },
                        ]);
                        opener.current = openerElement;
                        showPage(id);
                        refresh();
                      }
                    : undefined
                }
                focusCard={focus}
                focusVersion={focusVersion}
                roomId={room.id}
                onlineMembers={people}
                drawingEvents={cursorBus}
                context={c}
                presence={
                  online > 1 ? { bus: cursorBus, roomId: room.id } : undefined
                }
                reading={page?.id}
                readerFolded={pair.folded}
                inspection={
                  inspecting
                    ? { id: inspection, resume: resumeReading }
                    : undefined
                }
                readingCard={page && current?.cardId}
                memberId={c.bootstrap.membership.id}
                doc={doc}
                rooms={rooms}
                open={viewPage}
              />
            {page && reference && <ReaderDivider stage={stage} />}
            {[page, reference].map((documentRoom, index) => {
              if (!documentRoom) return null;
              const second = index === 1;
              const other = second ? page : reference;
              const close = () => closePage(documentRoom.id);
              const visit = second
                ? { pageId: documentRoom.id, cardId: pair.cardId }
                : current;
              const priorPage = second ? undefined : previous;
              const related = pair.eligible.filter(
                (r) => r.id !== documentRoom.id,
              );
              return (
                <BoardReader
                  key={documentRoom.id}
                  readerId={documentRoom.id}
                  pair={other ? (second ? "second" : "first") : undefined}
                  behind={!!other && pair.visible?.id !== documentRoom.id}
                  activate={
                    other ? () => pair.activate(documentRoom.id) : undefined
                  }
                  close={close}
                >
                  <Suspense fallback={<p role="status">Abrindo página…</p>}>
                    <RoomView
                      c={c}
                      room={documentRoom}
                      rooms={rooms.filter(
                        (r) => !r.personal || documentRoom.personal,
                      )}
                      refresh={refresh}
                      open={locateSource}
                      dock={{
                        jump:
                          jump?.pageId === documentRoom.id ? jump : undefined,
                        close,
                        source: room,
                        preview: previewWatch.reader,
                        expand: () => {
                          if (pair.busy())
                            return c.notify(
                              "Aguarde a gravação das páginas antes de abrir a Base.",
                            );
                          open(documentRoom.id);
                        },
                        switcher: other ? (
                          <SwitchReader other={other} focus={pair.focus} />
                        ) : undefined,
                        readingPort:
                          !second
                            ? { capture, saved: current?.saved }
                            : undefined,
                        trail:
                          visit?.pageId === documentRoom.id ? (
                            <BoardTrail
                              doc={doc}
                              rooms={rooms}
                              source={room.title}
                              close={close}
                              key={visit.cardId ?? visit.pageId}
                              initialExpanded={
                                second ? undefined : current?.expanded
                              }
                              focused={second ? undefined : current?.focused}
                              visit={visit}
                              paired={!!other}
                              compare={!other ? pair.open : undefined}
                              eligible={related}
                              actions={
                                !other ? (
                                  <>
                                    {!visit.cardId &&
                                      pagesEnabled &&
                                      !issue && (
                                        <BoardMapAction
                                          board={{
                                            doc,
                                            command: boardCommand,
                                            pages: rooms,
                                            personal: room.personal,
                                          }}
                                          id={documentRoom.id}
                                          personal={documentRoom.personal}
                                          ready={() => {
                                            if (!pair.busy(documentRoom.id))
                                              return true;
                                            c.notify(
                                              "Confira as alterações pendentes na página antes de voltar ao quadro.",
                                            );
                                            return false;
                                          }}
                                          done={() => {
                                            opener.current = null;
                                            close();
                                          }}
                                        />
                                      )}
                                    {related.length ? (
                                      <PagePicker
                                        compare
                                        context={c}
                                        room={room}
                                        pages={related}
                                        open={pair.open}
                                      />
                                    ) : null}
                                  </>
                                ) : null
                              }
                              previous={
                                rooms.find((r) => r.id === priorPage?.pageId)
                                  ?.title
                              }
                              back={() =>
                                priorPage && visitBoard(priorPage, true)
                              }
                              follow={visitBoard}
                              locate={(id) => {
                                pair.activate(documentRoom.id);
                                inspect(id);
                              }}
                            />
                          ) : null,
                        dirty: (value) => pair.dirty(documentRoom.id, value),
                      }}
                    />
                  </Suspense>
                </BoardReader>
              );
            })}
          </div>
        ) : (
          <>
            {dock?.trail}
            <div className="ci-workspace" data-page-sideview={!!side || !!sideTarget?.waiting}>
              <div className="co-scroll" ref={mainReading}>
                {dock && !dock.trail && !dock.itemRoute && (
                  <button className="co-source-board" onClick={dock.close}>
                    <PanelsLeftBottom size={15} />
                    Voltar a {dock.source.title}
                  </button>
                )}
                {canUndoBatch(key) && (
                  <div className="co-undo" role="status">
                    Registro acrescentado.
                    <button
                      disabled={sync !== "saved"}
                      onClick={() => {
                        if (!undoBatch(key, doc))
                          c.notify(
                            "O registro mudou. Confira os blocos antes de removê-los.",
                          );
                      }}
                    >
                      Desfazer registro
                    </button>
                  </div>
                )}
                <Page
                  refreshCatalog={refresh}
                  onReview={markReview}
                  reviewBar={reviewBar}
                  itemRoute={dock?.itemRoute}
                  closeItemPage={dock?.itemRoute ? dock.close : undefined}
                  onItemSavePending={markItemSave}
                  heading={<PageTitle c={c} room={room} refresh={refresh} />}
                  acknowledged={acknowledged}
                  roomId={room.id}
                  context={c}
                  relationRooms={relationRooms}
                  openAlongside={!dock && pagesEnabled ? openAlongside : undefined}
                  openItemAlongside={!dock && pagesEnabled ? openAlongside : undefined}
                  jump={dock?.jump ?? libraryJump}
                  readingPort={dock?.readingPort}
                  {...{ doc, rooms, open, resolveMessage }}
                />
              </div>
              {!side && sideTarget?.waiting && (
                <aside className="co-page-sideview co-page-sideview-loading" style={{ width: sideWidth + "%" }}>
                  <span role="status">Abrindo página do item…</span>
                  <button type="button" onClick={() => closeSide()}>Fechar</button>
                </aside>
              )}
              {side && (
                <aside className="co-page-sideview" aria-label={"Página lateral · " + side.title}
                  style={{ width: sideWidth + "%" }}>
                  <div className="co-page-sideview-size">
                    <input type="range" aria-label="Largura da página lateral" min={35} max={65}
                      value={sideWidth} onChange={event => setSideWidth(event.currentTarget.valueAsNumber)} />
                  </div>
                  <RoomView key={side.id + (sideTarget?.route ?? "")} c={c} rooms={rooms} room={side} relationRooms={relationRooms}
                    refresh={refresh} pagesEnabled={pagesEnabled}
                    open={(id, occurrence) => {
                      if (id === room.id) closeSide();
                      else if (rooms.some(candidate => candidate.id === id && candidate.kind === "page"))
                        openAlongside(id);
                      else if (!sideDirty.current) open(id, occurrence);
                      else c.notify("Aguarde a gravação da página lateral antes de sair.");
                    }}
                    dock={{
                      source: room,
                      itemRoute: sideTarget?.route,
                      close: () => closeSide(),
                      expand: () => {
                        if (sideDirty.current) {
                          c.notify("Aguarde a gravação da página lateral antes de abrir.");
                          return;
                        }
                        if (sideTarget?.route) c.navigate(sideTarget.route);
                        else open(side.id);
                      },
                      dirty: dirtySide,
                    }}
                  />
                </aside>
              )}
            </div>
          </>
        )}
      </Suspense>
    </div>
  );
}
