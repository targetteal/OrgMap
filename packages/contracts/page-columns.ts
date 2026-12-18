// Integer basis points keep adjacent dividers stable while editing a neighbour.
export function columnShares(size: number): number[] {
  return Array.from(
    { length: size },
    (_, i) =>
      Math.round(((i + 1) * 10000) / size) - Math.round((i * 10000) / size),
  );
}
export function readShares(raw: unknown, size: number): number[] | undefined {
  if (!Number.isInteger(size) || size < 2 || size > 6) return;
  if (raw == null) return columnShares(size);
  if (
    typeof raw !== "string" ||
    raw.length > 32 ||
    !/^\d{3,4}(,\d{3,4}){1,5}$/.test(raw)
  )
    return;
  const values = raw.split(",").map(Number);
  if (
    values.length === size &&
    values.every((n) => n >= 800) &&
    values.reduce((a, b) => a + b, 0) === 10000
  )
    return values;
}
export function moveDivider(values: number[], i: number, delta: number) {
  const next = values.slice();
  const change = Math.max(
    800 - values[i],
    Math.min(values[i + 1] - 800, Math.round(delta)),
  );
  next[i] += change;
  next[i + 1] -= change;
  return next;
}
