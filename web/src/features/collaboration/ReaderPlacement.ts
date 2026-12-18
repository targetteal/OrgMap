export type ReaderRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};
export type ReaderArea = { width: number; height: number };
export type ReaderAction = "move" | "resize" | "west";
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(n)));
export function fitReader(
  area: ReaderArea,
  requested?: ReaderRect,
): ReaderRect {
  const maxW = Math.max(1, area.width - 24),
    maxH = Math.max(1, area.height - 24);
  const width = clamp(
    requested?.width ?? area.width * 0.39,
    Math.min(maxW, 420),
    maxW,
  );
  const height = clamp(
    requested?.height ?? area.height * 0.75,
    Math.min(maxH, 306),
    maxH,
  );
  return {
    left: clamp(
      requested?.left ?? area.width - width - 42,
      12,
      area.width - width - 12,
    ),
    top: clamp(
      requested?.top ?? (area.height - height) / 2,
      12,
      area.height - height - 12,
    ),
    width,
    height,
  };
}
export function adjustReader(
  area: ReaderArea,
  start: ReaderRect,
  action: ReaderAction,
  dx: number,
  dy: number,
) {
  const base = fitReader(area, start);
  if (action === "move")
    return fitReader(area, {
      ...base,
      left: base.left + dx,
      top: base.top + dy,
    });
  if (action === "west") {
    const right = base.left + base.width;
    const left = clamp(base.left + dx, 12, right - Math.min(420, base.width));
    return fitReader(area, {
      ...base,
      left,
      width: right - left,
      height: Math.min(area.height - base.top - 12, base.height + dy),
    });
  }
  return fitReader(area, {
    ...base,
    width: Math.min(area.width - base.left - 12, base.width + dx),
    height: Math.min(area.height - base.top - 12, base.height + dy),
  });
}

type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom">;
// Keep a related card visible next to a floating reader, within actual scroll limits.
export function previewOffset(
  view: Box,
  card: Box,
  reader: Box | undefined,
  scroll: { left: number; top: number; maxX: number; maxY: number },
) {
  const safe = {
    left: view.left + 70,
    right: view.right - 16,
    top: view.top + 72,
    bottom: view.bottom - 72,
  };
  const regions = reader
    ? [
        { ...safe, right: Math.min(safe.right, reader.left - 16) },
        { ...safe, left: Math.max(safe.left, reader.right + 16) },
        { ...safe, bottom: Math.min(safe.bottom, reader.top - 16) },
        { ...safe, top: Math.max(safe.top, reader.bottom + 16) },
      ]
    : [safe];
  if (
    regions.some(
      (r) =>
        card.left >= r.left &&
        card.right <= r.right &&
        card.top >= r.top &&
        card.bottom <= r.bottom,
    )
  )
    return { x: 0, y: 0 };
  const options = regions.filter((r) => r.left < r.right && r.top < r.bottom);
  return (options.length ? options : [safe])
    .map((r) => {
      const x =
        clamp(
          scroll.left + (card.left + card.right - r.left - r.right) / 2,
          0,
          scroll.maxX,
        ) - scroll.left;
      const y =
        clamp(
          scroll.top + (card.top + card.bottom - r.top - r.bottom) / 2,
          0,
          scroll.maxY,
        ) - scroll.top;
      const width = Math.max(
        0,
        Math.min(card.right - x, r.right) - Math.max(card.left - x, r.left),
      );
      const height = Math.max(
        0,
        Math.min(card.bottom - y, r.bottom) - Math.max(card.top - y, r.top),
      );
      return { x, y, visible: width * height };
    })
    .sort(
      (a, b) =>
        b.visible - a.visible || Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y),
    )[0];
}
