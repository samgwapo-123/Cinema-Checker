import { cumulative, shortDate, ticketFigures } from "./domain.ts";
import type { Movie, Report, Special } from "./domain.ts";

export const columns = [12.13, 25, 11.88, 17.25, 15.63, 15.88, 16, 16, 13];
export const dayRows = [5, 13, 21, 29, 37, 45, 53];
export const counts = ["r", "sr", "pwd"] as const;
export type Quantities = Pick<Report, (typeof counts)[number]>;
export type Inputs = Partial<Quantities> & { specials?: Special[] };
export type Cell = {
  value?: string | number;
  formula?: string;
  date?: string;
  style: "plain" | "heading" | "day" | "total" | "summary" | "input" | "center";
  money: boolean;
};
export type Grid = Record<string, Cell>;
const millis = 86400000;
export function weekOf(start: string, date: string) {
  const offset = (Date.parse(date) - Date.parse(start)) / millis;
  const day = ((offset % 7) + 7) % 7;
  return {
    day,
    firstDay: offset - day + 1,
    dates: dayRows.map((_, i) =>
      new Date(Date.parse(date) + (i - day) * millis)
        .toISOString()
        .slice(0, 10),
    ),
  };
}

export function readCounts(values: unknown[]): Quantities {
  if (
    values.length !== 3 ||
    values.some(
      (v) => typeof v !== "number" || !Number.isSafeInteger(v) || v < 0,
    )
  )
    throw Error(
      "Enter whole numbers for regular, SC and PWD. Enter 0 for no sales.",
    );
  return {
    r: Number(values[0]),
    sr: Number(values[1]),
    pwd: Number(values[2]),
  };
}

// Price is optional. A blank price is a free admission, never a missing ticket.
export function readSpecials(rows: unknown[][]): Special[] {
  const result: Special[] = [];
  for (const [unit, label, count, covered] of rows) {
    if ([unit, label, count].every((v) => v == null || v === "")) continue;
    const name = String(label ?? "").trim();
    const price = unit == null || unit === "" ? 0 : unit;
    if (
      !name ||
      name.startsWith("=") ||
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 1
    )
      throw Error(
        "Enter a name and positive whole quantity for each extra ticket, or clear its row.",
      );
    if (
      typeof price !== "number" ||
      price < 0 ||
      !Number.isFinite(price) ||
      Number(price.toFixed(2)) !== price
    )
      throw Error(
        "Use a non-negative price with up to two decimal places or leave it blank for free tickets.",
      );
    const flag = String(covered ?? "")
      .trim()
      .toLowerCase();
    if (!["", "yes", "no"].includes(flag))
      throw Error("In Already paid, enter Yes or leave blank.");
    result.push({ name, qty: count, price, included: flag === "yes" });
  }
  return result;
}

