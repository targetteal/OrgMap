import { validPeriod } from "../../../../packages/contracts/collection-period";
export type Adjustment = "move" | "start" | "end";
const day = 86400000;
const lower = Date.UTC(1000, 0, 1),
  upper = Date.UTC(9999, 11, 31);
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export function adjustPeriod(period: string, action: Adjustment, days: number) {
  if (!validPeriod(period) || !Number.isSafeInteger(days) || !days)
    return period;
  const [from, to = from] = period.split("/").map((d) => Date.parse(d));
  const shift = Math.max(lower - from, Math.min(upper - to, days * day));
  const start =
    action === "move"
      ? from + shift
      : action === "start"
        ? Math.max(lower, Math.min(to, from + days * day))
        : from;
  const end =
    action === "move"
      ? to + shift
      : action === "end"
        ? Math.min(upper, Math.max(from, to + days * day))
        : to;
  if (start === from && end === to) return period;
  return start === end ? iso(start) : iso(start) + "/" + iso(end);
}
export function span(period: string, base: number, length: number) {
  const [a, b = a] = period.split("/").map((d) => (Date.parse(d) - base) / day);
  if (a >= length || b < 0) return null;
  return { start: Math.max(a, 0) + 1, end: Math.min(length - 1, b) + 2 };
}
export function periodLabel(period?: string) {
  if (!period) return "Sem data";
  return period
    .split("/")
    .map((date) =>
      new Date(date).toLocaleDateString("pt-BR", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }),
    )
    .join(" – ");
}
