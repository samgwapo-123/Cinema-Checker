import type { Movie, Report } from "./domain.ts";
import { ticketFigures } from "./domain.ts";
import {
  makeWeek,
  dayRows,
  lastRow,
  weekOf,
  readCounts,
  readSpecials,
  type Cell,
} from "./workbook.ts";

type Value = string | number;
export type Lines = Value[][];
// Perfect Marriage, A1:M69. W:Z contain private-to-the-layout sync fields.
export const widths = [
  96,
  110,
  94,
  137,
  124,
  126,
  68,
  98,
  68,
  102,
  118,
  89,
  104,
  ...Array<number>(13).fill(68),
];
export const rowHeight = (r: number) =>
  dayRows.includes(r - 3)
    ? 27
    : ([30, 27, 29, 30, 29, 32, 29][dayRows.indexOf(r - 6)] ?? 21);
export function templateWeek(lines: Lines, i: number) {
  return /^CC-week:[23]:/.test(String(lines[i]?.[25]));
}
const dateAt = (line: Value[]) => line?.[22] || line?.[0];
const days = [
  "1ST DAY",
  "2nd DAY",
  "3rd DAY",
  "4th DAY",
  "5th DAY",
  "6th DAY",
  "7th DAY",
];
const marker = "CC-week:";
const defaults = ["", "advance", "mtrcb"];

export function isWeek(lines: Lines, index: number) {
  return (
    lines[index]?.[0] === "TOP GROSS" &&
    (templateWeek(lines, index) || String(lines[index]?.[9]).startsWith(marker))
  );
}
function dayIndex(lines: Lines, date: string) {
  for (let i = 0; i < lines.length; i++) {
    if (!isWeek(lines, i)) continue;
    for (const n of dayRows)
      if (dateAt(lines[i + n - 2]) === date) return i + n - 2;
  }
  return -1;
}
export function weeklyDay(lines: Lines, date: string, rows: Report[]) {
  const index = dayIndex(lines, date);
  if (index < 0) throw Error("Sync this week before reviewing the date.");
  const header = lines[index],
    existing = rows.find((r) => r.date === date);
  if (existing?.voided) throw Error("Restore this record in Records first.");
  const extra = header[22] === date ? 16 : 0;
  if (
    (header[9 + extra] || "") !== (existing?.id ?? "") ||
    header[8 + extra] !== (existing?.version ?? 0)
  )
    throw Error("Sync the latest report version before reviewing this date.");
  const screens = header[7 + extra];
  if (
    screens != null &&
    screens !== "" &&
    (typeof screens !== "number" ||
      !Number.isSafeInteger(screens) ||
      screens < 1)
  )
    throw Error("Enter a positive whole number of screens during review.");
  function ticket(line: Value[], i: number) {
    const [price, label, count] = [line[6 + extra], line[1], line[2]];
    if (!count && !price && label === defaults[i] && count !== 0) return [];
    return [price, label, count, line[3] === "=0" ? "Yes" : "No"];
  }
  const extras = defaults.map((_, i) => ticket(lines[index + 4 + i] ?? [], i));
  for (let i = index + 8; i < lines.length && !isWeek(lines, i); i++) {
    if (lines[i]?.[7 + extra] === date) extras.push(ticket(lines[i], -1));
    if (lines[i]?.[0] === "Date (YYYY-MM-DD)") break;
  }
  return {
    ...existing,
    date,
    ...(typeof screens === "number" ? { screens } : {}),
    ...readCounts([1, 2, 3].map((j) => lines[index + j]?.[2])),
    specials: readSpecials(extras),
  };
}

const pink = { red: 234 / 255, green: 153 / 255, blue: 153 / 255 };
export function summaryColor(r: number, c: number) {
  if (r >= 63 && r <= 69 && c < 6) return "EA9999";
  if (c >= 7 && c <= 12 && r >= 12 && r <= 58 && (r - 12) % 8 < 7)
    return (r - 12) % 8 < 5 ? "C1E4F5" : "93C47D";
}