// Both renderers use Excel row numbers and formulas without the initial "=".
export function makeWeek(
  movie: Movie,
  reports: Report[],
  date: string,
  imported?: Inputs,
  anchor?: string,
) {
  const active = reports.filter(
    (r) => r.assignment_id === movie.id && r.verified && !r.voided,
  );
  // Preview an earlier entry in its eventual position before it is saved.
  const start = active.length
    ? active.reduce((first, r) => (r.date < first ? r.date : first), date)
    : date < movie.start_date
      ? date
      : movie.start_date;
  const { day, dates, firstDay } = weekOf(anchor ?? start, date);
  const cells: Grid = {};
  function put(
    ref: string,
    v: string | number | undefined,
    style: Cell["style"] = "plain",
    money = false,
  ) {
    cells[ref] = {
      ...(typeof v === "string" && v.startsWith("=")
        ? { formula: v.slice(1) }
        : { value: v }),
      style,
      money,
    };
  }
  function amounts(row: number, gross: string, style: Cell["style"] = "plain") {
    put("D" + row, "=" + gross, style, true);
    put("E" + row, "=D" + row + "/1.1*0.1", style, true);
    put("F" + row, "=D" + row + "-E" + row, style, true);
  }
  put("A1", "TOP GROSS", "heading");
  put("B1", "Price/ REG");
  put("C1", movie.price);
  put(
    "B2",
    movie.sr_discount === movie.pwd_discount ? "Price/ SC/PWD" : "Price/ SC",
  );
  put("C2", "=C1*(1-" + movie.sr_discount + "/100)");
  put("D2", "Price/ PWD");
  put("E2", "=C1*(1-" + movie.pwd_discount + "/100)");
  const past = cumulative(
    reports.filter((r) => r.date < dates[0]),
    movie.id,
    dates[0],
  );
  let gross = past.gross.toFixed();
  let admissions = String(past.admissions);
  let overflowRow = 69;
  dayRows.forEach((row, i) => {
    const report = active.find((r) => r.date === dates[i]);
    const label = "Day " + (firstDay + i);
    const pricing = report ?? movie;
    const entries = i === day && imported ? imported : report;
    const total = row + 6;
    for (const [j, title] of [
      "TA",
      "Gross",
      "Tax",
      "Net",
      "TDG",
      "TDN",
      "TA to date",
    ].entries())
      put("CDEFGHI"[j] + (row - 1), title, "center");
    const header = "B" + (row - 1);
    put(header, shortDate(dates[i]));
    cells[header].date = dates[i];
    const unitPrices = [
      pricing.price === movie.price ? "C1" : pricing.price.toString(),
      pricing.price === movie.price && pricing.sr_discount === movie.sr_discount
        ? "C2"
        : pricing.price + "*(1-" + pricing.sr_discount + "/100)",
      pricing.price === movie.price &&
      pricing.pwd_discount === movie.pwd_discount
        ? "E2"
        : pricing.price + "*(1-" + pricing.pwd_discount + "/100)",
    ];
    counts.forEach((key, j) => {
      put("B" + (row + j), ["regular", "sc", "pwd"][j]);
      put("C" + (row + j), entries?.[key], i === day ? "input" : "plain");
      amounts(row + j, unitPrices[j] + "*C" + (row + j));
    });
    put("A" + (row - 1), label, "day");
    put("A" + (row + 2), "Unit price", "heading");
    const passes =
      (i === day ? imported?.specials : undefined) ?? report?.specials ?? [];
    for (let offset = 0; offset < 3; offset++) {
      const n = row + 3 + offset,
        pass = passes[offset];
      const style = i === day ? "input" : "plain";
      put("A" + n, pass?.price, style, true);
      cells["B" + n] = { value: pass?.name, style, money: false };
      put("C" + n, pass?.qty, style);
      amounts(
        n,
        pass?.included ? "0" : `IF(OR(A${n}="",C${n}=""),0,A${n}*C${n})`,
      );
    }
    // The verification form still supports more than three categories.
    const more = passes.slice(3);
    const overflowStart = overflowRow;
    for (const pass of more) {
      const n = overflowRow++;
      put("A" + n, pass.price, "plain", true);
      cells["B" + n] = { value: pass.name, style: "plain", money: false };
      put("C" + n, pass.qty);
      amounts(n, pass.included ? "0" : "A" + n + "*C" + n);
      put("G" + n, label);
    }
    if (more.length) put("A" + total, "See row " + overflowStart, "heading");
    const sumDay = (col: string) =>
      "SUM(" +
      col +
      row +
      ":" +
      col +
      (total - 1) +
      (more.length
        ? "," + col + overflowStart + ":" + col + (overflowRow - 1)
        : "") +
      ")";
    put("B" + total, "TOTAL", "total");
    // Use unit prices, since a paid sale can already be included in gross.
    const paidExtras = (start: number, end: number) =>
      `SUMIF(A${start}:A${end},">0",C${start}:C${end})`;
    const paid = [
      ...unitPrices.map((price, j) => `IF(${price}>0,C${row + j},0)`),
      paidExtras(row + 3, row + 5),
    ];
    if (more.length) paid.push(paidExtras(overflowStart, overflowRow - 1));
    put("C" + total, "=" + paid.join("+"), "total");
    const official = report?.use_official ? report.official : null;
    amounts(
      total,
      official != null && report && !ticketFigures(report).gross.eq(official)
        ? String(official)
        : sumDay("D"),
      "total",
    );
    put("G" + total, "=" + gross + "+D" + total, "total", true);
    put("H" + total, "=G" + total + "-G" + total + "/1.1*0.1", "total", true);
    put("I" + total, "=" + admissions + "+C" + total, "total");
    gross = "G" + total;
    admissions = "I" + total;
  });
  put("A63", "Gen. Total:", "summary");
  ["TA", "GROSS", "TAX", "NET"].forEach((label, i) =>
    put("CDEF"[i] + 63, label, "summary"),
  );
  ["REG", "SC", "PWD", "SPECIAL", "TOTAL"].forEach((label, i) => {
    const idx = [0, 1, 2, 5, 6][i];
    const sum = (column: string) =>
      i === 3
        ? "SUM(" +
          dayRows
            .map((row) => column + (row + 3) + ":" + column + (row + 5))
            .join(",") +
          (overflowRow > 69
            ? "," + column + "69:" + column + (overflowRow - 1)
            : "") +
          ")"
        : "SUM(" + dayRows.map((row) => column + (row + idx)).join(",") + ")";
    put("B" + (64 + i), label, "summary");
    put(
      "C" + (64 + i),
      i === 3
        ? "=C68-SUM(C64:C66)"
        : i < 3
          ? "=SUM(" +
            dayRows
              .map((row, j) => {
                const p = active.find((r) => r.date === dates[j]) ?? movie;
                return (i === 1 && p.sr_discount === 100) ||
                  (i === 2 && p.pwd_discount === 100)
                  ? "0"
                  : "C" + (row + i);
              })
              .join(",") +
            ")"
          : "=" + sum("C"),
      "summary",
    );
    amounts(64 + i, sum("D"), "summary");
  });
  return { cells, row: dayRows[day], dates };
}

export function lastRow(grid: Grid) {
  let n = 68;
  while (grid["G" + (n + 1)]) n++;
  return n;
}
