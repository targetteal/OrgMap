import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import type { FeatureContext } from "../../feature-contract";
import { canManageRoom, service, type Room } from "./model";

export const pageOrderDrag = "application/x-orgmap-page-order";
type Position = "before" | "inside" | "after";
type Rank = Record<string, string[]>;
const keyOf = (personal: boolean, parent?: string | null) => (personal ? "personal:" : "shared:") + (parent ?? "");

export function useLibraryPageOrder(
  context: FeatureContext, rooms: Room[], refresh: () => void, reveal: (parent: string) => void,
) {
  const scope = "orgmap:page-order:" + context.organizationId + ":" + context.bootstrap.membership.id;
  const [cache, set] = useState<{ scope: string; rank: Rank }>();
  const rank = cache?.scope === scope ? cache.rank : read();
  const [over, setOver] = useState<{ id: string; position: Position }>();
  const busy = useRef(false);
  const dragging = useRef<Room | undefined>(undefined);
  const focusAfterMove = useRef<string | undefined>(undefined);
  function read(): Rank {
    try { return JSON.parse(localStorage.getItem(scope) ?? "{}") ?? {}; }
    catch { return {}; }
  }
  function ordered(items: Room[], personal: boolean, parent?: string) {
    const sequence = rank[keyOf(personal, parent || null)];
    if (!Array.isArray(sequence)) return items;
    const positions = new Map(sequence.map((id, index) => [id, index]));
    return [...items].sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
  }
  function eligible(source: Room, destination: Room | undefined, personal: boolean, parent: string | null) {
    if (source.kind !== "page" || !!source.personal !== personal || source.id === destination?.id) return false;
    if ((source.parentId ?? null) === parent) return true;
    if (!canManageRoom(context, source) || source.locked || source.managedBy) return false;
    const visited = new Set([source.id]);
    for (let candidate = parent; candidate;) {
      if (visited.has(candidate)) return false;
      visited.add(candidate);
      candidate = rooms.find(room => room.id === candidate)?.parentId ?? null;
    }
    return true;
  }
  async function move(source: Room, destination: Room | undefined, position: Position, personal: boolean) {
    const parent = position === "inside" ? destination?.id ?? null : destination?.parentId ?? null;
    if (busy.current || !eligible(source, destination, personal, parent)) return;
    const app = service(context);
    busy.current = true;
    try {
      if ((source.parentId ?? null) !== parent) {
        const circle = parent ? rooms.find(room => room.id === parent)?.circleId : source.circleId;
        await app.post("/rooms/" + source.id + "/context", { parentId: parent, circleId: circle ?? null });
      }
      const peers = ordered(rooms.filter(room =>
        room.kind === "page" && !!room.personal === personal && (room.parentId ?? null) === parent && room.id !== source.id,
      ), personal, parent ?? undefined).map(room => room.id);
      const at = destination && position !== "inside" ? peers.indexOf(destination.id) : -1;
      peers.splice(at < 0 ? peers.length : at + Number(position === "after"), 0, source.id);
      const next = { ...read(), ...rank, [keyOf(personal, parent)]: peers };
      set({ scope, rank: next });
      try { localStorage.setItem(scope, JSON.stringify(next)); } catch {}
      if (parent) reveal(parent);
      focusAfterMove.current = source.id;
      refresh();
      context.notify(source.title + (position === "inside" && destination ? " movida para " + destination.title : " reposicionada") + ".");
    } catch {
      refresh();
      context.notify("Não foi possível mover esta página. Confira o destino e suas permissões.");
    } finally {
      busy.current = false;
    }
  }
  function row(destination: Room | undefined, personal: boolean) {
    const id = destination?.id ?? keyOf(personal);
    function position(event: DragEvent<HTMLElement>): Position {
      if (!destination) return "inside";
      const rect = event.currentTarget.getBoundingClientRect();
      const at = (event.clientY - rect.top) / rect.height;
      return at < .25 ? "before" : at > .75 ? "after" : "inside";
    }
    return {
      ref: (node: HTMLDivElement | null) => {
        const item = node?.querySelector<HTMLElement>("button.co-item");
        if (item && destination?.id === focusAfterMove.current) {
          item.ownerDocument.defaultView?.requestAnimationFrame(() => {
            if (!item.isConnected || destination?.id !== focusAfterMove.current) return;
            item.focus({ preventScroll: true });
            focusAfterMove.current = undefined;
          });
        }
      },
      "data-page-drop": over?.id === id ? over.position : undefined,
      onDragStart(event: DragEvent<HTMLDivElement>) {
        if (destination && event.dataTransfer.types.includes(pageOrderDrag)) dragging.current = destination;
      },
      onDragEnd() {
        dragging.current = undefined;
        setOver(undefined);
      },
      onDragOver(event: DragEvent<HTMLDivElement>) {
        if (!event.dataTransfer.types.includes(pageOrderDrag)) return;
        const where = position(event);
        const parent = where === "inside" ? destination?.id ?? null : destination?.parentId ?? null;
        event.preventDefault();
        if (!dragging.current || busy.current || !eligible(dragging.current, destination, personal, parent)) {
          event.dataTransfer.dropEffect = "none";
          setOver(undefined);
          return;
        }
        event.dataTransfer.dropEffect = "move";
        const scroll = event.currentTarget.closest(".co-list");
        const bounds = scroll?.getBoundingClientRect();
        if (scroll && bounds) {
          if (event.clientY - bounds.top < 34) scroll.scrollTop -= 12;
          if (bounds.bottom - event.clientY < 34) scroll.scrollTop += 12;
        }
        if (over?.id !== id || over.position !== where) setOver({ id, position: where });
      },
      onDragLeave(event: DragEvent<HTMLDivElement>) {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(undefined);
      },
      onDrop(event: DragEvent<HTMLDivElement>) {
        if (!event.dataTransfer.types.includes(pageOrderDrag)) return;
        event.preventDefault();
        event.stopPropagation();
        setOver(undefined);
        const source = rooms.find(room => room.id === event.dataTransfer.getData(pageOrderDrag));
        if (source) void move(source, destination, position(event), personal);
      },
      onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!destination || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key) ||
            !(event.target instanceof HTMLElement) || !event.target.matches("button.co-item")) return;
        event.preventDefault();
        const peers = ordered(rooms.filter(room => room.kind === "page" && !!room.personal === personal &&
          (room.parentId ?? null) === (destination.parentId ?? null)), personal, destination.parentId ?? undefined);
        const back = event.key === "ArrowUp";
        const neighbor = peers[peers.findIndex(room => room.id === destination.id) + (back ? -1 : 1)];
        if (neighbor) void move(destination, neighbor, back ? "before" : "after", personal);
      },
    };
  }
  return { ordered, row };
}