// Use the same ticket classes as the reference, excluding monitoring passes.
export function runningTotals(offset: number, separatePwd: boolean) {
  const cells: Record<string, Cell> = {};
  for (const [i, n] of dayRows.entries()) {
    if (!i) continue;
    const first = n + offset,
      end = first + 5;
    function label(ref: string, value: string) {
      cells[ref] = { value, style: "plain", money: false };
    }
    function calc(col: string, row: number, formula: string) {
      cells[col + row] = { formula, style: "plain", money: col !== "J" };
    }
    label("H" + (n - 1), "Day " + (i + 1) + " Total:");
    for (const [j, h] of ["TA", "GROSS", "TAX", "NET"].entries()) {
      const key = "JKLM"[j] + (n - 1);
      label(key, h);
      cells[key].style = "center";
    }
    for (const [j, h] of ["REG", "SC", "PWD"].entries()) {
      const r = first + j;
      label("I" + (n + j), h);
      calc(
        "J",
        n + j,
        dayRows
          .slice(0, i + 1)
          .map((d) => "C" + (d + j + offset))
          .join("+"),
      );
      calc(
        "K",
        n + j,
        "J" +
          r +
          "*" +
          (j === 2 && separatePwd ? "E" : "C") +
          (offset + (j ? 2 : 1)),
      );
      calc("L", n + j, "K" + r + "/1.1*0.1");
      calc("M", n + j, "K" + r + "-L" + r);
    }
    label("H" + (n + 5), "Gen. Total:");
    label("I" + (n + 5), "TOTAL");
    for (const col of "JKL")
      calc(
        col,
        n + 5,
        "SUM(" +
          col +
          first +
          ":" +
          col +
          (first + (col === "J" ? 3 : 2)) +
          ")",
      );
    calc("M", n + 5, "K" + end + "-L" + end);
  }
  return cells;
}
function formatCell(cell: Cell | undefined, r: number, c: number) {
  const total = dayRows.includes(r - 6);
  const day = c === 0 && dayRows.includes(r - 3);
  const value = cell?.value;
  const color = summaryColor(r, c);
  return {
    ...(cell?.formula
      ? { userEnteredValue: { formulaValue: "=" + cell.formula } }
      : value != null
        ? {
            userEnteredValue:
              typeof value === "number"
                ? { numberValue: value }
                : { stringValue: value },
          }
        : {}),
    userEnteredFormat: {
      textFormat: {
        fontFamily: c === 2 && (r <= 2 || r === 67) ? "Arial" : "Aptos Narrow",
        fontSize: day ? 16 : 11,
        bold: (r === 1 && c === 0) || (c === 1 && (total || r === 69)),
        ...(day ? { foregroundColor: { red: 1 } } : {}),
      },
      verticalAlignment:
        c === 2 && dayRows.includes(r + 1) ? "MIDDLE" : "BOTTOM",
      ...(total && c < 6 ? { borders: { bottom: { style: "SOLID" } } } : {}),
      ...(color
        ? {
            backgroundColor:
              color === "EA9999"
                ? pink
                : color === "93C47D"
                  ? { red: 147 / 255, green: 196 / 255, blue: 125 / 255 }
                  : {
                      red: 193 / 255,
                      green: 228 / 255,
                      blue: 245 / 255,
                    },
          }
        : {}),
      ...(r === 67 && c === 2
        ? { numberFormat: { type: "NUMBER", pattern: "0;-0;;@" } }
        : cell?.money
          ? {
              numberFormat: {
                type: "NUMBER",
                pattern:
                  c < 6 &&
                  (r === 67 || dayRows.some((n) => r >= n + 3 && r <= n + 5))
                    ? "#,##0.00;-#,##0.00;;@"
                    : "#,##0.00",
              },
            }
          : {}),
      ...(cell?.style === "center" || (r === 63 && c >= 2 && c < 6)
        ? { horizontalAlignment: "CENTER" }
        : {}),
    },
  };
}
type Row = {
  values: (ReturnType<typeof formatCell> | Record<string, never>)[];
};
function weekRows(
  movie: Movie,
  reports: Report[],
  first: string,
  stamp: string,
  offset: number,
) {
  const { cells, dates } = makeWeek(
    movie,
    reports,
    first,
    undefined,
    movie.start_date,
  );
  const { grid, last } = weeklyGrid(cells, offset);
  const side = runningTotals(offset, !!grid.E2);
  grid.J1 = { value: stamp, style: "plain", money: false };
  dayRows.forEach((n, i) => {
    const report = reports.find((r) => r.date === dates[i]);
    for (const [col, value] of Object.entries({
      H: report?.voided ? undefined : report?.screens,
      I: report?.version ?? 0,
      J: report?.id,
    }))
      grid[col + (n - 1)] = { value, style: "plain", money: false };
  });
  return Array.from({ length: last + 3 }, (_, i) => ({
    values: widths.map((_, c) =>
      summaryColor(i + 1, c) && c >= 7
        ? formatCell(side["ABCDEFGHIJKLM"[c] + (i + 1)], i + 1, c)
        : c >= 6 && c < 22
          ? {}
          : formatCell(
              grid["ABCDEFGHIJ"[c >= 22 ? c - 16 : c] + (i + 1)],
              i + 1,
              c,
            ),
    ),
  }));
}

