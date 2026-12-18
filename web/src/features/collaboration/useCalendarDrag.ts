import { useState, useRef, useEffect, type PointerEvent } from "react";
import type { Row } from "./CollectionData";
import type { Adjustment } from "./timelinePeriod";
import { moveTo } from "./calendarRange";

type Drag = { row: Row; period?: string; target?: string };
export function useCalendarDrag(commit: (row: Row, period: string) => void) {
  const [drag, show] = useState<Drag>();
  const stop = useRef<() => void>(() => {});
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => () => stop.current(), []);
  function start(
    e: PointerEvent<HTMLElement>,
    row: Row,
    action: Adjustment = "move",
  ) {
    if (e.button !== 0 || !e.isPrimary || e.pointerType === "touch") return;
    const root = e.currentTarget.closest<HTMLElement>(".cc-calendar");
    if (!root) return;
    const hit = (x: number, y: number) => {
      for (const cell of root.querySelectorAll<HTMLElement>(
        "[data-calendar-day]",
      )) {
        const box = cell.getBoundingClientRect();
        if (x >= box.left && x < box.right && y >= box.top && y < box.bottom)
          return cell.dataset.calendarDay;
      }
    };
    const [start, end = start] = row.period?.split("/") ?? [];
    const from =
      action === "start"
        ? start
        : action === "end"
          ? end
          : (hit(e.clientX, e.clientY) ?? start);
    const { clientX: x, clientY: y, pointerId } = e;
    let moving = false;
    stop.current();
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!moving && Math.hypot(ev.clientX - x, ev.clientY - y) < 5) return;
      moving = true;
      const target = hit(ev.clientX, ev.clientY);
      show({
        row,
        target,
        period: target ? moveTo(row, from, target, action) : undefined,
      });
    };
    const block = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    const finish = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const target = hit(ev.clientX, ev.clientY);
      cancel();
      if (moving && target)
        latest.current(row, moveTo(row, from, target, action));
    };
    const escape = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cancel();
      }
    };
    function cancel() {
      if (moving) {
        window.addEventListener("click", block, true);
        setTimeout(() => window.removeEventListener("click", block, true), 0);
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape, true);
      stop.current = () => {};
      show(undefined);
    }
    stop.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
  }
  return { drag, start };
}
