import {
  CARD_WIDTH as W,
  CARD_HEIGHT as H,
} from "../../../../packages/contracts/board-bounds";
type Point = { x: number; y: number };
/** Clip both ends to the card outlines. A free endpoint is the pointer itself. */
export function connectorPath(
  a: Point,
  b: Point,
  reverse = false,
  free = false,
  obstacles: Point[] = [],
) {
  const x = a.x + W / 2,
    y = a.y + H / 2;
  const dx = b.x + (free ? 0 : W / 2) - x,
    dy = b.y + (free ? 0 : H / 2) - y;
  const fraction = Math.min(W / 2 / Math.abs(dx), H / 2 / Math.abs(dy));
  if (free && fraction >= 1) return "";
  // Keep the link selectable even when collaborators stack the two cards.
  if (!free && fraction >= 0.5) {
    const above = Math.min(a.y, b.y) >= 48;
    const sign = above ? -1 : 1;
    const start = above ? Math.min(a.y, b.y) - 4 : Math.max(a.y, b.y) + H + 4;
    const rail = start + sign * 42;
    const from = x - (dx < 0 ? -36 : 36);
    const to = x + dx + (dx < 0 ? -36 : 36);
    return `M ${from} ${start} C ${from} ${rail} ${to} ${rail} ${to} ${start}`;
  }
  // Route long links around intervening cards in the same row or column.
  if (!free && obstacles.length) {
    const vertical = Math.abs(dy) > Math.abs(dx);
    const along = (p: Point) => (vertical ? p.y : p.x);
    const across = (p: Point) => (vertical ? p.x : p.y);
    const w = vertical ? H : W,
      h = vertical ? W : H;
    const u = along(a) + w / 2,
      v = along(b) + w / 2;
    const first = across(a),
      last = across(b);
    const between = obstacles.filter((p) => {
      const t = (along(p) + w / 2 - u) / (v - u);
      const center = first + (last - first) * t + h / 2;
      return (
        t > 0 &&
        t < 1 &&
        along(p) > Math.min(u, v) &&
        along(p) + w < Math.max(u, v) &&
        across(p) <= center &&
        across(p) + h >= center
      );
    });
    if (between.length) {
      const lo = Math.min(first, last, ...between.map(across));
      const hi = Math.max(first, last, ...between.map(across)) + h;
      const side = lo < 25 || (reverse && v < u) ? 1 : -1;
      const rail = side === 1 ? hi + 22 : lo - 22;
      const offset = side === 1 ? h + 4 : -4;
      const sign = Math.sign(v - u);
      const point = (x: number, y: number) =>
        vertical ? `${y} ${x}` : `${x} ${y}`;
      return `M ${point(u, first + offset)} L ${point(u, rail - side * 12)} Q ${point(u, rail)} ${point(u + sign * 12, rail)} L ${point(v - sign * 12, rail)} Q ${point(v, rail)} ${point(v, rail - side * 12)} L ${point(v, last + offset)}`;
    }
  }
  const inset = Math.min(
    4 / Math.hypot(dx, dy),
    (1 - fraction * (free ? 1 : 2)) / 3,
  );
  const start = fraction + inset,
    end = free ? 1 : 1 - start;
  const x1 = x + dx * start,
    y1 = y + dy * start,
    x2 = x + dx * end,
    y2 = y + dy * end;
  const bend = reverse
    ? Math.min(24 / Math.hypot(dx, dy), (end - start) / 2)
    : 0;
  return `M ${x1} ${y1} Q ${(x1 + x2) / 2 - dy * bend} ${(y1 + y2) / 2 + dx * bend} ${x2} ${y2}`;
}
