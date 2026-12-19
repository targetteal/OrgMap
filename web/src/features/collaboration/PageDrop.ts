type Row = { top: number; bottom: number };

// Search visible geometry lazily. Long pages need only log₂(n) layout reads.
export function blockGap(count: number, y: number, row: (i: number) => Row) {
  let low = 0,
    high = count;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const { top, bottom } = row(mid);
    if (y < (top + bottom) / 2) high = mid;
    else low = mid + 1;
  }
  return low;
}

export function blockDrop(
  count: number,
  source: number,
  y: number,
  row: (i: number) => Row,
  length = 1,
) {
  const gap = blockGap(count, y, row);
  if (gap >= source && gap <= source + length) return;
  const destination = gap > source ? gap - length : gap;
  if (destination === source) return;
  const line =
    gap === 0
      ? row(0).top - 3
      : gap === count
        ? row(count - 1).bottom + 3
        : (row(gap - 1).bottom + row(gap).top) / 2;
  return { destination, line };
}

export function scrollStep(y: number, top: number, bottom: number) {
  const edge = Math.min(64, (bottom - top) / 4);
  if (edge <= 0 || y < top || y > bottom) return 0;
  const delta =
    y < top + edge ? y - top - edge : y > bottom - edge ? y - bottom + edge : 0;
  return Math.round((delta / edge) * 16);
}
