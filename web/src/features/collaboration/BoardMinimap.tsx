import { anchors } from "./BoardAnchors";
import type { Doc } from "yjs";
import { boardFrames } from "./BoardFramesData";
import { Map as MapIcon } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  W,
  H,
  WIDTH,
  HEIGHT,
  palette,
  clamp,
  type Card,
  type Shape,
  type Line,
  type Point,
} from "./boardModel";
import "./BoardMinimap.css";

type Props = {
  viewport: RefObject<HTMLDivElement | null>;
  zoom: number;
  insets: () => Point;
  cards: Card[];
  lines: Line[];
  doc: Doc;
  pause: () => void;
  beginMove: () => () => void;
};

export function BoardMinimap(props: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  return (
    <span
      className="mare-overview"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        title="Minimapa"
        aria-label="Minimapa"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <MapIcon size={15} />
        <output>{Math.round(props.zoom * 100)}%</output>
      </button>
      {open && <Overview {...props} id={id} />}
    </span>
  );
}

function Overview({
  viewport,
  zoom,
  insets,
  cards,
  lines,
  doc,
  pause,
  beginMove,
  id,
}: Props & { id: string }) {
  const navigation = useRef<HTMLButtonElement>(null);
  const announcement = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    navigation.current?.focus({ preventScroll: true });
  }, []);
  const lens = useRef<SVGRectElement>(null);
  const drag = useRef<(Point & { pointer: number; moved: () => void }) | null>(
    null,
  );
  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view) return;
    function repaint() {
      const rect = lens.current;
      if (!rect || !view) return;
      const safe = insets();
      const x = (view.scrollLeft - safe.x) / zoom,
        y = (view.scrollTop - safe.y) / zoom;
      const left = clamp(x, 0, WIDTH),
        top = clamp(y, 0, HEIGHT);
      if (announcement.current) {
        const horizontal = view.scrollWidth - view.clientWidth,
          vertical = view.scrollHeight - view.clientHeight;
        const label =
          "Posição horizontal " +
          Math.round((100 * view.scrollLeft) / Math.max(1, horizontal)) +
          "%, vertical " +
          Math.round((100 * view.scrollTop) / Math.max(1, vertical)) +
          "%";
        if (announcement.current.textContent !== label)
          announcement.current.textContent = label;
      }
      rect.setAttribute("x", String(left));
      rect.setAttribute("y", String(top));
      rect.setAttribute(
        "width",
        String(clamp(x + view.clientWidth / zoom, left, WIDTH) - left),
      );
      rect.setAttribute(
        "height",
        String(clamp(y + view.clientHeight / zoom, top, HEIGHT) - top),
      );
    }
    repaint();
    const observer = new ResizeObserver(repaint);
    observer.observe(view);
    view.addEventListener("scroll", repaint);
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", repaint);
    };
  }, [viewport, zoom, insets]);
  const byId = anchors(cards, doc.getMap<Shape>("shapes"));
  return (
    <span className="mare-minimap" id={id}>
      <span>
        Minimapa <small>Arraste ou use as setas</small>
      </span>
      <button
        type="button"
        ref={navigation}
        aria-describedby={id + "-position"}
        aria-label="Navegar no quadro com as setas"
        onKeyDown={(e) => {
          const view = viewport.current;
          if (!view) return;
          const x =
            Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
          const y = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
          if (!x && !y) return;
          e.preventDefault();
          e.stopPropagation();
          pause();
          const moved = beginMove();
          view.scrollBy(
            (x * view.clientWidth) / 3,
            (y * view.clientHeight) / 3,
          );
          if (!e.repeat) moved();
        }}
        onPointerDown={(e) => {
          const view = viewport.current;
          if (!view || e.button !== 0 || drag.current) return;
          const box = e.currentTarget.getBoundingClientRect(),
            safe = insets();
          const x =
            (((e.clientX - box.left) * WIDTH) / box.width) * zoom + safe.x;
          const y =
            (((e.clientY - box.top) * HEIGHT) / box.height) * zoom + safe.y;
          pause();
          const moved = beginMove();
          e.currentTarget.setPointerCapture(e.pointerId);
          if (e.target !== lens.current)
            view.scrollTo(x - view.clientWidth / 2, y - view.clientHeight / 2);
          moved();
          drag.current = {
            moved,
            pointer: e.pointerId,
            x: ((e.clientX * WIDTH) / box.width) * zoom - view.scrollLeft,
            y: ((e.clientY * HEIGHT) / box.height) * zoom - view.scrollTop,
          };
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (!start || start.pointer !== e.pointerId) return;
          const box = e.currentTarget.getBoundingClientRect();
          viewport.current?.scrollTo(
            ((e.clientX * WIDTH) / box.width) * zoom - start.x,
            ((e.clientY * HEIGHT) / box.height) * zoom - start.y,
          );
          start.moved();
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
          {boardFrames(doc).map((f) => (
            <rect
              key={f.id}
              x={f.x}
              y={f.y}
              width={f.width}
              height={f.height}
              stroke="var(--board-muted)"
              strokeWidth={9}
              fill="none"
              rx={16}
            />
          ))}
          {lines.map(({ id, from, to }) => {
            const a = byId.get(from),
              b = byId.get(to);
            return (
              a &&
              b && (
                <line
                  key={id}
                  x1={a.x + a.width / 2}
                  y1={a.y + a.height / 2}
                  x2={b.x + b.width / 2}
                  y2={b.y + b.height / 2}
                  stroke="var(--board-muted)"
                  strokeWidth={14}
                />
              )
            );
          })}
          {Array.from(doc.getMap<Shape>("shapes"), ([i, s]) =>
            s.kind === "stroke" && s.points?.length ? (
              <polyline
                key={i}
                fill="none"
                stroke={palette[s.color]}
                strokeWidth={15}
                points={s.points
                  .map(([x, y]) => [s.x + x, s.y + y].join(","))
                  .join(" ")}
              />
            ) : (
              <rect
                key={i}
                x={s.x}
                y={s.y}
                width={Math.max(s.width, 12)}
                height={Math.max(s.height, 12)}
                rx={s.kind === "ellipse" ? "50%" : 12}
                fill={palette[s.color]}
                opacity={0.68}
              />
            ),
          )}
          {cards.map((c) => (
            <g key={c.id} transform={`translate(${c.x} ${c.y})`}>
              <rect
                width={W}
                height={H}
                rx={18}
                fill={c.pageId ? "var(--board-surface)" : palette[c.color]}
                stroke={c.pageId ? "var(--accent)" : "none"}
                strokeWidth={12}
              />
              {c.pageId && (
                <path
                  d="M42 55H195 M42 97H149"
                  stroke="var(--accent)"
                  strokeWidth={16}
                />
              )}
            </g>
          ))}
          <rect
            ref={lens}
            fill="var(--accent)"
            fillOpacity=".09"
            stroke="var(--accent)"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </button>
      <span
        ref={announcement}
        className="mare-map-position"
        id={id + "-position"}
        role="status"
      />
    </span>
  );
}
