import type * as Y from "yjs";
import { boardFrames } from "./BoardFramesData";
import { clamp } from "./boardModel";
export type Camera = { zoom: number; left: number; top: number };
export function presentationFrames(doc: Y.Doc) {
  const collator = new Intl.Collator("pt-BR", { numeric: true });
  return boardFrames(doc).sort(
    (a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id),
  );
}
export function frameCamera(
  frame: { x: number; y: number; width: number; height: number },
  view: {
    width: number;
    height: number;
    safeX: number;
    safeY: number;
    originX?: number;
    originY?: number;
  },
): Camera {
  const zoom = clamp(
    Math.min(
      (view.width - 2 * view.safeX) / frame.width,
      (view.height - 2 * view.safeY - 40) / frame.height,
      1.5,
    ),
    0.1,
    1.5,
  );
  return {
    zoom,
    left: Math.max(
      0,
      (view.originX ?? view.safeX) +
        (frame.x + frame.width / 2) * zoom -
        view.width / 2,
    ),
    top: Math.max(
      0,
      (view.originY ?? view.safeY) +
        (frame.y + frame.height / 2) * zoom -
        (view.height + 40) / 2,
    ),
  };
}
