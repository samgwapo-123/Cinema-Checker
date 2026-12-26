import { cumulative } from "./domain.ts";
import type { Movie, Report } from "./domain.ts";

export const columns = [
  12.13, 13.88, 11.88, 17.25, 15.63, 15.88, 15, 16, 16, 13,
];
export const dayRows = [5, 13, 21, 29, 37, 45, 53];
export const counts = ["r", "sr", "pwd"] as const;
export type Quantities = Pick<Report, (typeof counts)[number]>;
export type Cell = {
  value?: string | number;
  formula?: string;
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

// Both renderers use Excel row numbers and formulas without the initial "=".
export function makeWeek(
  movie: Movie,
  reports: Report[],
  date: string,
  imported?: Partial<Quantities>,
) {
  const { day, dates } = weekOf(movie.start_date, date);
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
  dayRows.forEach((row, i) => {
    const report = reports.find(
      (r) =>
        r.assignment_id === movie.id &&
        r.verified &&
        !r.voided &&
        r.date === dates[i],
    );
    const pricing = report ?? movie;
    const entries = i === day && imported ? imported : report;
    const total = row + 6;
    for (const [j, title] of [
      "TA",
      "Gross",
      "Tax",
      "Net",
      "Date",
      "TDG",
      "TDN",
      "TA to date",
    ].entries())
      put("CDEFGHIJ"[j] + (row - 1), title, "center");
    put("G" + row, dates[i], i === day ? "heading" : "plain");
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
    put(
      "A" + (row + 3),
      ["1ST", "2nd", "3rd", "4th", "5th", "6th", "7th"][i] + " DAY",
      "day",
    );
    put("B" + (row + 4), "advance");
    const passes = report?.specials ?? [];
    put("B" + (row + 5), passes.length ? "special" : "mtrcb");
    if (passes.length) {
      put(
        "C" + (row + 5),
        passes.reduce((n, p) => n + p.qty, 0),
      );
      amounts(
        row + 5,
        passes
          .filter((p) => !p.included)
          .map((p) => p.qty + "*" + p.price)
          .join("+") || "0",
      );
      put("G" + (row + 5), "Verified TA");
    }
    put("B" + total, "TOTAL", "total");
    put(
      "C" + total,
      passes.length
        ? report?.admissions
        : "=SUM(C" + row + ":C" + (row + 2) + ")",
      "total",
    );
    amounts(
      total,
      "SUM(D" +
        row +
        ":D" +
        (row + 2) +
        ")" +
        (passes.length ? "+D" + (row + 5) : ""),
      "total",
    );
    put("H" + total, "=" + gross + "+D" + total, "total", true);
    put("I" + total, "=H" + total + "-H" + total + "/1.1*0.1", "total", true);
    put("J" + total, "=" + admissions + "+C" + total, "total");
    gross = "H" + total;
    admissions = "J" + total;
  });
  put("A63", "Gen. Total:", "summary");
  ["TA", "GROSS", "TAX", "NET"].forEach((label, i) =>
    put("CDEF"[i] + 63, label, "summary"),
  );
  ["REG", "SC", "PWD", "SPECIAL", "TOTAL"].forEach((label, i) => {
    const idx = [0, 1, 2, 5, 6][i];
    const sum = (column: string) =>
      "SUM(" + dayRows.map((row) => column + (row + idx)).join(",") + ")";
    put("B" + (64 + i), label, "summary");
    put("C" + (64 + i), "=" + sum("C"), "summary");
    amounts(64 + i, sum("D"), "summary");
  });
  return { cells, row: dayRows[day], dates };
}
