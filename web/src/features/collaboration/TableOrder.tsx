import { useRef, useState, type PointerEvent } from "react";
import {
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import type * as Y from "yjs";
import type { CollectionData, Row } from "./CollectionData";
import { moveRank } from "./TableModel";
type Axis = "rows" | "fields";
type Drag = {
  axis: Axis;
  id: string;
  pointer: number;
  visible: string[];
  data: CollectionData;
  x: number;
  y: number;
  target?: string;
};
export function useTableOrder(
  collection: Y.Map<unknown>,
  data: CollectionData,
  rows: Row[],
  report: (msg: string) => void,
  visibleFields = data.fields,
) {
  const drag = useRef<Drag | undefined>(undefined);
  const [destination, set] = useState<{ id: string; edge: string }>();
  const [menu, show] = useState<string>();
  function reset() {
    drag.current = undefined;
    set(undefined);
  }
  function handle(axis: Axis, id: string, label: string) {
    const vertical = axis === "rows",
      visible = (vertical ? rows : visibleFields).map((r) => r.id),
      pos = visible.indexOf(id);
    const before = vertical ? "ArrowUp" : "ArrowLeft",
      after = vertical ? "ArrowDown" : "ArrowRight";
    const Prior = vertical ? ArrowUp : ArrowLeft,
      Next = vertical ? ArrowDown : ArrowRight;
    const shift = (target: string, order = visible, snapshot = data) => {
      show(undefined);
      if (!target || id === target) return;
      const ok = moveRank(collection, axis, snapshot, order, id, target);
      report(
        ok
          ? label +
              " · posição " +
              (order.indexOf(target) + 1) +
              " de " +
              order.length
          : "A ordem mudou. Tente mover novamente.",
      );
    };
    const over = (e: PointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (!d || d.pointer !== e.pointerId) return;
      if (!d.target && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      const attr = vertical ? "data-collection-row" : "data-table-field";
      const element = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest("[" + attr + "]");
      const target = element?.getAttribute(attr);
      if (
        !target ||
        !d.visible.includes(target) ||
        element?.closest("table") !== e.currentTarget.closest("table")
      ) {
        d.target = "";
        set(undefined);
        return;
      }
      d.target = target;
      set(
        target === id
          ? undefined
          : {
              id: target,
              edge:
                d.visible.indexOf(target) < d.visible.indexOf(id)
                  ? vertical
                    ? "top"
                    : "left"
                  : vertical
                    ? "bottom"
                    : "right",
            },
      );
    };
    if (visible.length < 2) return null;
    return (
      <span
        className="ct-handle"
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) show(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            reset();
            show(undefined);
            e.currentTarget.querySelector("button")?.focus();
          }
          if (e.altKey && (e.key === before || e.key === after)) {
            e.preventDefault();
            e.stopPropagation();
            shift(visible[pos + (e.key === before ? -1 : 1)]);
          }
        }}
      >
        <button
          type="button"
          aria-label={"Mover " + label}
          title={
            vertical
              ? "Mover linha · Alt + ↑ ou ↓"
              : "Mover coluna · Alt + ← ou →"
          }
          aria-expanded={menu === id}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return;
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              axis,
              id,
              pointer: e.pointerId,
              visible,
              data,
              x: e.clientX,
              y: e.clientY,
            };
          }}
          onPointerMove={over}
          onPointerCancel={reset}
          onLostPointerCapture={reset}
          onPointerUp={(e) => {
            e.stopPropagation();
            const d = drag.current;
            if (!d || d.pointer !== e.pointerId) return;
            over(e);
            reset();
            if (d.target !== undefined) shift(d.target, d.visible, d.data);
            else show(menu === id ? undefined : id);
          }}
          onClick={(e) => {
            if (e.detail === 0) show(menu === id ? undefined : id);
          }}
        >
          <GripVertical size={14} />
        </button>
        {menu === id && (
          <span className="ct-steps">
            <button
              type="button"
              disabled={!pos}
              aria-label={
                vertical ? "Mover para cima" : "Mover para a esquerda"
              }
              onClick={(e) => {
                e.currentTarget.parentElement?.previousElementSibling instanceof
                  HTMLElement &&
                  e.currentTarget.parentElement.previousElementSibling.focus();
                shift(visible[pos - 1]);
              }}
            >
              <Prior size={14} />
            </button>
            <button
              type="button"
              disabled={pos === visible.length - 1}
              aria-label={
                vertical ? "Mover para baixo" : "Mover para a direita"
              }
              onClick={(e) => {
                e.currentTarget.parentElement?.previousElementSibling instanceof
                  HTMLElement &&
                  e.currentTarget.parentElement.previousElementSibling.focus();
                shift(visible[pos + 1]);
              }}
            >
              <Next size={14} />
            </button>
          </span>
        )}
      </span>
    );
  }
  return {
    handle,
    edge: (id: string) =>
      destination?.id === id ? destination.edge : undefined,
  };
}