export function weeklyGrid(cells: Record<string, Cell>, offset = 0) {
  const dates = dayRows.map((n) => cells["B" + (n - 1)].date!);
  const last = lastRow(cells);
  const grid: Record<string, Cell> = {};
  function put(key: string, value: Value | undefined) {
    grid[key] = { value, style: "plain", money: false };
  }
  // The reference reserves A for red day labels. Move ticket prices to hidden W,
  // and leave row 68 blank above the summary's total.
  const target = (r: number) => (r >= 68 ? r + 1 : r);
  for (const [key, cell] of Object.entries(cells)) {
    const r = Number(key.slice(1)),
      col = key[0];
    if (col > "F") continue;
    const shift = (match: string, letter: string, num: string) =>
      (letter === "A" ? "W" : letter) + (target(Number(num)) + offset);
    grid[(col === "A" && r >= 5 && r !== 63 ? "G" : col) + target(r)] = {
      ...cell,
      formula: cell.formula?.replace(/\b([A-F])(\d+)\b/g, shift),
    };
  }
  if (cells.B2.value === "Price/ SC/PWD") {
    delete grid.D2;
    for (const cell of Object.values(grid))
      if (cell.formula)
        cell.formula = cell.formula.replace(
          new RegExp("\\bE" + (offset + 2) + "\\b", "g"),
          "C" + (offset + 2),
        );
    delete grid.E2;
  }
  for (const cell of [grid.C2, grid.E2]) {
    if (cell?.formula === `C${offset + 1}*(1-20/100)`)
      cell.formula = `C${offset + 1}*0.8`;
  }
  for (let i = 0; i < 3; i++) {
    const price =
      (i === 2 && grid.E2 ? "E" : "C") + (offset + (i === 0 ? 1 : 2));
    if (
      dayRows.every(
        (n) => grid["D" + (n + i)].formula === price + "*C" + (n + i + offset),
      )
    )
      grid["D" + (64 + i)].formula = price + "*C" + (64 + i + offset);
  }
  dayRows.forEach((n, i) => {
    const date = dates[i];
    delete grid["A" + (n - 1)];
    delete grid["B" + (n - 1)];
    put("A" + (n + 3), days[i]);
    grid["A" + (n + 3)].style = "day";
    put("G" + (n - 1), date);
    // Daily attendance includes passes. Weekly TA counts paid admissions.
    const sum = grid["C" + (n + 6)];
    sum.formula = "SUM(C" + (n + offset) + ":C" + (n + 5 + offset) + ")";
    delete grid["G" + (n + 2)];
    for (let j = 0; j < 3; j++)
      if (!grid["B" + (n + 3 + j)]?.value) put("B" + (n + 3 + j), defaults[j]);
  });
  for (let r = 69; r <= last; r++) {
    const d = dayRows.findIndex(
      (n) => cells["A" + (n - 1)].value === cells["G" + r].value,
    );
    put("H" + (r + 1), dates[d]);
  }
  const names = new Set<string>();
  const paid: string[] = [];
  for (const n of dayRows) {
    const extras = [n + 3, n + 4, n + 5];
    for (let r = 70; r <= last + 1; r++)
      if (grid["H" + r]?.value === grid["G" + (n - 1)].value) extras.push(r);
    for (const r of extras)
      if (grid["C" + r]?.value) names.add(String(grid["B" + r].value));
    const start = n + 3 + offset;
    paid.push(`SUMIF(W${start}:W${start + 2},">0",C${start}:C${start + 2})`);
    for (const r of extras.slice(3)) {
      paid.push(`IF(W${r + offset}>0,C${r + offset},0)`);
      grid["C" + (n + 6)].formula += "+C" + (r + offset);
    }
  }
  put("B67", names.size > 1 ? "SPECIAL" : [...names][0]);
  if (!names.size)
    grid.B67.formula = dayRows.reduceRight(
      (otherwise, n) =>
        `IF(C${n + 3 + offset}>0,B${n + 3 + offset},${otherwise})`,
      '""',
    );
  grid.C67.formula = paid.join("+");
  grid.C69.formula = `SUM(C${64 + offset}:C${67 + offset})`;
  if (dayRows.every((n) => grid["D" + (n + 6)].formula?.startsWith("SUM("))) {
    grid.D69.formula = `SUM(D${64 + offset}:D${67 + offset})`;
    grid.E69.formula = `SUM(E${64 + offset}:E${67 + offset})`;
  }
  return { grid, last };
}

