import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Camera } from "./BoardPresentationModel";
import type { Point } from "./boardModel";

export type Viewpoint = Point & { zoom: number };
type Direction = "back" | "forward";
type Trail = Record<Direction, Viewpoint[]>;
type WindowBox = { width: number; height: number; origin: Point };

export function viewpoint(camera: Camera, box: WindowBox): Viewpoint {
  return {
    zoom: camera.zoom,
    x: (camera.left + box.width / 2 - box.origin.x) / camera.zoom,
    y: (camera.top + box.height / 2 - box.origin.y) / camera.zoom,
  };
}
export function offsets(point: Viewpoint, box: WindowBox): Camera {
  return {
    zoom: point.zoom,
    left: Math.max(0, box.origin.x + point.x * point.zoom - box.width / 2),
    top: Math.max(0, box.origin.y + point.y * point.zoom - box.height / 2),
  };
}
function same(a: Viewpoint | undefined, b: Viewpoint) {
  return (
    !!a &&
    a.zoom === b.zoom &&
    Math.abs(a.x - b.x) * b.zoom < 1 &&
    Math.abs(a.y - b.y) * b.zoom < 1
  );
}
function push(stack: Viewpoint[], point: Viewpoint) {
  return same(stack.at(-1), point) ? stack : [...stack.slice(-19), point];
}
export function remember(trail: Trail, point: Viewpoint): Trail {
  return { back: push(trail.back, point), forward: [] };
}
export function travel(trail: Trail, current: Viewpoint, direction: Direction) {
  const source = trail[direction];
  let n = source.length;
  while (n && same(source[n - 1], current)) n--;
  const other = direction === "back" ? "forward" : "back";
  return {
    target: source[n - 1] as Viewpoint | undefined,
    trail: {
      ...trail,
      [direction]: source.slice(0, Math.max(0, n - 1)),
      [other]: n ? push(trail[other], current) : trail[other],
    },
  };
}

export function useBoardNavigation(
  doc: object,
  view: RefObject<HTMLDivElement | null>,
  zoom: number,
  setZoom: (z: number) => void,
  insets: () => Point,
  enabled: boolean,
  clear: () => void,
) {
  const [trail, setTrail] = useState<Trail>({ back: [], forward: [] });
  const pending = useRef<Viewpoint | null>(null);
  const searchOrigin = useRef<Viewpoint | null>(null);
  function box(element: HTMLDivElement) {
    return {
      width: element.clientWidth,
      height: element.clientHeight,
      origin: insets(),
    };
  }
  function snapshot() {
    const el = view.current;
    return el && enabled
      ? viewpoint({ zoom, left: el.scrollLeft, top: el.scrollTop }, box(el))
      : null;
  }
  function checkpoint(point = snapshot()) {
    if (point && enabled) setTrail((t) => remember(t, point));
  }
  function go(direction: Direction) {
    const point = snapshot();
    if (!point) return;
    const next = travel(trail, point, direction);
    setTrail(next.trail);
    if (!next.target) return;
    clear();
    pending.current = next.target;
    setZoom(next.target.zoom);
  }
  useLayoutEffect(() => {
    pending.current = searchOrigin.current = null;
    setTrail({ back: [], forward: [] });
  }, [doc]);
  useLayoutEffect(() => {
    const el = view.current,
      target = pending.current;
    if (!el || !target || zoom !== target.zoom) return;
    pending.current = null;
    const { left, top } = offsets(target, box(el));
    el.scrollTo(left, top);
  });
  return {
    back: enabled && !!trail.back.length,
    forward: enabled && !!trail.forward.length,
    go,
    checkpoint,
    // A tap on the lens or an arrow against the edge must not erase forward history.
    minimapMove() {
      const origin = snapshot();
      let saved = false;
      return () => {
        const now = snapshot();
        if (!saved && origin && now && !same(origin, now)) {
          checkpoint(origin);
          saved = true;
        }
      };
    },
    beginSearch() {
      searchOrigin.current = snapshot();
    },
    commitSearch() {
      checkpoint(searchOrigin.current);
      searchOrigin.current = null;
    },
  };
}
