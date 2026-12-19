// Adapted from Freero e4d5cbefd537ca99f9add973b7bf2bc4263d7d84
// apps/web/src/engine/geometry/{geometry,transform}.ts. Only resize and its dependencies.
/*
MIT License

Copyright (c) 2026 Anton Bernstein and Freero contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
type Point = { x: number; y: number };
type Boxy = Box;
export const rad = (deg: number): number => (deg * Math.PI) / 180;
export function rotatePoint(p: Point, c: Point, degrees: number): Point {
  if (!degrees) return { x: p.x, y: p.y };
  const a = rad(degrees);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

export function worldToLocal(el: Boxy, p: Point): Point {
  const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
  const q = rotatePoint(p, c, -(el.rotation || 0));
  return { x: q.x - el.x, y: q.y - el.y };
}

/** Element-local point (relative to top-left, unrotated) → world. */
export function localToWorld(el: Boxy, p: Point): Point {
  const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
  return rotatePoint({ x: el.x + p.x, y: el.y + p.y }, c, el.rotation || 0);
}

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const ALL_HANDLES: Handle[] = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];
export const CORNER_HANDLES: Handle[] = ["nw", "ne", "se", "sw"];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}

/** Unit position of a handle in the box: (0,0)=nw, (1,1)=se. */
export function handleUnit(h: Handle): Point {
  return {
    x: h.includes("w") ? 0 : h.includes("e") ? 1 : 0.5,
    y: h.startsWith("n") ? 0 : h.startsWith("s") ? 1 : 0.5,
  };
}

export const oppositeHandle = (h: Handle): Handle =>
  (
    ({
      nw: "se",
      n: "s",
      ne: "sw",
      e: "w",
      se: "nw",
      s: "n",
      sw: "ne",
      w: "e",
    }) as const
  )[h];

export const isCorner = (h: Handle): boolean => h.length === 2;

export function handleEdges(h: Handle) {
  return {
    left: h.includes("w"),
    right: h.includes("e"),
    top: h.startsWith("n"),
    bottom: h.startsWith("s"),
  };
}

export interface ResizeOpts {
  keepAspect: boolean;
  minW: number;
  minH: number;
  /** Only width changes (text that wraps); height is left as-is. */
  widthOnly?: boolean;
}

/**
 * Resizes a (possibly rotated) box by dragging `handle` to world point `pointer`.
 * `grab` is the offset (local units) between the pointer and the handle at gesture start,
 * so the handle doesn't jump. The opposite handle stays fixed in world space.
 * Returns the new box (same rotation) and the scale factors applied.
 */
export function resizeBox(
  start: Box,
  handle: Handle,
  pointer: Point,
  grab: Point,
  opts: ResizeOpts,
): { box: Box; sx: number; sy: number } {
  const u = handleUnit(handle);
  const anchorU = handleUnit(oppositeHandle(handle));
  const anchorLocal = { x: anchorU.x * start.w, y: anchorU.y * start.h };
  const anchorWorld = localToWorld(start, anchorLocal);
  const p = worldToLocal(start, pointer);
  const px = p.x - grab.x;
  const py = p.y - grab.y;

  let w = start.w;
  let h = start.h;
  if (u.x === 1) w = px - anchorLocal.x;
  else if (u.x === 0) w = anchorLocal.x - px;
  if (!opts.widthOnly) {
    if (u.y === 1) h = py - anchorLocal.y;
    else if (u.y === 0) h = anchorLocal.y - py;
  }
  w = Math.max(opts.minW, w);
  h = Math.max(opts.minH, h);

  if (opts.keepAspect && start.w > 0 && start.h > 0 && !opts.widthOnly) {
    const ratio = start.w / start.h;
    if (isCorner(handle)) {
      const s = Math.max(w / start.w, h / start.h);
      w = start.w * s;
      h = start.h * s;
    } else if (u.x === 0.5) {
      w = h * ratio;
    } else {
      h = w / ratio;
    }
    if (w < opts.minW) {
      w = opts.minW;
      h = w / ratio;
    }
    if (h < opts.minH) {
      h = opts.minH;
      w = h * ratio;
    }
  }

  const newAnchorLocal = { x: anchorU.x * w, y: anchorU.y * h };
  // center' = anchorWorld - R(newAnchorLocal - (w/2, h/2))
  const off = rotatePoint(
    { x: newAnchorLocal.x - w / 2, y: newAnchorLocal.y - h / 2 },
    { x: 0, y: 0 },
    start.rotation || 0,
  );
  const cx = anchorWorld.x - off.x;
  const cy = anchorWorld.y - off.y;
  return {
    box: { x: cx - w / 2, y: cy - h / 2, w, h, rotation: start.rotation || 0 },
    sx: w / (start.w || 1),
    sy: h / (start.h || 1),
  };
}
