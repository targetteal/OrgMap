import { previewOffset } from "./ReaderPlacement";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { W, H, type Card } from "./boardModel";

// A preview is temporary. Never undo a pan made by the reader during it.
export function previewNeighbor(
  card: HTMLElement,
  overlay?: HTMLElement | null,
) {
  const view = card.closest<HTMLElement>(".mare-boardviewport");
  if (!view || getComputedStyle(view).visibility === "hidden") return;
  const area = view.getBoundingClientRect(),
    box = card.getBoundingClientRect();
  const reader =
    overlay ??
    view
      .closest(".co-board-stage")
      ?.querySelector<HTMLElement>(".co-board-reader[data-floating]");
  const { scrollLeft, scrollTop } = view;
  const { x, y } = previewOffset(area, box, reader?.getBoundingClientRect(), {
    left: scrollLeft,
    top: scrollTop,
    maxX: view.scrollWidth - view.clientWidth,
    maxY: view.scrollHeight - view.clientHeight,
  });
  if (!x && !y) return;
  view.scrollBy(x, y);
  const afterX = view.scrollLeft,
    afterY = view.scrollTop;
  return () => {
    if (view.scrollLeft === afterX && view.scrollTop === afterY)
      view.scrollTo(scrollLeft, scrollTop);
  };
}

export function inspectionCamera(
  card: { x: number; y: number },
  width: number,
  height: number,
  left: number,
  top: number,
) {
  const usable = Math.max(1, width - 82);
  const zoom = Math.max(
    0.1,
    Math.min(
      1,
      Math.floor(100 * Math.min(usable / W, (height - 144) / H)) / 100,
    ),
  );
  return {
    zoom,
    x: Math.max(0, left + (card.x + W / 2) * zoom - (width + 56) / 2),
    y: Math.max(0, top + (card.y + H / 2) * zoom - height / 2),
  };
}
export function useBoardInspection(
  id: string | undefined,
  list: Card[],
  viewRef: RefObject<HTMLDivElement | null>,
  zoom: number,
  setZoom: (value: number) => void,
) {
  const saved = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const pending = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const card = list.find((c) => c.id === id);
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (id && card) {
      saved.current ??= { x: view.scrollLeft, y: view.scrollTop, zoom };
      const style = getComputedStyle(view);
      pending.current = inspectionCamera(
        card,
        view.clientWidth,
        view.clientHeight,
        parseFloat(style.getPropertyValue("--origin-x")) ||
          parseFloat(style.getPropertyValue("--board-safe-x")) ||
          64,
        parseFloat(style.getPropertyValue("--origin-y")) ||
          parseFloat(style.getPropertyValue("--board-safe-y")) ||
          88,
      );
    } else if (saved.current) {
      pending.current = saved.current;
      saved.current = null;
    }
    if (pending.current) setZoom(pending.current.zoom);
  }, [id, !!card]);
  useLayoutEffect(() => {
    if (!pending.current || pending.current.zoom !== zoom) return;
    viewRef.current?.scrollTo(pending.current.x, pending.current.y);
    pending.current = null;
  });
  return !!card;
}
