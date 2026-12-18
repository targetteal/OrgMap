import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import * as Y from "yjs";
import {
  readCards,
  type Connection,
  clamp,
  W,
  H,
  WIDTH,
  HEIGHT,
  type Point,
} from "./boardModel";
export type SelectionItem = Point & { id: string };
export type Arrangement =
  | "left"
  | "centerX"
  | "right"
  | "top"
  | "centerY"
  | "bottom"
  | "horizontal"
  | "vertical";
// Clamp the shared delta, preserving spacing even when one member reaches an edge.
export function translateSelection(
  items: SelectionItem[],
  dx: number,
  dy: number,
): Record<string, Point> {
  if (!items.length) return {};
  dx = clamp(
    Math.round(dx),
    -Math.min(...items.map((c) => c.x)),
    Math.min(MAX_BOARD_X, WIDTH - W) - Math.max(...items.map((c) => c.x)),
  );
  dy = clamp(
    Math.round(dy),
    -Math.min(...items.map((c) => c.y)),
    Math.min(MAX_BOARD_Y, HEIGHT - H) - Math.max(...items.map((c) => c.y)),
  );
  return Object.fromEntries(
    items.map((c) => [c.id, { x: c.x + dx, y: c.y + dy }]),
  );
}
export function arrangeSelection(
  items: SelectionItem[],
  mode: Arrangement,
): Record<string, Point> {
  if (items.length < (mode === "horizontal" || mode === "vertical" ? 3 : 2))
    return {};
  const horizontal = ["left", "centerX", "right", "horizontal"].includes(mode);
  const axis = horizontal ? "x" : "y";
  const sorted = [...items].sort(
    (a, b) => a[axis] - b[axis] || a.id.localeCompare(b.id),
  );
  const min = sorted[0][axis],
    max = sorted[sorted.length - 1][axis];
  return Object.fromEntries(
    sorted.map((c, i) => {
      const value =
        mode === "horizontal" || mode === "vertical"
          ? min + ((max - min) * i) / (sorted.length - 1)
          : mode === "left" || mode === "top"
            ? min
            : mode === "right" || mode === "bottom"
              ? max
              : (min + max) / 2;
      return [c.id, { x: c.x, y: c.y, [axis]: Math.round(value) }];
    }),
  );
}

export type SelectionRect = Point & { width: number; height: number };
export function selectionRect(a: Point, b: Point): SelectionRect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}
// A note must fit entirely within the rectangle, independent of drag direction.
export function enclosedSelection(
  items: SelectionItem[],
  rect: SelectionRect,
): string[] {
  return items
    .filter(
      (c) =>
        c.x >= rect.x &&
        c.y >= rect.y &&
        c.x + W <= rect.x + rect.width &&
        c.y + H <= rect.y + rect.height,
    )
    .map((c) => c.id);
}
export function duplicateSelection(
  doc: Y.Doc,
  ids: string[],
  origin: unknown,
): { ids: string[]; error?: string } {
  const cards = doc.getMap<Y.Map<unknown>>("cards"),
    edges = doc.getMap<Connection>("edges");
  const items = readCards(cards).filter((c) => ids.includes(c.id));
  if (!items.length) return { ids: [] };
  const idMap = new Map(items.map((c) => [c.id, crypto.randomUUID()]));
  const internal = Array.from(edges.values()).filter(
    (e) => idMap.has(e.from) && idMap.has(e.to),
  );
  if (cards.size + items.length > 1000 || edges.size + internal.length > 2000)
    return { ids: [], error: "O limite do quadro impede duplicar este grupo." };
  const offset = (axis: "x" | "y", max: number) => {
    const min = Math.min(...items.map((c) => c[axis])),
      end = Math.max(...items.map((c) => c[axis]));
    return max - end >= 32
      ? 32
      : min >= 32
        ? -32
        : max - end > 0
          ? max - end
          : -min;
  };
  const dx = offset("x", MAX_BOARD_X),
    dy = offset("y", MAX_BOARD_Y);
  if (!dx && !dy)
    return {
      ids: [],
      error: "Mova o grupo para abrir espaço antes de duplicar.",
    };
  const positions = translateSelection(items, dx, dy);
  doc.transact(() => {
    for (const card of items) {
      const copy = new Y.Map<unknown>(),
        pos = positions[card.id];
      copy.set("x", pos.x);
      copy.set("y", pos.y);
      copy.set("color", card.color);
      if (card.pageId) copy.set("pageId", card.pageId);
      else {
        const body = card.map.get("body");
        copy.set(
          "body",
          body instanceof Y.Text ? body.clone() : new Y.Text(card.body),
        );
      }
      if (card.to && idMap.has(card.to)) copy.set("to", idMap.get(card.to)!);
      cards.set(idMap.get(card.id)!, copy);
    }
    for (const edge of internal)
      edges.set(crypto.randomUUID(), {
        from: idMap.get(edge.from)!,
        to: idMap.get(edge.to)!,
      });
  }, origin);
  return { ids: [...idMap.values()] };
}

// The board and frame labels zoom. The controls are measured in screen pixels.
export function selectionToolbarTop({
  minY,
  maxY,
  zoom,
  framed,
  height,
  menuHeight,
  ceiling,
  compact,
}: {
  minY: number;
  maxY: number;
  zoom: number;
  framed: boolean;
  height: number;
  menuHeight: number;
  ceiling: number;
  compact: boolean;
}) {
  const above =
    minY - menuHeight - (framed ? 52 * zoom + 10 : Math.max(22, 34 * zoom + 4));
  const below = maxY + (framed ? 16 * zoom + 10 : 22);
  const floor = Math.max(ceiling, height - menuHeight - (compact ? 100 : 70));
  if (compact) {
    if (below <= floor) return floor;
    if (above >= ceiling) return ceiling;
    return minY - ceiling > floor + menuHeight - maxY ? ceiling : floor;
  }
  return clamp(above >= ceiling ? above : below, ceiling, floor);
}
