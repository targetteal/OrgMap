import { pageDragUrl } from "./LibraryPageDrag";
import { pageOrderDrag } from "./LibraryPageOrder";
import { useEffect, useRef, useState } from "react";
import { FileText, type LucideIcon } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { canManageRoom, service, type Room } from "./model";
import {
  LibraryPageActions,
  type SidebarPageActions,
} from "./LibraryPageActions";
import { Manage } from "./Library";
import "./LibraryPageName.css";

const iconRequests = new WeakMap<FeatureContext["session"], Map<string, Promise<{ icon?: string }>>>();

function usePageIcon(c: FeatureContext, room: Room, anchor: React.RefObject<HTMLButtonElement | null>, override?: LucideIcon) {
  const scope = [c.organizationId, c.bootstrap.membership.id, c.bootstrap.authorizationRevision, room.id, room.pageEditedAt].join(":");
  const [appearance, set] = useState<{ scope: string; icon?: string }>();
  useEffect(() => {
    if (override || room.kind !== "page" || !room.pageEditedAt || !anchor.current || typeof IntersectionObserver === "undefined") return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      const cache = iconRequests.get(c.session) ?? new Map<string, Promise<{ icon?: string }>>();
      iconRequests.set(c.session, cache);
      let load = cache.get(scope);
      if (!load) {
        load = service(c).get<{ icon?: string }>("/rooms/" + room.id + "/page-cover?part=icon");
        cache.set(scope, load);
        if (cache.size > 200) cache.delete(cache.keys().next().value!);
      }
      void load.then(result => {
        if (active) set({ scope, icon: result.icon });
      }, () => { if (cache.get(scope) === load) cache.delete(scope); });
    });
    observer.observe(anchor.current);
    return () => { active = false; observer.disconnect(); };
  }, [anchor, c.session, override, room.kind, scope]);
  return !override && appearance?.scope === scope ? appearance.icon : undefined;
}

export function LibraryPageName({
  room,
  active,
  open,
  c,
  refresh,
  actions = {},
  rooms = [],
  icon,
}: {
  room: Room;
  active: boolean;
  open: () => void;
  c: FeatureContext;
  refresh: () => void;
  actions?: SidebarPageActions;
  rooms?: Room[];
  icon?: LucideIcon;
}) {
  const [draft, set] = useState<{ original: string; value: string }>();
  const [busy, save] = useState(false);
  const [error, report] = useState("");
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ref = useRef<HTMLButtonElement>(null);
  const pageIcon = usePageIcon(c, room, ref, icon);
  const Icon = icon ?? FileText;
  const canManage =
    c.bootstrap.membership.memberType !== "GUEST" && canManageRoom(c, room);
  const manage = canManage && !room.locked;
  useEffect(() => () => clearTimeout(pending.current), []);
  function begin() {
    if (!manage) return;
    clearTimeout(pending.current);
    report("");
    set({ original: room.title, value: room.title });
  }
  function close() {
    set(undefined);
    requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }));
  }
  async function submit() {
    if (!draft || !manage || busy) return;
    const title = draft.value.trim();
    if (!title) return report("Informe um título.");
    if (title === draft.original) return close();
    save(true);
    try {
      await service(c).post("/rooms/" + room.id + "/rename", {
        title,
        expectedTitle: draft.original,
      });
      refresh();
      close();
    } catch (e) {
      refresh();
      report(
        (e as { code?: string }).code === "VERSION_CONFLICT"
          ? "O título mudou. Esc para ver a alteração."
          : "Não foi possível renomear. Tente de novo.",
      );
    } finally {
      save(false);
    }
  }
  if (draft && manage)
    return (
      <div className="lib-rename">
        <input
          aria-label="Renomear página"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          maxLength={200}
          readOnly={busy}
          value={draft.value}
          onChange={(e) => set({ ...draft, value: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing || busy) return;
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
          onBlur={() => {
            if (!busy && !error) set(undefined);
          }}
        />
        {error && <small role="alert">{error}</small>}
      </div>
    );
  return (
    <div className="library-page-row">
      <button
        ref={ref}
        type="button"
        className="co-item"
        title={room.title}
        draggable
        onDragStart={(e) => {
          const url = pageDragUrl(room, location.origin);
          clearTimeout(pending.current);
          e.dataTransfer.effectAllowed = url ? "copyMove" : "move";
          e.dataTransfer.setData(pageOrderDrag, room.id);
          if (url) e.dataTransfer.setData("text/uri-list", url);
        }}
        aria-current={active ? "page" : undefined}
        aria-keyshortcuts={manage ? "F2 Alt+ArrowUp Alt+ArrowDown" : "Alt+ArrowUp Alt+ArrowDown"}
        onKeyDown={(e) => {
          if (e.key === "F2" && manage) {
            e.preventDefault();
            begin();
          }
        }}
        onClick={(e) => {
          clearTimeout(pending.current);
          if (
            !manage ||
            e.detail === 0 ||
            (e.nativeEvent instanceof PointerEvent &&
              e.nativeEvent.pointerType === "touch")
          )
            open();
          else if (e.detail === 1) pending.current = setTimeout(open, 250);
        }}
        onDoubleClick={begin}
      >
        {pageIcon ? <span className="lib-page-icon" aria-hidden="true">{pageIcon}</span> : <Icon size={16} />}
        <span>{room.title}</span>
      </button>
      {canManage ? (
        <Manage
          c={c}
          room={room}
          rooms={rooms}
          refresh={refresh}
          trigger={(organize) => (
            <LibraryPageActions
              c={c}
              room={room}
              actions={actions}
              rename={manage ? begin : undefined}
              manage={organize}
            />
          )}
        />
      ) : (
        <LibraryPageActions c={c} room={room} actions={actions} />
      )}
    </div>
  );
}
