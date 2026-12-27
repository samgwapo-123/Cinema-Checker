import test from "node:test";
import assert from "node:assert/strict";
import { pendingReports } from "../src/domain.ts";

const movie = { id: "one", start_date: "2026-12-25" };
const report = (date) => ({ assignment_id: movie.id, date, verified: true });
const today = "2026-12-28";

test("ask for Dec 25, 26 and 27 in order, leaving today available separately", () => {
  const rows = [];
  for (const [date, remaining] of [
    ["2026-12-25", 3],
    ["2026-12-26", 2],
    ["2026-12-27", 1],
  ]) {
    assert.deepEqual(pendingReports(movie, rows, today), { date, remaining });
    rows.push(report(date));
  }
  assert.equal(pendingReports(movie, rows, today), null);
});

test("resume gaps, respecting assignment, end date and reserved voided dates", () => {
  const rows = [
    report("2026-12-27"),
    { ...report("2026-12-25"), voided: true },
    { ...report("2026-12-26"), assignment_id: "two" },
    { ...report("2026-12-26"), verified: false },
    report("2026-12-24"),
  ];
  assert.deepEqual(
    pendingReports({ ...movie, end_date: "2026-12-27" }, rows, "2027-01-02"),
    { date: "2026-12-26", remaining: 1 },
  );
  assert.equal(pendingReports({ ...movie, archived: true }, [], today), null);
  assert.equal(pendingReports(movie, [], movie.start_date), null);
  assert.equal(pendingReports(movie, [], "2026-12-24"), null);
  assert.deepEqual(pendingReports(movie, [], "2027-01-02"), {
    date: movie.start_date,
    remaining: 8,
  });
});