type Edit = {
  rowIndex: number;
  columnIndex: number;
  values: {
    userEnteredValue?: { numberValue: number } | { stringValue: string };
  }[];
};

// Only patch input cells on a current week. In particular the original sheet
// has hand-written daily sums and monitoring passes that aren't in the ledger.
function patchWeek(
  lines: Lines,
  prior: number,
  movie: Movie,
  group: Report[],
  dates: string[],
  stamp: string,
): Edit[] | null {
  if (!String(lines[prior]?.[25]).startsWith("CC-week:3:")) return null;
  const oldStamp = JSON.parse(
    String(lines[prior][25]).slice("CC-week:3:".length),
  );
  if (oldStamp[1] > movie.version)
    throw Error("Refresh records before syncing older movie details.");
  if (oldStamp[1] !== movie.version) return null;
  const edits: Edit[] = [];
  const value = (v?: Value) =>
    v == null
      ? {}
      : {
          userEnteredValue:
            typeof v === "number" ? { numberValue: v } : { stringValue: v },
        };
  for (const [i, n] of dayRows.entries()) {
    const rowIndex = prior + n - 2;
    const header = lines[rowIndex];
    if (header?.[22] !== dates[i])
      throw Error("Restore the hidden weekly dates before syncing.");
    const saved = group.find((r) => r.date === dates[i]);
    if (
      (header[25] || "") === (saved?.id ?? "") &&
      header[24] === (saved?.version ?? 0)
    )
      continue;
    if (
      header[25] &&
      (!saved || saved.id !== header[25] || Number(header[24]) > saved.version)
    )
      throw Error("Refresh records before syncing a newer Sheets version.");
    const active = saved?.verified && !saved.voided ? saved : undefined;
    // A change in pricing, official override or ticket structure requires
    // new calculations. Preserve the previous block in the archive.
    if (
      active &&
      (active.price !== movie.price ||
        active.sr_discount !== movie.sr_discount ||
        active.pwd_discount !== movie.pwd_discount ||
        active.specials.length ||
        (active.use_official &&
          active.official != null &&
          !ticketFigures(active).gross.eq(active.official)))
    )
      return null;
    if (
      [4, 5, 6].some(
        (j) =>
          lines[rowIndex + j]?.[22] !== undefined &&
          lines[rowIndex + j][22] !== "",
      ) ||
      /^=\s*\d+(\.\d+)?\s*$/.test(String(lines[rowIndex + 7]?.[3])) ||
      (!active && [4, 5, 6].some((j) => lines[rowIndex + j]?.[2]))
    )
      return null;
    for (const [j, key] of (["r", "sr", "pwd"] as const).entries()) {
      const row = rowIndex + 1 + j;
      if (String(lines[row]?.[2]).startsWith("="))
        throw Error(
          "A ticket count contains a formula. Review it before syncing.",
        );
      edits.push({
        rowIndex: row,
        columnIndex: 2,
        values: [value(active?.[key])],
      });
    }
    edits.push({
      rowIndex,
      columnIndex: 23,
      values: [
        value(active?.screens),
        value(saved?.version ?? 0),
        value(saved?.id),
      ],
    });
  }
  edits.push({ rowIndex: prior, columnIndex: 25, values: [value(stamp)] });
  return edits;
}

export function layout(movie: Movie, reports: Report[], lines: Lines = []) {
  const upgrades: { prior: number; separatePwd: boolean }[] = [];
  const edits: Edit[] = [];
  const rowData: Row[] = [];
  const carry: { from: number; to: number; shift: number }[] = [];
  const heights: number[] = [];
  const archive: { start: number; end: number }[] = [];
  const weeks = new Set(
    (reports.length ? reports.map((r) => r.date) : [movie.start_date]).map(
      (date) => weekOf(movie.start_date, date).dates[0],
    ),
  );
  for (const first of [...weeks].sort().reverse()) {
    const dates = weekOf(movie.start_date, first).dates;
    const group = reports.filter((r) => dates.includes(r.date));
    const stamp =
      marker +
      "3:" +
      JSON.stringify([
        first,
        movie.version,
        ...group.map((r) => [r.id, r.version]),
      ]);
    const prior = lines.findIndex(
      (l, i) => isWeek(lines, i) && dateAt(lines[i + 3]) === first,
    );
    if (
      prior >= 0 &&
      String(lines[prior][25]).startsWith("CC-week:3:") &&
      dayRows
        .slice(1)
        .every((n) =>
          lines
            .slice(prior + n - 2, prior + n + 5)
            .every((row) =>
              row.slice(7, 13).every((v) => v == null || v === ""),
            ),
        )
    )
      upgrades.push({ prior, separatePwd: !!lines[prior + 1]?.[4] });
    if (prior >= 0 && lines[prior][25] === stamp) continue;
    if (prior >= 0) {
      const changes = patchWeek(lines, prior, movie, group, dates, stamp);
      if (changes) {
        edits.push(...changes);
        continue;
      }
    }
    const offset = rowData.length;
    rowData.push(...weekRows(movie, group, first, stamp, offset));
    for (let n = 1; n <= rowData.length - offset; n++)
      heights.push(rowHeight(n));
    if (prior >= 0 && templateWeek(lines, 0))
      archive.push({ start: prior, end: prior + 69 });
    if (prior >= 0)
      dayRows.forEach((n, i) => {
        const from = prior + n - 2,
          to = offset + n - 2;
        const shift = templateWeek(lines, prior) ? 16 : 0;
        const old = lines[from],
          next = group.find((r) => r.date === dates[i]);
        if (
          dateAt(old) === dates[i] &&
          old[8 + shift] === (next?.version ?? 0) &&
          (old[9 + shift] || "") === (next?.id ?? "")
        )
          carry.push({ from, to, shift });
      });
  }
  if (lines.length && !templateWeek(lines, 0))
    archive.push({ start: 0, end: lines.length });
  return { rowData, carry, heights, archive, edits, upgrades };
}

