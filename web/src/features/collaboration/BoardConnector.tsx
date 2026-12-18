import { useRef, useState, type PointerEvent } from "react";
import { WIDTH, HEIGHT, type Point, type Card } from "./boardModel";
import { connectorPath } from "./connectorPath";
import "./BoardConnector.css";
import { type Anchor, shapePath } from "./BoardAnchors";

const sides = ["direita", "esquerda", "acima", "abaixo"];
type Drag = { pointer: number; start: Point; moved: boolean };
export function BoardConnector({
  origin,
  targets,
  cards,
  zoom,
  arm,
  join,
  branch,
}: {
  origin: Anchor;
  targets: Map<string, Anchor>;
  cards: Card[];
  zoom: number;
  arm: () => void;
  join: (target: string) => void;
  branch?: (point: Point, screen: Point) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const [preview, show] = useState<{ point: Point; target?: string }>();
  function cancel() {
    drag.current = null;
    show(undefined);
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId) return;
    if (
      !g.moved &&
      Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < 4
    )
      return;
    g.moved = true;
    const plane = e.currentTarget.closest(".mare-boardplane")!;
    const rect = plane.getBoundingClientRect();
    const element = document.elementFromPoint(e.clientX, e.clientY);
    const hit = element?.closest<HTMLElement | SVGElement>(
      "[data-connector-card],[data-shape-id]",
    );
    const id =
      hit && plane.contains(hit)
        ? (hit.dataset.connectorCard ?? hit.dataset.shapeId)
        : undefined;
    const target = id && id !== origin.id && targets.has(id) ? id : undefined;
    const point = {
      x: (e.clientX - rect.left) / zoom,
      y: (e.clientY - rect.top) / zoom,
    };
    show({ point, target });
    return { target, blank: element === plane, point };
  }
  const target = preview?.target ? targets.get(preview.target) : undefined;
  return (
    <>
      <div
        className="mare-connectors"
        data-shape={origin.kind !== "card" || undefined}
        data-dragging={preview ? "true" : undefined}
        style={{
          left: origin.x,
          top: origin.y,
          width: origin.width,
          height: origin.height,
        }}
      >
        {sides.map((side) => (
          <button
            key={side}
            type="button"
            data-side={side}
            tabIndex={-1}
            aria-label={"Iniciar conexão " + side}
            title="Arraste até uma forma, nota ou página"
            onPointerDown={(e) => {
              if (e.button !== 0 || drag.current) return;
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                pointer: e.pointerId,
                start: { x: e.clientX, y: e.clientY },
                moved: false,
              };
            }}
            onPointerMove={move}
            onPointerUp={(e) => {
              const g = drag.current;
              if (!g || e.pointerId !== g.pointer) return;
              e.stopPropagation();
              const drop = move(e);
              cancel();
              if (drop?.target) join(drop.target);
              else if (
                branch &&
                drop?.blank &&
                Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) > 24
              )
                branch(drop.point, { x: e.clientX, y: e.clientY });
              else if (!g.moved) arm();
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onClick={(e) => {
              e.stopPropagation();
              if (e.detail === 0) arm();
            }}
          />
        ))}
      </div>
      {preview && (
        <svg
          className="mare-connector-preview"
          width={WIDTH}
          height={HEIGHT}
          aria-hidden="true"
        >
          {target && (
            <rect
              x={target.x - 3}
              y={target.y - 3}
              width={target.width + 6}
              height={target.height + 6}
              rx={target.kind === "ellipse" ? "50%" : 6}
            />
          )}
          <path
            d={
              origin.kind !== "card" || (target && target.kind !== "card")
                ? shapePath(origin, target ?? preview.point)
                : connectorPath(
                    origin,
                    target ?? preview.point,
                    false,
                    !target,
                    cards,
                  )
            }
            strokeDasharray={target ? undefined : "6 5"}
            markerEnd="url(#mare-arrow)"
          />
        </svg>
      )}
    </>
  );
}
