import type { Movie, Report } from "./domain.ts";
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
export const widths = [111, 174, 96, 138, 125, 127, 100, 99, 100, 100];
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
    String(lines[index]?.[9]).startsWith(marker)
  );
}
function dayIndex(lines: Lines, date: string) {
  for (let i = 0; i < lines.length; i++) {
    if (!isWeek(lines, i)) continue;
    for (const n of dayRows)
      if (lines[i + n - 2]?.[0] === date) return i + n - 2;
  }
  return -1;
}
export function weeklyDay(lines: Lines, date: string, rows: Report[]) {
  const index = dayIndex(lines, date);
  if (index < 0) throw Error("Sync this week before reviewing the date.");
  const header = lines[index],
    existing = rows.find((r) => r.date === date);
  if (existing?.voided) throw Error("Restore this record in Records first.");
  if (
    (header[9] || "") !== (existing?.id ?? "") ||
    header[8] !== (existing?.version ?? 0)
  )
    throw Error("Sync the latest report version before reviewing this date.");
  const screens = header[7];
  if (
    typeof screens !== "number" ||
    !Number.isSafeInteger(screens) ||
    screens < 1
  )
    throw Error(
      "Enter a positive whole number of screens in H beside the date.",
    );
  function ticket(line: Value[], i: number) {
    const [price, label, count] = [line[6], line[1], line[2]];
    if (!count && !price && label === defaults[i] && count !== 0) return [];
    return [price, label, count, line[3] === "=0" ? "Yes" : "No"];
  }
  const extras = defaults.map((_, i) => ticket(lines[index + 4 + i] ?? [], i));
  for (let i = index + 8; i < lines.length && !isWeek(lines, i); i++) {
    if (lines[i]?.[7] === date) extras.push(ticket(lines[i], -1));
    if (lines[i]?.[0] === "Date (YYYY-MM-DD)") break;
  }
  return {
    ...existing,
    date,
    screens,
    ...readCounts([1, 2, 3].map((j) => lines[index + j]?.[2])),
    specials: readSpecials(extras),
  };
}

function formatCell(cell: Cell | undefined, r: number, c: number) {
  const total = dayRows.includes(r - 6);
  const day = c === 0 && dayRows.includes(r - 3);
  const value = cell?.value;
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
      ...(day
        ? { textFormat: { fontSize: 15, foregroundColor: { red: 1 } } }
        : (r === 1 && c === 0) || (c === 1 && (total || r === 69))
          ? { textFormat: { bold: true } }
          : {}),
      ...(total && c < 6 ? { borders: { bottom: { style: "SOLID" } } } : {}),
      ...(r >= 63 && r <= 69 && c < 6
        ? { backgroundColor: { red: 0.75, green: 0.89, blue: 0.95 } }
        : {}),
      ...(cell?.money
        ? { numberFormat: { type: "NUMBER", pattern: "#,##0.00" } }
        : {}),
      ...(cell?.style === "center" ? { horizontalAlignment: "CENTER" } : {}),
    },
  };
}
type Row = { values: ReturnType<typeof formatCell>[] };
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
  const last = lastRow(cells);
  const grid: Record<string, Cell> = {};
  function put(key: string, value: Value | undefined) {
    grid[key] = { value, style: "plain", money: false };
  }
  // The reference reserves A for red day labels. Move ticket prices to G,
  // and leave row 68 blank above the blue summary's total.
  const target = (r: number) => (r >= 68 ? r + 1 : r);
  for (const [key, cell] of Object.entries(cells)) {
    const r = Number(key.slice(1)),
      col = key[0];
    if (col > "F") continue;
    const shift = (match: string, letter: string, num: string) =>
      (letter === "A" ? "G" : letter) + (target(Number(num)) + offset);
    grid[(col === "A" && r >= 5 && r !== 63 ? "G" : col) + target(r)] = {
      ...cell,
      formula: cell.formula?.replace(/\b([A-F])(\d+)\b/g, shift),
    };
  }
  put("J1", stamp);
  if (movie.sr_discount === movie.pwd_discount) {
    delete grid.D2;
    for (const cell of Object.values(grid))
      if (cell.formula)
        cell.formula = cell.formula.replace(
          new RegExp("\\bE" + (offset + 2) + "\\b", "g"),
          "C" + (offset + 2),
        );
    delete grid.E2;
  }
  dayRows.forEach((n, i) => {
    const date = dates[i],
      report = reports.find((r) => r.date === date);
    put("A" + (n - 1), date);
    delete grid["B" + (n - 1)];
    put("A" + (n + 3), days[i]);
    put("G" + (n - 1), "Screens");
    put("H" + (n - 1), report?.voided ? undefined : report?.screens);
    put("I" + (n - 1), report?.version ?? 0);
    put("J" + (n - 1), report?.id);
    put("G" + (n + 2), "Unit price");
    for (let j = 0; j < 3; j++)
      if (!grid["B" + (n + 3 + j)]?.value) put("B" + (n + 3 + j), defaults[j]);
    if (report?.voided) put("B" + (n - 1), "VOID");
    if (report?.use_official && !report.voided)
      put("G" + (n + 6), "Official gross");
  });
  for (let r = 69; r <= last; r++) {
    const d = dayRows.findIndex(
      (n) => cells["A" + (n - 1)].value === cells["G" + r].value,
    );
    put("H" + (r + 1), dates[d]);
  }
  return Array.from({ length: last + 3 }, (_, i) => ({
    values: widths.map((_, c) =>
      formatCell(grid["ABCDEFGHIJ"[c] + (i + 1)], i + 1, c),
    ),
  }));
}

export function layout(movie: Movie, reports: Report[], lines: Lines = []) {
  const rowData: Row[] = [];
  const carry: { from: number; to: number }[] = [];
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
      JSON.stringify([
        first,
        movie.version,
        ...group.map((r) => [r.id, r.version]),
      ]);
    const prior = lines.findIndex(
      (l, i) => isWeek(lines, i) && lines[i + 3]?.[0] === first,
    );
    if (prior >= 0 && lines[prior][9] === stamp) continue;
    const offset = rowData.length;
    rowData.push(...weekRows(movie, group, first, stamp, offset));
    if (prior >= 0)
      dayRows.forEach((n, i) => {
        const from = prior + n - 2,
          to = offset + n - 2;
        const old = lines[from],
          next = group.find((r) => r.date === dates[i]);
        if (
          old?.[0] === dates[i] &&
          old[8] === (next?.version ?? 0) &&
          (old[9] || "") === (next?.id ?? "")
        )
          carry.push({ from, to });
      });
  }
  return { rowData, carry };
}

export function writeLayout(
  sheetId: number,
  block: ReturnType<typeof layout>,
  existing: boolean,
) {
  const { rowData, carry } = block;
  const count = rowData.length;
  if (!count) return [];
  const requests: unknown[] = [];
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
  for (const { from, to } of carry) {
    for (const [start, end, left, right] of [
      [0, 1, 7, 8],
      [1, 4, 2, 3],
      [4, 7, 1, 3],
      [4, 7, 6, 7],
    ]) {
      const range = (base: number) => ({
        sheetId,
        startRowIndex: base + start,
        endRowIndex: base + end,
        startColumnIndex: left,
        endColumnIndex: right,
      });
      requests.push({
        copyPaste: {
          source: range(from + count),
          destination: range(to),
          pasteType: "PASTE_NORMAL",
        },
      });
    }
  }
  return requests;
}
