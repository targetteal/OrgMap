import { MAX_BOARD_X, MAX_BOARD_Y } from "../../../../packages/contracts/board-bounds";
import * as Y from "yjs";

type Entry = { key: string; label: string; cluster: boolean };
type Projection = {
  source: "HexaMap" | "Trama";
  entries: Entry[];
  links: { from: string; to: string }[];
};
const invalid = () => {
  throw new Error(
    "Confira o formato, os identificadores e os vínculos do mapa.",
  );
};
function obj(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v))
    return v as Record<string, unknown>;
  return invalid();
}
function label(v: unknown) {
  return typeof v === "string" && v.trim() && v.length <= 300
    ? v.trim()
    : invalid();
}
function list(v: unknown) {
  return Array.isArray(v) ? v.map(obj) : invalid();
}
export function project(input: unknown): Projection {
  const v = obj(input);
  label(v.id);
  const hex = v.schemaVersion === "1.0.0" && Array.isArray(v.hexagons);
  if (hex && v.nodes !== undefined) invalid();
  const entries = hex
    ? [
        ...list(v.hexagons).map((h) => ({
          key: "hexagon/" + label(h.id),
          label: label(h.title),
          cluster: false,
        })),
        ...list(v.clusters).map((h) => ({
          key: "cluster/" + label(h.id),
          label: label(h.title),
          cluster: true,
        })),
      ]
    : list(v.nodes).map((n) => ({
        key: label(n.id),
        label: label(n.label),
        cluster: false,
      }));
  const keys = new Set(entries.map((e) => e.key));
  if (keys.size !== entries.length || !entries.length) invalid();
  const links = list(hex ? v.relations : v.edges).map((r) => {
    if (
      !hex &&
      ![r.sourceSign, r.targetSign].every(
        (s) => s === "+" || s === "-" || s === "−",
      )
    )
      invalid();
    const from = (hex ? label(r.sourceType) + "/" : "") + label(r.source);
    const to = (hex ? label(r.targetType) + "/" : "") + label(r.target);
    if (!keys.has(from) || !keys.has(to) || from === to) invalid();
    return { from, to };
  });
  if (entries.length > 48 || links.length > 150)
    throw Error("A projeção admite até 48 elementos e 150 conexões.");
  return { source: hex ? "HexaMap" : "Trama", entries, links };
}

export function place(
  doc: Y.Doc,
  p: Projection,
  commit: (f: () => void) => void,
) {
  const cards = doc.getMap<Y.Map<unknown>>("cards"),
    edges = doc.getMap("edges");
  const occupied = [...cards.values()]
    .map((v) => ({
      x: Number(v.get("x")),
      y: Number(v.get("y")),
      width: 240,
      height: 150,
    }))
    .concat([
      ...doc
        .getMap<{ x: number; y: number; width: number; height: number }>(
          "shapes",
        )
        .values(),
    ]);
  const slots: { x: number; y: number }[] = [];
  for (let y = 32; y <= MAX_BOARD_Y; y += 190)
    for (let x = 32; x <= MAX_BOARD_X; x += 280) {
      if (
        !occupied.some(
          (a) =>
            x + 250 > a.x &&
            a.x + a.width + 10 > x &&
            y + 160 > a.y &&
            a.y + a.height + 10 > y,
        )
      )
        slots.push({ x, y });
    }
  if (
    slots.length < p.entries.length ||
    edges.size + p.links.length > 2000 ||
    cards.size + p.entries.length > 1000
  )
    throw Error(
      "Falta espaço neste quadro. Experimente importar em um quadro vazio.",
    );
  const ids = new Map(p.entries.map((e) => [e.key, crypto.randomUUID()]));
  commit(() => {
    p.entries.forEach((item, i) => {
      const card = new Y.Map<unknown>();
      card.set("x", slots[i].x);
      card.set("y", slots[i].y);
      card.set("body", new Y.Text(item.label));
      card.set(
        "color",
        item.cluster ? "rose" : p.source === "Trama" ? "sky" : "mint",
      );
      cards.set(ids.get(item.key)!, card);
    });
    p.links.forEach((link) =>
      edges.set(crypto.randomUUID(), {
        from: ids.get(link.from),
        to: ids.get(link.to),
      }),
    );
  });
}
