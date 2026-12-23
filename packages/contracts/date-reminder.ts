import { validDateProperty } from "./collection-period.js";

export const leadChoices = [0, 15, 60, 1440, 2880, 10080] as const;
export type ReminderTiming = {
  minutes: number;
  timeZone: string;
  startsAt: string;
};
export type ReminderState = {
  availableAt: string;
  minutes: number;
  value: string;
} | null;

export function reminderStart(value: string) {
  const start = value.split("/")[0];
  return start.includes("T") ? start : start + "T09:00";
}
// A civil date has no UTC offset. Check the submitted instant against its wall
// time in the selected IANA zone, including nonexistent local times at DST.
export function reminderTime(
  value: string,
  timing: ReminderTiming,
  now = Date.now(),
) {
  if (
    !validDateProperty(value) ||
    typeof timing.startsAt !== "string" ||
    typeof timing.timeZone !== "string" ||
    timing.timeZone.length > 80 ||
    !leadChoices.some((n) => n === timing.minutes)
  )
    return;
  const date = new Date(timing.startsAt);
  if (
    !Number.isFinite(+date) ||
    date.toISOString() !== timing.startsAt ||
    date.getUTCSeconds() ||
    date.getUTCMilliseconds()
  )
    return;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timing.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    if (
      reminderStart(value) !==
      p.year + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute
    )
      return;
  } catch {
    return;
  }
  const availableAt = new Date(+date - timing.minutes * 60000);
  if (+availableAt > now) return availableAt;
}
