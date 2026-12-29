import {
  calculate,
  matchesAdmissions,
  discounted,
  money,
  type Pricing,
  type Special,
} from "./domain.ts";

export type Reading = {
  date: string;
  screens: number;
  r: number;
  sr: number;
  pwd: number;
  specials: Special[];
  official: number | null;
  printedAdmissions?: number;
  warnings: string[];
  film?: string;
};
type Category = "r" | "sr" | "pwd";
type Detail = {
  key?: Category;
  name: string;
  price: number;
  qty: number;
  gross: number;
};
const cash = String.raw`(?:\d{1,3}[., ]\d{3}|\d+)[., ]\d{2}|\d{3,}`;
function amount(s: string) {
  return Number(s.replace(/\D/g, "")) / 100;
}
// REG is a prefix on discounted tickets too. Match whole category tokens
// so a pass such as "School Pass" cannot turn into a senior ticket.
export function category(name: string): Category | undefined {
  const label = name.trim().replace(/^REG(?:ULAR)?(?=S8?C|PWD)/i, "");
  if (/\bPWD(?:\d{1,3}%?)?\b/i.test(label)) return "pwd";
  if (/\b(?:S8?C|SR|SENIOR)(?:\d{1,3}%?)?\b/i.test(label)) return "sr";
  if (/^REG(?:ULAR)?$/i.test(label)) return "r";
}
function detail(line: string): Detail | undefined {
  const match = line.match(
    new RegExp(
      "^\\d{4}\\s+(.+?)\\s+(" + cash + ")\\s+(\\d+)\\s+(" + cash + ")(?:\\s|$)",
      "i",
    ),
  );
  if (!match) return;
  const [, label, unit, count, sales] = match;
  const name = label.replace(/^REG\s+/i, "").trim();
  return {
    key: category(label),
    name: /^Monitoring Pass$/i.test(name) ? "MMFF Monitoring Pass" : name,
    price: amount(unit),
    qty: Number(count),
    gross: amount(sales),
  };
}
export function parseReport(text: string, pricing: Pricing): Reading | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, " "));
  const dates = lines
    .map((l) => l.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))
    .filter(Boolean);
  const totals = lines.filter((l) => /\bDay Total\b/i.test(l));
  if (dates.length > 1 || totals.length > 1) return null;
  const date = dates[0];
  // Only the first amount belongs to gross. Never require tax or net.
  const day = totals[0]?.match(
    /^.*?\bDay Total\s+(\d+)\s+((?:\d{1,3}(?:[, ]\d{3})+|\d+)[.,]\d{2}|\d{3,})(?=\s|$)/i,
  );
  const grossOnly =
    !day &&
    totals[0]?.match(
      /\bDay Total\s+(?:[?—-]+\s+)?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?=\s|$)/i,
    );
  const rows: Detail[] = [],
    warnings: string[] = [],
    times = new Set<string>();
  let missing = false;
  for (const l of lines) {
    if (/\bDay Total\b/i.test(l)) break;
    const time = l.match(/^([01]\d|2[0-3])[:. ]?([0-5]\d)\s+(?=\d{4}\s)/);
    if (time) times.add(time[1] + ":" + time[2]);
    const line = l.slice(time?.[0].length ?? 0);
    if (!/^\d{4}\s+[A-Za-z]/.test(line)) continue;
    const item = detail(line);
    if (item) rows.push(item);
    else missing = true;
  }
  if (!day && !grossOnly && (!rows.length || !date)) return null;
  const result: Reading = {
    date: date ? [date[3], date[2], date[1]].join("-") : "",
    screens: times.size || NaN,
    r: 0,
    sr: 0,
    pwd: 0,
    specials: [],
    official: day ? amount(day[2]) : grossOnly ? amount(grossOnly[1]) : null,
    printedAdmissions: day ? Number(day[1]) : undefined,
    warnings,
    film: lines
      .find((l) => /\bAC Cinema\s+\d/i.test(l))
      ?.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, ""),
  };
  // Each standard category appears at most once in a showing. A missing
  // time separator must not make several showings look like one.
  if (
    ["r", "sr", "pwd"].some(
      (key) => rows.filter((row) => row.key === key).length > times.size,
    )
  )
    result.screens = NaN;
  if (!date || !day || missing || !result.screens)
    warnings.push(
      "Some details were unclear. Check the date, showings, ticket lines and day total.",
    );
  for (const item of rows) {
    if (item.key) {
      if (item.key !== "r") {
        const rate =
          item.key === "sr" ? pricing.sr_discount : pricing.pwd_discount;
        const printed = item.name.match(
          /\b(?:S8?C|SR|PWD|SENIOR)\s*(\d{1,3})%?$/i,
        );
        if (
          (printed && Number(printed[1]) !== rate) ||
          money(item.price) !== money(discounted(pricing.price, rate))
        ) {
          const warning =
            "Check the " +
            (item.key === "sr" ? "senior" : "PWD") +
            " price. The printout differs from the movie’s " +
            rate +
            "% discount.";
          if (!warnings.includes(warning)) warnings.push(warning);
        }
      }
      result[item.key] += item.qty;
      continue;
    }
    const found = result.specials.find(
      (s) =>
        s.name.toLowerCase() === item.name.toLowerCase() &&
        s.price === item.price,
    );
    if (found) found.qty += item.qty;
    else
      result.specials.push({
        name: item.name,
        price: item.price,
        qty: item.qty,
        included: false,
      });
    if (money(item.qty * item.price) !== money(item.gross))
      warnings.push(
        "Check the printed price and quantity for " + item.name + ".",
      );
  }
  // Only propose a correction if line sales, day admissions AND day gross agree.
  if (
    day &&
    rows.length &&
    !matchesAdmissions({ ...pricing, ...result }, result.printedAdmissions)
  ) {
    const difference = Number(day[1]) - rows.reduce((n, row) => n + row.qty, 0);
    if (difference) {
      const candidates = rows.filter((row) => {
        if (!row.key || row.qty + difference < 0) return false;
        const price =
          row.key === "r"
            ? pricing.price
            : discounted(
                pricing.price,
                row.key === "sr" ? pricing.sr_discount : pricing.pwd_discount,
              ).toNumber();
        return (
          money(price * (row.qty + difference)) === money(row.gross) &&
          money(
            calculate({
              ...pricing,
              ...result,
              [row.key]: result[row.key] + difference,
            }).gross,
          ) === money(amount(day[2]))
        );
      });
      const key = candidates.length === 1 ? candidates[0].key : undefined;
      if (key) {
        result[key] += difference;
        warnings.push(
          "Check " +
            key.toUpperCase() +
            ". One unclear count was recalculated from the row gross and day totals.",
        );
      } else
        warnings.push(
          "Ticket counts do not match the day total. Check for missing or misread rows.",
        );
    }
  }
  for (const key of ["r", "sr", "pwd"] as const)
    if (!rows.some((r) => r.key === key)) result[key] = NaN;
  return result;
}
