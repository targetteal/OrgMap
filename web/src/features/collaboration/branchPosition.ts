import {
  CARD_WIDTH as W,
  CARD_HEIGHT as H,
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import type { Point } from "./boardModel";
export function availablePosition(cards: Point[], p: Point) {
  return cards.every(
    (c) => Math.abs(c.x - p.x) >= W + 12 || Math.abs(c.y - p.y) >= H + 12,
  );
}
// Prefer a position centered on the pointer. Move only as far as the nearest
// free edge so releasing beside a card never jumps to a distant empty region.
export function branchPosition(cards: Point[], point: Point) {
  const x = Math.round(Math.min(MAX_BOARD_X, Math.max(0, point.x - W / 2)));
  const y = Math.round(Math.min(MAX_BOARD_Y, Math.max(0, point.y - H / 2)));
  if (availablePosition(cards, { x, y })) return { x, y };
  const xs = new Set([x]),
    ys = new Set([y]);
  for (const c of cards) {
    for (const dx of [c.x - W - 12, c.x + W + 12])
      if (dx >= 0 && dx <= MAX_BOARD_X && Math.abs(dx - x) <= W / 2 + 16)
        xs.add(dx);
    for (const dy of [c.y - H - 12, c.y + H + 12])
      if (dy >= 0 && dy <= MAX_BOARD_Y && Math.abs(dy - y) <= H / 2 + 16)
        ys.add(dy);
  }
  const closest = (n: number, values: Set<number>) =>
    [...values].sort((a, b) => Math.abs(a - n) - Math.abs(b - n)).slice(0, 8);
  return closest(x, xs)
    .flatMap((left) => closest(y, ys).map((top) => ({ x: left, y: top })))
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
    .find((p) => availablePosition(cards, p));
}
