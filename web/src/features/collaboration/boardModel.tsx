import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
  CARD_WIDTH,
  CARD_HEIGHT,
} from "../../../../packages/contracts/board-bounds";
import * as Y from "yjs";
const W = CARD_WIDTH,
  H = CARD_HEIGHT,
  WIDTH = 2410,
  HEIGHT = 1800;
const colors = ["lemon", "rose", "mint", "sky"] as const;
type Color = (typeof colors)[number];
type Point = { x: number; y: number };
type ShapeKind = "rect" | "ellipse" | "text" | "stroke";
type Tool = "select" | "hand" | ShapeKind;
type Shape = Point & {
  kind: ShapeKind;
  width: number;
  height: number;
  color: Color;
  text?: string;
  points?: [number, number][];
};
const palette: Record<Color, string> = {
  lemon: "#f0cb62",
  rose: "#e6a7b5",
  mint: "#8dc5a5",
  sky: "#92bddf",
};
export function shapeFromGesture(kind: ShapeKind, points: Point[]): Shape {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = clamp(Math.min(...xs), 0, MAX_BOARD_X),
    y = clamp(Math.min(...ys), 0, MAX_BOARD_Y);
  const width = Math.max(1, Math.min(WIDTH - x, Math.max(...xs) - x)),
    height = Math.max(1, Math.min(HEIGHT - y, Math.max(...ys) - y));
  return {
    kind,
    x,
    y,
    width,
    height,
    color: "sky",
    ...(kind === "stroke"
      ? {
          points: points.map(
            (p) =>
              [clamp(p.x - x, 0, WIDTH - x), clamp(p.y - y, 0, HEIGHT - y)] as [
                number,
                number,
              ],
          ),
        }
      : {}),
    ...(kind === "text" ? { text: "Texto", width: 180, height: 40 } : {}),
  };
}
// A tap has no drag extent. Keep the object reachable on touch screens.
export function placedShape(shape: Shape): Shape {
  if (
    (shape.kind !== "rect" && shape.kind !== "ellipse") ||
    shape.width > 4 ||
    shape.height > 4
  )
    return shape;
  return {
    ...shape,
    width: 160,
    height: 96,
    x: Math.max(0, shape.x - 80),
    y: Math.max(0, shape.y - 48),
  };
}
function ShapeVisual({
  shape,
  active = false,
}: {
  shape: Shape;
  active?: boolean;
}) {
  const { kind, width: w, height: h, color, points, text } = shape,
    fill = palette[color] ?? palette.sky;
  return (
    <g
      stroke={active ? "var(--board-accent)" : "#50666a"}
      strokeWidth={active ? 2 : 1.6}
      fill={fill}
      fillOpacity={0.62}
    >
      {kind === "rect" ? (
        <rect width={w} height={h} rx={9} />
      ) : kind === "ellipse" ? (
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} />
      ) : kind === "stroke" ? (
        <polyline
          points={(points ?? []).map((p) => p.join(",")).join(" ")}
          fill="none"
          stroke={fill}
          strokeWidth={4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <text
          x={0}
          y={Math.min(28, h)}
          fontSize={24}
          fill="currentColor"
          fillOpacity={1}
          stroke="none"
        >
          {text}
        </text>
      )}
      {active && (
        <rect
          x={-5}
          y={-5}
          width={w + 10}
          height={h + 10}
          fill="none"
          strokeDasharray="4 4"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}
    </g>
  );
}
type Connection = { from: string; to: string };
type Line = { id: string; from: string; to: string; legacy?: boolean };
export function readConnections(
  edges: Y.Map<Connection>,
  cards: Card[],
): Line[] {
  return [
    ...Array.from(edges).flatMap(([id, e]) =>
      e && typeof e.from === "string" && typeof e.to === "string"
        ? [{ id, from: e.from, to: e.to }]
        : [],
    ),
    ...cards.flatMap((c) =>
      c.to ? [{ id: c.id, from: c.id, to: c.to, legacy: true }] : [],
    ),
  ];
}
type Card = Point & {
  id: string;
  body: string;
  pageId?: string;
  color: Color;
  to?: string;
  map: Y.Map<unknown>;
};
const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
const coord = (v: unknown, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, 0, max) : 0;
function readCards(map: Y.Map<Y.Map<unknown>>): Card[] {
  return Array.from(map).flatMap(([id, m]) => {
    if (!(m instanceof Y.Map)) return [];
    const body = m.get("body"),
      color = m.get("color") as Color;
    return [
      {
        id,
        map: m,
        x: coord(m.get("x"), MAX_BOARD_X),
        y: coord(m.get("y"), MAX_BOARD_Y),
        body:
          body instanceof Y.Text
            ? body.toString()
            : typeof body === "string"
              ? body
              : "",
        pageId:
          typeof m.get("pageId") === "string"
            ? (m.get("pageId") as string)
            : undefined,
        to:
          typeof m.get("to") === "string" ? (m.get("to") as string) : undefined,
        color: colors.includes(color) ? color : "lemon",
      },
    ];
  });
}
export function freePosition(cards: Point[], origin: Point): Point {
  const start = {
    x: clamp(origin.x, 0, MAX_BOARD_X),
    y: clamp(origin.y, 0, MAX_BOARD_Y),
  };
  const free = (p: Point) =>
    cards.every(
      (c) =>
        p.x + W + 12 <= c.x ||
        c.x + W + 12 <= p.x ||
        p.y + H + 12 <= c.y ||
        c.y + H + 12 <= p.y,
    );
  if (free(start)) return start;
  for (let y = 32; y <= MAX_BOARD_Y; y += 190)
    for (let x = 32; x <= MAX_BOARD_X; x += 280)
      if (free({ x, y })) return { x, y };
  return start;
}
// Apply the smallest contiguous edit, retaining Y.Text identities for concurrent typing.
export function editText(text: Y.Text, next: string) {
  const old = text.toString();
  let a = 0,
    b = 0;
  while (a < old.length && a < next.length && old[a] === next[a]) a++;
  while (
    b < old.length - a &&
    b < next.length - a &&
    old[old.length - 1 - b] === next[next.length - 1 - b]
  )
    b++;
  if (old.length - a - b) text.delete(a, old.length - a - b);
  if (next.length - a - b) text.insert(a, next.slice(a, next.length - b));
}
export {
  clamp,
  colors,
  H,
  HEIGHT,
  palette,
  readCards,
  ShapeVisual,
  W,
  WIDTH,
  type Card,
  type Color,
  type Connection,
  type Line,
  type Point,
  type Shape,
  type ShapeKind,
  type Tool,
};