export function writeLayout(
  sheetId: number,
  block: ReturnType<typeof layout>,
  existing: boolean,
) {
  const { rowData, carry } = block;
  const count = rowData.length;
  const requests: unknown[] = block.edits.map(
    ({ rowIndex, columnIndex, values }) => ({
      updateCells: {
        start: { sheetId, rowIndex, columnIndex },
        rows: [{ values }],
        fields: "userEnteredValue",
      },
    }),
  );
  for (const { prior, separatePwd } of block.upgrades) {
    const side = runningTotals(prior, separatePwd);
    for (const n of dayRows.slice(1)) {
      requests.push({
        updateCells: {
          start: { sheetId, rowIndex: prior + n - 2, columnIndex: 7 },
          rows: Array.from({ length: 7 }, (_, j) => ({
            values: [..."HIJKLM"].map((col, k) =>
              formatCell(side[col + (n - 1 + j)], n - 1 + j, k + 7),
            ),
          })),
          fields: "userEnteredValue,userEnteredFormat",
        },
      });
    }
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: prior + 62,
          endRowIndex: prior + 69,
          startColumnIndex: 0,
          endColumnIndex: 6,
        },
        cell: {
          userEnteredFormat: { backgroundColorStyle: { rgbColor: pink } },
        },
        fields: "userEnteredFormat.backgroundColorStyle",
      },
    });
    for (const n of dayRows)
      requests.push({
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: prior + n - 2,
            endRowIndex: prior + n - 1,
            startColumnIndex: 2,
            endColumnIndex: 3,
          },
          cell: { userEnteredFormat: { verticalAlignment: "MIDDLE" } },
          fields: "userEnteredFormat.verticalAlignment",
        },
      });
  }
  if (!count) return requests;
  if (existing)
    requests.push({
      insertDimension: {
        range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: count },
        inheritFromBefore: false,
      },
    });
  requests.push({
    updateCells: {
      start: { sheetId, rowIndex: 0, columnIndex: 0 },
      rows: rowData,
      fields: "userEnteredValue,userEnteredFormat",
    },
  });
  for (const { from, to, shift } of carry) {
    for (const [start, end, left, right] of [
      [0, 1, 7, 8],
      [1, 4, 2, 3],
      [4, 7, 1, 3],
      [4, 7, 6, 7],
    ]) {
      const range = (base: number, delta: number) => ({
        sheetId,
        startRowIndex: base + start,
        endRowIndex: base + end,
        startColumnIndex: left + (left >= 6 ? delta : 0),
        endColumnIndex: right + (left >= 6 ? delta : 0),
      });
      requests.push({
        copyPaste: {
          source: range(from + count, shift),
          destination: range(to, 16),
          pasteType: "PASTE_NORMAL",
        },
      });
    }
  }
  function dimension(
    startIndex: number,
    endIndex: number,
    properties: { pixelSize: number } | { hiddenByUser: boolean },
  ) {
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex, endIndex },
        properties,
        fields: Object.keys(properties)[0],
      },
    });
  }
  dimension(0, count, { pixelSize: 21 });
  block.heights.forEach((pixelSize, i) => {
    if (pixelSize !== 21) dimension(i, i + 1, { pixelSize });
  });
  for (const { start, end } of block.archive)
    dimension(start + count, end + count, { hiddenByUser: true });
  return requests;
}
