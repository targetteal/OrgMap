import { Temporal } from "@js-temporal/polyfill";

/** Inclusive end for a period of calendar months. The destination month constrains the day. */
export function endOfGoalPeriod(startsOn: string, months: number): string {
  return Temporal.PlainDate.from(startsOn)
    .add({ months }, { overflow: "constrain" })
    .subtract({ days: 1 })
    .toString();
}
