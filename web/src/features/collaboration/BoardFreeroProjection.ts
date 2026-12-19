import { palette, W, H, type Card, type Shape } from "./boardModel";

// Read-only projection. Never write Freero's elements map into the OrgMap document.
// Page previews, votes and private workshop state must not enter this geometry layer.
import type { BoardFrame } from "./BoardFramesData";
type Item = Omit<Card, "map">;
const papers = {
  mint: "green",
  lemon: "yellow",
  sky: "blue",
  rose: "pink",
} as const;
function sticky(card: Item, z: number) {
  return {
    id: card.id,
    type: "sticky",
    x: card.x,
    y: card.y,
    w: W,
    h: H,
    z,
    rotation: 0,
    color: papers[card.color],
    text: card.body,
    fontFamily: "sans",
    fontSize: "auto",
    textColor: "#183237",
    align: "center",
    vAlign: "middle",
  } as const;
}
export function projectFreeroGeometry(
  shapes: ReadonlyMap<string, Shape>,
  edges: ReadonlyMap<string, { from: string; to: string }>,
  cards: readonly Item[] = [],
  frames: readonly BoardFrame[] = [],
  includePageSlots = false,
) {
  const skipped: string[] = [];
  const nodes = new Map<string, ReturnType<typeof node | typeof sticky>>();
  function node(id: string, s: Shape, z: number) {
    return {
      id,
      type: "shape",
      shape: s.kind,
      x: s.x,
      y: s.y,
      w: s.width,
      h: s.height,
      rotation: 0,
      z,
      fill: palette[s.color],
      fillOpacity: 0.62 as number,
      stroke: "#50666a" as string,
      strokeWidth: 1.6,
      strokeStyle: "solid",
      text: "",
      fontFamily: "sans",
      fontSize: "auto",
      textColor: "#17162B",
      align: "center",
      vAlign: "middle",
    } as const;
  }
  const connections = new Map(edges);
  const cardIds = new Set(cards.map((c) => c.id));
  for (const card of cards) {
    // Never substitute the note body of a page placement for its authorized preview.
    if (card.pageId !== undefined) {
      if (!includePageSlots) skipped.push(card.id);
      else {
        const slot = node(
          card.id,
          {
            x: card.x,
            y: card.y,
            width: W,
            height: H,
            kind: "rect",
            color: "sky",
          },
          shapes.size + nodes.size + 1,
        );
        nodes.set(card.id, {
          ...slot,
          fill: "#ffffff",
          stroke: "#c4d9d7",
          fillOpacity: 1,
        });
      }
    } else nodes.set(card.id, sticky(card, shapes.size + nodes.size + 1));
    if (card.to) {
      const id = "legacy:" + card.id;
      if (connections.has(id)) skipped.push(id);
      else connections.set(id, { from: card.id, to: card.to });
    }
  }
  const extras = [];
  let z = 0;
  for (const [id, s] of shapes) {
    if (cardIds.has(id)) {
      skipped.push(id);
      continue;
    }
    if (s.kind === "rect" || s.kind === "ellipse")
      nodes.set(id, node(id, s, ++z));
    else {
      const box = {
        id,
        x: s.x,
        y: s.y,
        w: s.width,
        h: s.height,
        z: ++z,
        rotation: 0,
      };
      if (s.kind === "text")
        extras.push({
          ...box,
          type: "text",
          text: s.text ?? "",
          fontFamily: "sans",
          fontSize: 24,
          textColor: "#183237",
          align: "left",
          background: "transparent",
          autoWidth: false,
        } as const);
      else if (s.kind === "stroke" && s.points?.length)
        extras.push({
          ...box,
          type: "pen",
          points: s.points.flatMap(([x, y]) => [x, y, 0.5]),
          stroke: palette[s.color],
          strokeWidth: 4,
          highlighter: false,
          baseW: s.width,
          baseH: s.height,
        } as const);
      else skipped.push(id);
    }
  }
  const links = [];
  for (const [id, { from, to }] of connections) {
    const a = nodes.get(from),
      b = nodes.get(to);
    if (!a || !b || cardIds.has(id) || shapes.has(id) || from === to) {
      skipped.push(id);
      continue;
    }
    const start = {
      elementId: from,
      anchor: "auto",
      x: a.x + a.w / 2,
      y: a.y + a.h / 2,
    };
    const end = {
      elementId: to,
      anchor: "auto",
      x: b.x + b.w / 2,
      y: b.y + b.h / 2,
    };
    links.push({
      id,
      type: "connector",
      start,
      end,
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      w: Math.max(1, Math.abs(start.x - end.x)),
      h: Math.max(1, Math.abs(start.y - end.y)),
      rotation: 0,
      z: 0,
      routing: "straight",
      stroke: "#50666a",
      strokeWidth: 2,
      strokeStyle: "solid",
      startCap: "none",
      endCap: "arrow",
      label: "",
    } as const);
  }
  for (const [index, f] of frames.entries()) {
    if (
      cardIds.has(f.id) ||
      shapes.has(f.id) ||
      connections.has(f.id) ||
      !f.members.some((m) => nodes.has(m.id))
    ) {
      skipped.push(f.id);
      continue;
    }
    extras.push({
      type: "frame",
      id: f.id,
      title: f.name,
      fill: "transparent",
      index,
      x: f.x,
      y: f.y,
      w: f.width,
      h: f.height,
      z: -index - 1,
      rotation: 0,
    } as const);
  }
  return { elements: [...nodes.values(), ...links, ...extras], skipped };
}

// Check the actual projected content, not document clocks. Workshop activity
// that leaves the drawing intact should not interrupt the first publication.
export function sameDrawingSource(snapshot: unknown[], current: unknown[]) {
  return JSON.stringify(snapshot) === JSON.stringify(current);
}
