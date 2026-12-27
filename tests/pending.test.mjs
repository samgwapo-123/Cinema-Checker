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

test("voiding Dec 26 reopens both missed dates until replaced or restored", () => {
  const rows = [report("2026-12-26")];
  const due = () => pendingReports(movie, rows, "2026-12-27");
  assert.deepEqual(due(), { date: "2026-12-25", remaining: 1 });
  rows[0].voided = true;
  assert.deepEqual(due(), { date: "2026-12-25", remaining: 2 });
  rows.push(report("2026-12-25"));
  assert.deepEqual(due(), { date: "2026-12-26", remaining: 1 });
  rows[0].voided = false;
  assert.equal(due(), null);
});

test("resume gaps, respecting assignment and end date", () => {
  const rows = [
    report("2026-12-27"),
    { ...report("2026-12-25"), voided: true },
    { ...report("2026-12-26"), assignment_id: "two" },
    { ...report("2026-12-26"), verified: false },
    report("2026-12-24"),
  ];
  assert.deepEqual(
    pendingReports({ ...movie, end_date: "2026-12-27" }, rows, "2027-01-02"),
    { date: "2026-12-25", remaining: 2 },
  );
  assert.equal(pendingReports({ ...movie, archived: true }, [], today), null);
  assert.equal(pendingReports(movie, [], movie.start_date), null);
  assert.equal(pendingReports(movie, [], "2026-12-24"), null);
  assert.deepEqual(pendingReports(movie, [], "2027-01-02"), {
    date: movie.start_date,
    remaining: 8,
  });
});
