import type { Row } from "./CollectionData";
import { adjustPeriod, type Adjustment } from "./timelinePeriod";

const day = 86400000;
const lower = Date.UTC(1000, 0, 1),
  upper = Date.UTC(9999, 11, 31);
const clamp = (t: number) => Math.min(upper, Math.max(lower, t));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export function includesDate(period: string | undefined, date: string) {
  if (!period) return false;
  const [from, to = from] = period.split("/");
  return from <= date && to >= date;
}
export function defaultDate(rows: Row[], today: string) {
  const starts = rows
    .flatMap((r) => (r.period ? [r.period.slice(0, 10)] : []))
    .sort();
  const thisMonth = today.slice(0, 7);
  if (rows.some((r) => includesDate(r.period, today))) return today;
  return (
    starts.find((s) => s.startsWith(thisMonth)) ??
    starts.find((s) => s > today) ??
    starts.at(-1) ??
    today
  );
}
export function calendarRange(anchor: string, weekly: boolean) {
  const d = new Date(anchor);
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const step = (n: number) =>
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
  const start = weekly ? d.getTime() - d.getUTCDay() * day : first;
  const end = weekly ? start + 7 * day : step(1);
  const days: string[] = [];
  for (let i = clamp(start); i < end && i <= upper; i += day) days.push(iso(i));
  const next = end > upper ? undefined : iso(end);
  const previous =
    start <= lower
      ? undefined
      : iso(clamp(weekly ? start - 7 * day : step(-1)));
  return { days, previous, next };
}
export function moveTo(row: Row, from: string, to: string, mode: Adjustment) {
  if (!row.period) return to;
  return adjustPeriod(
    row.period,
    mode,
    (Date.parse(to) - Date.parse(from)) / day,
  );
}
