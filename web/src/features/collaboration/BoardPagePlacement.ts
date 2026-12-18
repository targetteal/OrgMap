import { digest } from "lib0/hash/sha256";
import type * as Y from "yjs";

type Cards = Y.Map<Y.Map<unknown>>;

// UUIDv8, deterministic only for the automatic "add or locate" action.
// Explicit copies use independent random IDs. Never recycle a retired ID:
// existing links, votes and undo records refer to that particular card.
export function placementId(cards: Cards, board: string, page: string) {
  const encoder = new TextEncoder();
  const scope =
    "orgmap/board-page/v1/" +
    board.toLowerCase() +
    "/" +
    page.toLowerCase() +
    "/";
  for (let generation = 0; ; generation++) {
    const bytes = digest(encoder.encode(scope + generation)).slice(0, 16);
    bytes[6] = (bytes[6] & 15) | 128;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
      "",
    );
    const id = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");
    // Y.Map.has hides deleted items. The key index retains tombstones even
    // after encoding and loading the snapshot in a fresh session.
    if (!cards._map.has(id)) return id;
  }
}

const placement = Symbol("board-page-placement");

// Isolate one insertion from adjacent edits so a losing concurrent write
// can be dropped from the local history without touching any other action.
export function insertPageCard(
  cards: Cards,
  id: string,
  card: Y.Map<unknown>,
  manager: Y.UndoManager | null,
  origin: object,
) {
  manager?.stopCapturing();
  const previous = manager?.undoStack.at(-1);
  cards.doc!.transact(() => cards.set(id, card), origin);
  manager?.stopCapturing();
  const entry = manager?.undoStack.at(-1);
  if (entry && entry !== previous) entry.meta.set(placement, card);
}

export function observeReplacements(
  cards: Cards,
  manager: Y.UndoManager,
  refresh: () => void,
) {
  function reconcile(event: Y.YMapEvent<Y.Map<unknown>>) {
    if (event.transaction.local) return;
    for (const { action, oldValue } of event.changes.keys.values()) {
      if (action !== "update" || !oldValue) continue;
      const index = manager.undoStack.findIndex(
        (item) => item.meta.get(placement) === oldValue,
      );
      if (index !== -1) {
        manager.undoStack.splice(index, 1);
        refresh();
      }
    }
  }
  cards.observe(reconcile);
  return () => cards.unobserve(reconcile);
}
