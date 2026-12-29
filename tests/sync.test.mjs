import test from "node:test";
import assert from "node:assert/strict";
import { layout, writeLayout } from "../src/sheetLayout.ts";
import { sheetsApi } from "../src/googleSheets.ts";

const movie = {
  id: "a",
  title: "Example",
  start_date: "2026-01-01",
  price: 300,
  sr_discount: 20,
  pwd_discount: 20,
  version: 1,
};
const day = {
  ...movie,
  id: "day",
  assignment_id: "a",
  date: movie.start_date,
  verified: true,
  screens: 2,
  r: 7,
  sr: 3,
  pwd: 1,
  specials: [],
};
const read = (rows) =>
  rows.map((row) =>
    row.values.map(
      ({ userEnteredValue: v }) =>
        v?.numberValue ?? v?.formulaValue ?? v?.stringValue ?? "",
    ),
  );
test("save, correct, void and restore patch only current inputs and sync metadata", () => {
  const grid = read(layout(movie, []).rowData);
  grid[10][2] = "= C5+C6+C7+C8";
  grid[15][1] = "Monitoring pass";
  grid[15][2] = 3;
  grid[12][2] = 90;
  for (const d of [
    day,
    { ...day, version: 2, r: 15 },
    { ...day, version: 3, voided: true },
    { ...day, version: 4 },
  ]) {
    const requests = writeLayout(45, layout(movie, [d], grid), true);
    for (const { updateCells: u } of requests) {
      assert.equal(u.fields, "userEnteredValue");
      const { rowIndex: r, columnIndex: c } = u.start;
      assert.ok(
        (r >= 4 && r <= 6 && c === 2) ||
          (r === 3 && c === 23) ||
          (r === 0 && c === 25),
      );
      const values = read(u.rows)[0];
      grid[r].splice(c, values.length, ...values);
    }
    assert.equal(grid[4][2], d.voided ? "" : d.r);
    assert.equal(grid[3][24], d.version);
    assert.equal(grid[10][2], "= C5+C6+C7+C8");
    assert.equal(grid[15][2], 3);
    assert.equal(grid[12][2], 90);
    assert.deepEqual(writeLayout(45, layout(movie, [d], grid), true), []);
  }
  assert.throws(() => layout(movie, [day], grid), /newer/);
});
test("diagnose access and API configuration separately without leaking Google errors", async (t) => {
  for (const [status, reason, expected] of [
    [403, "SERVICE_DISABLED", /Enable Google Sheets API/],
    [404, "notFound", /account that created/],
    [429, "quota", /Retrying/],
  ]) {
    const mock = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ error: { details: [{ reason }] } }, { status }),
    );
    await assert.rejects(sheetsApi("test").read("examplebook", [12]), expected);
    mock.mock.restore();
  }
});
