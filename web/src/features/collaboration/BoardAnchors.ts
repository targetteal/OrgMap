import { H, W, type Card, type Point, type Shape } from "./boardModel";

export type Anchor = Point & {
  id: string;
  width: number;
  height: number;
  kind: "card" | "rect" | "ellipse";
};
export function anchors(
  cards: Card[],
  shapes: Iterable<[string, Shape]>,
  position: (card: Card) => Point = (c) => c,
  preview?: { id: string; shape: Shape },
) {
  const map = new Map<string, Anchor>();
  for (const c of cards) {
    const { x, y } = position(c);
    map.set(c.id, { id: c.id, x, y, width: W, height: H, kind: "card" });
  }
  for (const [id, s] of shapes) {
    const v = preview?.id === id ? preview.shape : s;
    // Card IDs take precedence for old documents with ambiguous identifiers.
    if (!map.has(id) && (v.kind === "rect" || v.kind === "ellipse"))
      map.set(id, {
        id,
        x: v.x,
        y: v.y,
        width: v.width,
        height: v.height,
        kind: v.kind,
      });
  }
  return map;
}
function center(a: Anchor) {
  return { x: a.x + a.width / 2, y: a.y + a.height / 2 };
}
function boundary(a: Anchor, dx: number, dy: number) {
  const u = (dx * 2) / a.width,
    v = (dy * 2) / a.height;
  return (
    1 /
    (a.kind === "ellipse"
      ? Math.hypot(u, v)
      : Math.max(Math.abs(u), Math.abs(v)))
  );
}
// Clip to each outline independently. Opposite arrows bend to opposite sides.
export function shapePath(a: Anchor, b: Anchor | Point, reverse = false) {
  const p = center(a),
    q = "kind" in b ? center(b) : b,
    dx = q.x - p.x,
    dy = q.y - p.y;
  const len = Math.hypot(dx, dy);
  const start = boundary(a, dx, dy),
    end = "kind" in b ? boundary(b, dx, dy) : 0;
  if (start + end >= 1) {
    if (!("kind" in b)) return "";
    const above = Math.min(a.y, b.y) > 50;
    const sy = above ? a.y : a.y + a.height,
      ey = above ? b.y : b.y + b.height;
    const rail = above ? Math.min(sy, ey) - 48 : Math.max(sy, ey) + 48;
    return `M ${p.x} ${sy} C ${p.x - 46} ${rail} ${q.x + 46} ${rail} ${q.x} ${ey}`;
  }
  const bend = reverse ? Math.min(46, len * 0.3) : 0;
  const mx = (p.x + q.x) / 2 - (dy / len) * bend,
    my = (p.y + q.y) / 2 + (dx / len) * bend;
  function at(node: Anchor, c: Point) {
    const x = mx - c.x,
      y = my - c.y,
      k = boundary(node, x, y);
    return `${c.x + x * k} ${c.y + y * k}`;
  }
  const target = "kind" in b ? at(b, q) : `${q.x} ${q.y}`;
  return `M ${at(a, p)} ${reverse ? "Q " + mx + " " + my : "L"} ${target}`;
}
