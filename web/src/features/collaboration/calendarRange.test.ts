import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarRange, defaultDate, moveTo } from "./calendarRange";
import type { Row } from "./CollectionData";
const row = (period?: string) => ({ period }) as Row;
test("calendário usa domingo e mantém dias civis ao mudar de ano e escala", () => {
  const week = calendarRange("2027-01-01", true);
  assert.equal(week.days[0], "2026-12-27");
  assert.equal(week.next, "2027-01-03");
  assert.equal(week.previous, "2026-12-20");
  assert.equal(calendarRange("2028-02-17", false).days.length, 29);
  for (const weekly of [true, false]) {
    assert.equal(calendarRange("1000-01-01", weekly).previous, undefined);
    assert.equal(calendarRange("9999-12-31", weekly).next, undefined);
  }
});
test("abertura prefere o período em andamento, inclusive se iniciou no mês anterior", () => {
  const today = "2026-03-20";
  assert.equal(
    defaultDate([row("2026-02-10/2026-03-22"), row("2026-03-19")], today),
    today,
  );
  assert.equal(
    defaultDate([row(), row("2025-01-01"), row("2026-04-16")], today),
    "2026-04-16",
  );
});
test("arrastar pelo meio preserva duração, pelas bordas ajusta só a data desejada", () => {
  const r = row("2028-02-28/2028-03-02");
  assert.equal(
    moveTo(r, "2028-02-29", "2028-03-01", "move"),
    "2028-02-29/2028-03-03",
  );
  assert.equal(
    moveTo(r, "2028-02-28", "2028-03-01", "start"),
    "2028-03-01/2028-03-02",
  );
  assert.equal(moveTo(r, "2028-03-02", "2028-02-28", "end"), "2028-02-28");
  assert.equal(moveTo(row(), "", "2028-03-02", "move"), "2028-03-02");
});
