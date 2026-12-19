import assert from "node:assert/strict";
import test from "node:test";
import { adjustPeriod, span } from "./timelinePeriod";

test("moving civil dates preserves inclusive length across leap days and year boundaries", () => {
  assert.equal(
    adjustPeriod("2028-02-28/2028-03-02", "move", 1),
    "2028-02-29/2028-03-03",
  );
  assert.equal(adjustPeriod("2026-12-31", "move", 1), "2027-01-01");
  assert.equal(
    adjustPeriod("2026-03-09/2026-03-12", "move", -3),
    "2026-03-06/2026-03-09",
  );
});
test("resizing a single day and crossing the opposite end keeps a valid period", () => {
  assert.equal(adjustPeriod("2026-12-31", "end", 3), "2026-12-31/2027-01-03");
  assert.equal(
    adjustPeriod("2026-12-31", "start", -1),
    "2026-12-30/2026-12-31",
  );
  assert.equal(
    adjustPeriod("2026-12-31/2027-01-03", "start", 34),
    "2027-01-03",
  );
  assert.equal(adjustPeriod("2026-12-31/2027-01-03", "end", -34), "2026-12-31");
});
test("timeline stays in civil range even at year 1000 and 9999", () => {
  assert.equal(
    adjustPeriod("1000-01-03/1000-01-04", "move", -80),
    "1000-01-01/1000-01-02",
  );
  assert.equal(
    adjustPeriod("9999-12-28/9999-12-29", "move", 20),
    "9999-12-30/9999-12-31",
  );
  assert.equal(adjustPeriod("9999-12-31", "end", 2), "9999-12-31");
  assert.equal(adjustPeriod("2027-02-20", "start", 0.75), "2027-02-20");
});
test("clipped spans retain the actual interval when rescheduled", () => {
  const from = Date.parse("2026-12-01");
  const long = "2026-11-21/2027-01-10";
  assert.deepEqual(span(long, from, 31), { start: 1, end: 32 });
  assert.equal(adjustPeriod(long, "move", 2), "2026-11-23/2027-01-12");
  assert.equal(span("2026-11-30", from, 31), null);
  assert.equal(span("2027-01-01", from, 31), null);
  assert.deepEqual(span("2026-12-31", from, 31), { start: 31, end: 32 });
});
