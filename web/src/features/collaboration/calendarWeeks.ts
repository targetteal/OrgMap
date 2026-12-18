import { validPeriod } from "../../../../packages/contracts/collection-period";
import { rankOrder, type Row } from "./CollectionData";

type Segment = {
  row: Row;
  start: number;
  end: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
};

type Week = { days: (string | null)[]; segments: Segment[] };
const weekLength = 7;

export function calendarWeeks(days: string[], rows: Row[]): Week[] {
  if (!days.length) return [];
  const offset = new Date(days[0] + "T00:00:00Z").getUTCDay();
  const weeks: Week[] = [];
  const periods = rows.flatMap((row) => {
    if (!row.period || !validPeriod(row.period)) return [];
    const [from, to = from] = row.period.split("/");
    return [{ row, from, to }];
  });
  let previousLanes = new Map<string, number>();

  for (let index = -offset; index < days.length; index += weekLength) {
    const weekDays = Array.from(
      { length: weekLength },
      (_, day) => days[index + day] ?? null,
    );
    const firstColumn = Math.max(0, -index);
    const lastColumn = Math.min(weekLength - 1, days.length - index - 1);
    const firstDay = days[index + firstColumn];
    const lastDay = days[index + lastColumn];
    const portions = periods
      .flatMap(({ row, from, to }) => {
        if (to < firstDay || from > lastDay) return [];
        return [
          {
            row,
            start: from < firstDay ? firstColumn : weekDays.indexOf(from),
            end: to > lastDay ? lastColumn : weekDays.indexOf(to),
            continuesBefore: from < firstDay,
            continuesAfter: to > lastDay,
          },
        ];
      })
      .sort(
        (a, b) => a.start - b.start || b.end - a.end || rankOrder(a.row, b.row),
      );

    const occupancy = weekDays.map(
      (_, column) =>
        portions.filter(({ start, end }) => start <= column && column <= end)
          .length,
    );
    const occupiedThrough = Array<number>(Math.max(...occupancy)).fill(-1);
    const retained = new Map<string, number>();
    // Continuations already occupy the first column. Reserve their prior lanes
    // when those lanes fit within this week's peak overlap.
    for (const portion of portions) {
      const lane = previousLanes.get(portion.row.id);
      if (lane === undefined || lane >= occupiedThrough.length) continue;
      retained.set(portion.row.id, lane);
      occupiedThrough[lane] = portion.end;
    }
    const nextLanes = new Map<string, number>();
    const segments = portions.map((portion) => {
      const lane =
        retained.get(portion.row.id) ??
        occupiedThrough.findIndex((end) => end < portion.start);
      if (portion.continuesAfter) nextLanes.set(portion.row.id, lane);
      occupiedThrough[lane] = portion.end;
      return { ...portion, lane };
    });
    previousLanes = nextLanes;
    weeks.push({ days: weekDays, segments });
  }
  return weeks;
}
