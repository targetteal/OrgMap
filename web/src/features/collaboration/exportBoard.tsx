import { anchors, shapePath } from "./BoardAnchors";
import * as Y from "yjs";
import { H, palette, W, type Card, type Line, type Shape } from "./boardModel";
import type { Room } from "./model";
export function exportSvg(
  list: Card[],
  shapes: Y.Map<Shape>,
  rooms: Room[],
  lines: Line[],
) {
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg");
  const make = (
    tag: string,
    attrs: Record<string, string | number>,
    parent: Element = svg,
  ) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    parent.appendChild(el);
    return el;
  };
  const bounds = [
    ...list.map((c) => ({ x: c.x, y: c.y, width: W, height: H })),
    ...Array.from(shapes.values()),
  ];
  const x = Math.max(
      0,
      (bounds.length ? Math.min(...bounds.map((b) => b.x)) : 0) - 24,
    ),
    y = Math.max(
      0,
      (bounds.length ? Math.min(...bounds.map((b) => b.y)) : 0) - 24,
    );
  const w = Math.max(300, ...bounds.map((b) => b.x + b.width - x + 24)),
    h = Math.max(200, ...bounds.map((b) => b.y + b.height - y + 24));
  svg.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  for (const c of list) {
    make("rect", {
      x: c.x,
      y: c.y,
      width: W,
      height: H,
      rx: 10,
      fill: palette[c.color],
    });
    const label = c.pageId
      ? (rooms.find((r) => r.id === c.pageId && r.kind === "page")?.title ??
        "Página")
      : c.body;
    const words = label.split(/\s+/),
      lines: string[] = [];
    let line = "";
    for (const word of words) {
      if ((line + " " + word).length > 28 && line) {
        lines.push(line);
        line = "";
      }
      line += (line ? " " : "") + word;
    }
    if (line) lines.push(line);
    lines.slice(0, 6).forEach((l, i) => {
      make("text", {
        x: c.x + 12,
        y: c.y + 23 + i * 19,
        "font-size": 14,
        fill: "#183237",
      }).textContent = l;
    });
  }
  for (const s of shapes.values()) {
    const g = make("g", { transform: `translate(${s.x} ${s.y})` });
    if (s.kind === "rect")
      make(
        "rect",
        {
          width: s.width,
          height: s.height,
          fill: palette[s.color],
          stroke: "#50666a",
        },
        g,
      );
    if (s.kind === "ellipse")
      make(
        "ellipse",
        {
          cx: s.width / 2,
          cy: s.height / 2,
          rx: s.width / 2,
          ry: s.height / 2,
          fill: palette[s.color],
          stroke: "#50666a",
        },
        g,
      );
    if (s.kind === "stroke")
      make(
        "polyline",
        {
          points: (s.points ?? []).map((p) => p.join(",")).join(" "),
          fill: "none",
          stroke: palette[s.color],
          "stroke-width": 4,
        },
        g,
      );
    if (s.kind === "text")
      make(
        "text",
        { x: 0, y: 28, "font-size": 24, fill: "#183237" },
        g,
      ).textContent = s.text ?? "";
  }
  const objects = anchors(list, shapes);
  const marker = make(
    "marker",
    {
      id: "arrow",
      markerWidth: 8,
      markerHeight: 8,
      refX: 7,
      refY: 4,
      orient: "auto",
    },
    make("defs", {}),
  );
  make("path", { d: "M0 0 L8 4 L0 8Z", fill: "#50666a" }, marker);
  const pairs = new Set(lines.map((l) => l.from + ":" + l.to));
  for (const l of lines) {
    const a = objects.get(l.from),
      b = objects.get(l.to);
    if (!a || !b || l.from === l.to) continue;
    const el = make("path", {
      d: shapePath(a, b, pairs.has(l.to + ":" + l.from)),
      fill: "none",
      stroke: "#50666a",
      "stroke-width": 2,
      "marker-end": "url(#arrow)",
    });
    svg.insertBefore(el, svg.firstChild);
  }
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], {
    type: "image/svg+xml",
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "quadro.svg";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
