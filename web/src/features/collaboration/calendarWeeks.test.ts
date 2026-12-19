import assert from "node:assert/strict";
import test from "node:test";
import type { Row } from "./CollectionData";
import { calendarWeeks } from "./calendarWeeks";

function item(id: string, period?: string, rank = 0): Row {
  return { id, name: id, period, status: "todo", rank, cells: {} };
}

const days = Array.from(
  { length: 14 },
  (_, index) => `2027-03-${String(index + 7).padStart(2, "0")}`,
);

test("posiciona datas civis de domingo a sábado com lacunas fora do período", () => {
  const day = item("Dia bissexto", "2028-02-29");
  const span = item("Virada de mês", "2028-02-28/2028-03-03");
  assert.deepEqual(calendarWeeks(["2028-02-29", "2028-03-01"], [day, span]), [
    {
      days: [null, null, "2028-02-29", "2028-03-01", null, null, null],
      segments: [
        {
          row: span,
          start: 2,
          end: 3,
          lane: 0,
          continuesBefore: true,
          continuesAfter: true,
        },
        {
          row: day,
          start: 2,
          end: 2,
          lane: 1,
          continuesBefore: false,
          continuesAfter: false,
        },
      ],
    },
  ]);
  assert.deepEqual(calendarWeeks([], [span]), []);
});

test("separa períodos por semana e mantém o trilho de uma continuação quando cabe", () => {
  const earlier = item("Primeiro", "2027-03-07/2027-03-13");
  const continuing = item("Continuação", "2027-03-08/2027-03-15");
  const next = item("Novo", "2027-03-14/2027-03-16");
  const [first, second] = calendarWeeks(days, [next, continuing, earlier]);

  assert.deepEqual(first.segments, [
    {
      row: earlier,
      start: 0,
      end: 6,
      lane: 0,
      continuesBefore: false,
      continuesAfter: false,
    },
    {
      row: continuing,
      start: 1,
      end: 6,
      lane: 1,
      continuesBefore: false,
      continuesAfter: true,
    },
  ]);
  assert.deepEqual(second.segments, [
    {
      row: next,
      start: 0,
      end: 2,
      lane: 0,
      continuesBefore: false,
      continuesAfter: false,
    },
    {
      row: continuing,
      start: 0,
      end: 1,
      lane: 1,
      continuesBefore: true,
      continuesAfter: false,
    },
  ]);
});

test("compacta os trilhos e preserva cada dia de todos os períodos visíveis", () => {
  const continuing = item("Continuação", "2027-03-12/2027-03-16");
  const rows = [
    item("Curto", "2027-03-07/2027-03-12"),
    item("Sobreposição", "2027-03-08/2027-03-12"),
    continuing,
    item("Pontual", "2027-03-17"),
    item("Sobreposto no mesmo dia", "2027-03-17", 1),
    item("Depois", "2027-03-18/2027-03-22"),
    item("Fora", "2027-03-25"),
    item("Sem data"),
  ];
  const weeks = calendarWeeks(days, rows);
  assert.deepEqual(weeks, calendarWeeks(days, [...rows].reverse()));
  assert.equal(
    weeks[0].segments.find(({ row }) => row === continuing)?.lane,
    2,
  );
  assert.equal(
    weeks[1].segments.find(({ row }) => row === continuing)?.lane,
    0,
  );
  for (const { days, segments } of weeks) {
    const peak = Math.max(
      ...days.map((day, column) => {
        assert.ok(day);
        const covering = segments.filter(
          ({ start, end }) => start <= column && column <= end,
        );
        const expected = rows.filter(({ period }) => {
          if (!period) return false;
          const [from, to = from] = period.split("/");
          return from <= day && day <= to;
        });
        assert.deepEqual(
          covering.map(({ row }) => row.id).sort(),
          expected.map(({ id }) => id).sort(),
        );
        assert.equal(
          new Set(covering.map(({ lane }) => lane)).size,
          covering.length,
        );
        return covering.length;
      }),
    );
    assert.ok(segments.every(({ lane }) => lane >= 0 && lane < peak));
  }
});
