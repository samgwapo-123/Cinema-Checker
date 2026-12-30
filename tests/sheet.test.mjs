import assert from "node:assert/strict";
import test from "node:test";
import {
  makeWeek,
  readCounts,
  readSpecials,
  dayRows,
} from "../src/workbook.ts";
import { exportWeek, importDays } from "../src/excel.ts";
import { strFromU8, unzipSync } from "fflate";
import * as XLSX from "xlsx";

const movie = {
  id: "one",
  price: 299,
  sr_discount: 20,
  pwd_discount: 20,
  start_date: "2026-12-25",
};
const record = {
  ...movie,
  assignment_id: movie.id,
  date: movie.start_date,
  r: 390,
  sr: 37,
  pwd: 14,
  specials: [],
  verified: true,
  admissions: 441,
};

test("Workbook starts empty and isolates movie, voids and date blocks", () => {
  const { cells, row } = makeWeek(
    movie,
    [
      { ...record, voided: true },
      { ...record, assignment_id: "two" },
    ],
    "2026-12-26",
  );
  assert.equal(row, 13);
  assert.equal(cells.C5.value, undefined);
  assert.equal(cells.C13.style, "input");
  assert.equal(cells.C13.value, undefined);
  assert.equal(cells.D5.formula, "C1*C5");
  assert.equal(cells.E11.formula, "D11/1.1*0.1");
  assert.equal(cells.C64.formula, "SUM(C5,C13,C21,C29,C37,C45,C53)");
});
test("Weekly view carries forward verified totals and keeps historical prices", () => {
  const { cells } = makeWeek({ ...movie, price: 300 }, [record], record.date);
  assert.equal(cells.D5.formula, "299*C5");
  assert.equal(cells.D13.formula, "C1*C13");
  const next = makeWeek(movie, [record], "2027-01-01");
  assert.equal(next.cells.G11.formula, "128809.2+D11");
  assert.equal(next.cells.I11.formula, "441+C11");
});
test("backfilling Dec 26 shifts Dec 27 to Day 2 in the grid and export", () => {
  const later = { ...record, date: "2026-12-27", r: 27 };
  const earlier = { ...record, date: "2026-12-26", r: 26 };
  const assignment = { ...movie, start_date: later.date };
  assert.equal(
    makeWeek(assignment, [later], later.date).cells.B4.value,
    "12/27/26",
  );
  const rows = [later, earlier, { ...record, voided: true }];
  const { cells, row } = makeWeek(assignment, rows, later.date);
  assert.equal(row, 13);
  assert.equal(cells.A4.value, "Day 1");
  assert.equal(cells.B4.value, "12/26/26");
  assert.equal(cells.B12.value, "12/27/26");
  assert.equal(cells.G19.formula, "G11+D19");
  assert.equal(cells.I19.formula, "I11+C19");
  assert.deepEqual(
    importDays(exportWeek(cells)).map((d) => [d.date, d.quantities.r]),
    [
      [earlier.date, 26],
      [later.date, 27],
    ],
  );
  assert.equal(
    makeWeek(assignment, rows, "2027-01-02").cells.A4.value,
    "Day 8",
  );
});
test("Counts require three explicit non-negative whole numbers", () => {
  assert.deepEqual(readCounts([0, 1, 2]), { r: 0, sr: 1, pwd: 2 });
  for (const n of [null, undefined, -1, 0.25, "123", NaN])
    assert.throws(() => readCounts([0, 0, n]));
});
test("Excel round trip keeps counts, pricing, formulas, styles and protection", () => {
  const { cells } = makeWeek(movie, [record], movie.start_date);
  const bytes = exportWeek(cells);
  const [first] = importDays(bytes);
  assert.deepEqual(first.quantities, { r: 390, sr: 37, pwd: 14 });
  assert.equal(first.date, movie.start_date);
  const sheet = XLSX.read(bytes, { type: "array", cellStyles: true }).Sheets[
    "TOP GROSS"
  ];
  assert.equal(sheet.D5.f, "C1*C5");
  assert.equal(sheet.W4.v, "2026-12-25");
  assert.equal(sheet.W12.v, "2026-12-26");
  assert.equal(sheet.A8.v, "1ST DAY");
  assert.equal(sheet.A56.v, "7th DAY");
  assert.equal(sheet["!cols"][22].hidden, true);
  assert.equal(sheet.G5, undefined);
  assert.equal(sheet.G7, undefined);
  assert.equal(sheet.C69.f, "SUM(C64:C67)");
  assert.equal(sheet.C1.v, 299);
  assert.equal(sheet.F69.z, "#,##0.00");
  assert.equal(sheet.A68.s.fgColor.rgb, "EA9999");
  assert.equal(sheet.H12.s.fgColor.rgb, "C1E4F5");
  assert.equal(sheet.M58.s.fgColor.rgb, "93C47D");
  assert.equal(sheet.J13.f, "C5+C13");
  assert.equal(sheet.K58.f, "SUM(K53:K55)");
  assert.equal(sheet.M58.z, "#,##0.00");
  const xml = unzipSync(bytes);
  assert.match(strFromU8(xml["xl/worksheets/sheet1.xml"]), /<sheetProtection/);
  assert.match(strFromU8(xml["xl/styles.xml"]), /locked="0"/);
});
test("Excel import rejects a formula in a count cell even when it has a cached value", () => {
  const { cells } = makeWeek(movie, [record], movie.start_date);
  cells.C5.formula = "2+2";
  assert.throws(() => importDays(exportWeek(cells)), /whole ticket count/);
});

test("all seven days count three extra rows and preserve free and paid tickets", () => {
  const specials = readSpecials([
    [null, "Monitoring Pass", 3],
    [10, "Guest", 2],
    [5.25, "Advance", 1, "Yes"],
  ]);
  const { cells } = makeWeek(movie, [{ ...record, specials }], record.date);
  for (const r of dayRows) {
    assert.ok(
      cells["C" + (r + 6)].formula.includes(
        `SUMIF(A${r + 3}:A${r + 5},">0",C${r + 3}:C${r + 5})`,
      ),
    );
    assert.equal(cells["D" + (r + 6)].formula, `SUM(D${r}:D${r + 5})`);
  }
  assert.equal(cells.A8.value, 0);
  assert.equal(cells.C8.value, 3);
  assert.equal(cells.G10, undefined);
  assert.equal(cells.D10.formula, "0");
  assert.equal(cells.B9.style, "input");
  assert.match(cells.D9.formula, /A9\*C9/);
  assert.deepEqual(importDays(exportWeek(cells))[0].specials, specials);
  const more = [...specials, ...specials];
  const overflow = makeWeek(
    movie,
    [{ ...record, specials: more }],
    record.date,
  ).cells;
  assert.ok(overflow.C11.formula.endsWith('SUMIF(A69:A71,">0",C69:C71)'));
  assert.equal(overflow.C67.formula, "C68-SUM(C64:C66)");
  assert.deepEqual(importDays(exportWeek(overflow))[0].specials, more);
  assert.throws(() => readSpecials([[10, "Guest", -1]]));
  assert.throws(() => readSpecials([[10, "Guest", 1, "unknown"]]));
});

test("weekly totals use the reviewed gross without changing ticket rows", () => {
  const { cells } = makeWeek(
    movie,
    [{ ...record, use_official: true, official: 110 }],
    record.date,
  );
  assert.equal(cells.D11.formula, "110");
  assert.equal(cells.D5.formula, "C1*C5");
  assert.equal(cells.F11.formula, "D11-E11");
  assert.equal(cells.G11.formula, "0+D11");
});
