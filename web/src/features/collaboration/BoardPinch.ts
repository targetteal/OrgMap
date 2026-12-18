import {
  useLayoutEffect,
  useRef,
  type PointerEvent,
  type RefObject,
} from "react";
import { clamp, type Point } from "./boardModel";

type Pair = { center: Point; distance: number };
type Camera = { zoom: number; left: number; top: number };
function pair(points: Map<number, Point>): Pair {
  const [a, b] = points.values();
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

// Keep the world point beneath the initial midpoint under the moving midpoint.
// All distances are CSS pixels, independent of device pixel ratio.
export function pinchCamera(
  start: Camera,
  from: Pair,
  to: Pair,
  origin: Point,
): Camera {
  const zoom = clamp((start.zoom * to.distance) / from.distance, 0.1, 2);
  const offset = (
    scroll: number,
    before: number,
    after: number,
    margin: number,
  ) =>
    Math.max(
      0,
      margin + ((scroll + before - margin) * zoom) / start.zoom - after,
    );
  return {
    zoom,
    left: offset(start.left, from.center.x, to.center.x, origin.x),
    top: offset(start.top, from.center.y, to.center.y, origin.y),
  };
}

type Touch = PointerEvent<HTMLDivElement>;
export function useBoardPinch(
  viewport: RefObject<HTMLDivElement | null>,
  zoom: number,
  setZoom: (z: number) => void,
  insets: () => Point,
  remember: () => void,
  interrupt: () => void,
) {
  const points = useRef(new Map<number, Point>());
  const active = useRef(false);
  const start = useRef<{ camera: Camera; pair: Pair; origin: Point } | null>(
    null,
  );
  const pending = useRef<Camera | null>(null);
  // Resize the plane before scrolling, otherwise the previous bounds clip zoom-in.
  useLayoutEffect(() => {
    const next = pending.current;
    if (next && next.zoom === zoom) {
      viewport.current?.scrollTo(next.left, next.top);
      pending.current = null;
    }
  }, [zoom, viewport]);
  function handle(e: Touch) {
    if (e.pointerType !== "touch") return;
    const view = e.currentTarget,
      fingers = points.current;
    const down = e.type === "pointerdown";
    const up = e.type === "pointerup" || e.type === "pointercancel";
    // The implicit capture target can disappear after a remote deletion.
    // A fresh primary contact cannot belong to the abandoned gesture.
    if (down && e.isPrimary) {
      fingers.clear();
      active.current = false;
      start.current = null;
    }
    if (down && !fingers.size) remember();
    if (!down && !fingers.has(e.pointerId)) return;
    if (up) fingers.delete(e.pointerId);
    else fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!active.current) {
      if (fingers.size < 2) return;
      active.current = true;
      interrupt();
    }
    e.preventDefault();
    e.stopPropagation();
    if (down || up) {
      // Finish the entire gesture before accepting another tap or drag.
      if (!fingers.size) active.current = false;
      start.current = null;
      if (down) for (const id of fingers.keys()) view.setPointerCapture(id);
      if (fingers.size === 2) {
        const rect = view.getBoundingClientRect(),
          margin = insets();
        start.current = {
          camera: pending.current ?? {
            zoom,
            left: view.scrollLeft,
            top: view.scrollTop,
          },
          pair: pair(fingers),
          origin: { x: rect.left + margin.x, y: rect.top + margin.y },
        };
      }
      return;
    }
    const first = start.current;
    if (!first) return;
    const next = pinchCamera(
      first.camera,
      first.pair,
      pair(fingers),
      first.origin,
    );
    pending.current = next;
    setZoom(next.zoom);
    if (next.zoom === zoom) {
      view.scrollTo(next.left, next.top);
      pending.current = null;
    }
  }
  return {
    onPointerDownCapture: handle,
    onPointerMoveCapture: handle,
    onPointerUpCapture: handle,
    onPointerCancelCapture: handle,
  };
}
