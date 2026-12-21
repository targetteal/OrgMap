// Fixed numeric buckets only. Never attach URLs, message text or identifiers.
export const uxMetrics = [
  "workspaceCover",
  "chatCover",
  "moduleWait",
  "interaction",
  "layoutShift",
  "frameLoad",
  "error",
] as const;
export type UxMetric = (typeof uxMetrics)[number];
export const limitsMs = [100, 250, 500, 1000, 2500] as const;
export function emptyHistogram() {
  return uxMetrics.map(() => Array<number>(limitsMs.length + 1).fill(0));
}
export function validHistogram(value: unknown): value is number[][] {
  return (
    Array.isArray(value) &&
    value.length === uxMetrics.length &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length === limitsMs.length + 1 &&
        row.every(
          (count) =>
            Number.isSafeInteger(count) && count >= 0 && count <= 10000,
        ),
    )
  );
}
