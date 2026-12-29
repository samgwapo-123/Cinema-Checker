import { Decimal } from "decimal.js";
const D = Decimal.clone({ precision: 40 });

export interface Pricing {
  price: number;
  sr_discount: number;
  pwd_discount: number;
}
export interface Movie extends Pricing {
  id: string;
  title: string;
  mall: string;
  cinema: string;
  format: string;
  checker: string;
  start_date: string;
  end_date: string | null;
  archived: boolean;
  version: number;
}
export interface Special {
  name: string;
  qty: number;
  price: number;
  included: boolean;
}
export interface Report extends Pricing {
  id: string;
  assignment_id: string;
  date: string;
  r: number;
  sr: number;
  pwd: number;
  adm: number;
  screens: number;
  admissions: number;
  gross: number;
  tax: number;
  net: number;
  version: number;
  official: number | null;
  use_official?: boolean;
  voided: boolean;
  verified: boolean;
  specials: Special[];
  path: string | null;
}

export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila" }).format(
    new Date(),
  );
// Calendar dates are ISO strings. Use UTC arithmetic after finding Manila today.
export function pendingReports(
  movie: Movie,
  rows: Report[],
  current = today(),
) {
  if (movie.archived || movie.start_date >= current) return null;
  const day = 86_400_000;
  const stop =
    movie.end_date && movie.end_date < current
      ? Date.parse(movie.end_date) + day
      : Date.parse(current);
  const start = Date.parse(movie.start_date);
  // Voiding keeps the record's identity, but reopens the reporting day.
  const recorded = new Set(
    rows
      .filter((r) => r.assignment_id === movie.id && r.verified && !r.voided)
      .map((r) => Date.parse(r.date))
      .filter((date) => date >= start && date < stop),
  );
  let next = start;
  while (recorded.has(next)) next += day;
  if (next >= stop) return null;
  return {
    date: new Date(next).toISOString().slice(0, 10),
    remaining: (stop - start) / day - recorded.size,
  };
}

export function cinemaLabel(value: string) {
  return "C" + value.trim().replace(/^(?:cinema|c)\s*(?=\d)/i, "");
}
export function shortDate(day: string) {
  const [y, m, d] = day.split("-");
  return [m, d, y.slice(-2)].join("/");
}
export const money = (n: Decimal.Value) =>
  new D(n).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ",");
export function split(value: Decimal.Value) {
  const gross = new D(value);
  const tax = gross.div(11);
  return { gross, tax, net: gross.minus(tax) };
}
export const discounted = (price: number, percent: number) =>
  new D(price).mul(new D(100).minus(percent)).div(100);
export const subtotal = (s: Special) => new D(s.price).mul(s.qty);
export function printedCount(
  row: Pick<Report, "r" | "sr" | "pwd" | "specials">,
) {
  return row.specials.reduce(
    (sum, item) => sum + item.qty,
    row.r + row.sr + row.pwd,
  );
}
// Printouts may count complimentary passes. TA is paid admissions only.
type TicketRows = Pick<Report, "r" | "sr" | "pwd" | "specials"> &
  Partial<Pricing>;
export function ticketCount(row: TicketRows) {
  return row.specials.reduce(
    (sum, s) => sum + (s.price > 0 ? s.qty : 0),
    row.r +
      (row.sr_discount === 100 ? 0 : row.sr) +
      (row.pwd_discount === 100 ? 0 : row.pwd),
  );
}
export function matchesAdmissions(
  row: TicketRows,
  printed: number | undefined,
) {
  return (
    printed === undefined ||
    printed === printedCount(row) ||
    printed === ticketCount(row)
  );
}
export function calculate(
  row: Pricing &
    Pick<Report, "r" | "sr" | "pwd" | "specials"> &
    Partial<Pick<Report, "official" | "use_official">>,
) {
  return row.use_official && row.official != null
    ? split(row.official)
    : ticketFigures(row);
}

export function ticketFigures(
  row: Pricing & Pick<Report, "r" | "sr" | "pwd" | "specials">,
) {
  const senior = discounted(row.price, row.sr_discount);
  const pwd = discounted(row.price, row.pwd_discount);
  const base = new D(row.price)
    .mul(row.r)
    .plus(senior.mul(row.sr))
    .plus(pwd.mul(row.pwd));
  return split(
    row.specials.reduce(
      (sum, s) => (s.included ? sum : sum.plus(subtotal(s))),
      base,
    ),
  );
}

export function cumulative(rows: Report[], id: string, date: string) {
  const selected = rows.filter(
    (r) => r.assignment_id === id && r.date <= date && r.verified && !r.voided,
  );
  const gross = selected.reduce(
    (sum, r) => sum.plus(calculate(r).gross),
    new D(0),
  );
  return {
    ...split(gross),
    admissions: selected.reduce((n, r) => n + ticketCount(r), 0),
  };
}

function specialTicketLines(specials: Special[]) {
  // Different unit prices matter for sales, but the closing lists counts by name.
  const categories = new Map<string, { name: string; qty: number }>();
  for (const { name, qty, price } of specials) {
    const label = name.trim().replace(/\s+/g, " ");
    if (!label || qty <= 0 || !(price > 0)) continue;
    const key = label.toLowerCase();
    const category = categories.get(key);
    if (category) category.qty += qty;
    else categories.set(key, { name: label, qty });
  }
  return Array.from(categories.values(), ({ name, qty }) => `${name}= ${qty}`);
}

// Recalculate the latest closing even when the just-verified day was earlier.
export function latestClosing(movie: Movie, entry: Report, rows: Report[]) {
  if (!entry.verified || entry.voided || entry.assignment_id !== movie.id)
    throw Error("Verify the record first.");
  const updated = [...rows.filter((r) => r.id !== entry.id), entry];
  const latest = updated.reduce(
    (last, r) =>
      r.assignment_id === movie.id &&
      r.verified &&
      !r.voided &&
      r.date > last.date
        ? r
        : last,
    entry,
  );
  return { row: latest, text: closing(movie, latest, updated) };
}

export function closing(movie: Movie, row: Report, rows: Report[]) {
  if (!row.verified || row.voided || row.assignment_id !== movie.id)
    throw Error("Verify the record first.");
  const daily = calculate(row);
  const total = cumulative(
    [...rows.filter((r) => r.id !== row.id), row],
    movie.id,
    row.date,
  );
  return [
    "CLOSING",
    shortDate(row.date),
    movie.mall,
    cinemaLabel(movie.cinema) + " " + movie.format,
    movie.title,
    "ADM= " + row.adm,
    "R= " + row.r,
    ...(row.sr_discount === 100 ? [] : ["SR= " + row.sr]),
    ...(row.pwd_discount === 100 ? [] : ["PWD= " + row.pwd]),
    ...specialTicketLines(row.specials),
    "G= " + money(daily.gross),
    "N= " + money(daily.net),
    "#SCREENS= " + row.screens,
    "TDG= " + money(total.gross),
    "TDN= " + money(total.net),
    "TA= " + total.admissions,
    "by: " + movie.checker,
  ].join("\n");
}

// Bound the search on mobile. Only standard tickets with one common
// discounted price have a single unknown (the number sold at a discount).
export function closestStandardGross(
  pricing: Pricing,
  admissions: number,
  guesses: string[],
) {
  if (
    pricing.sr_discount !== pricing.pwd_discount ||
    admissions < 1 ||
    admissions > 5000 ||
    !Number.isInteger(admissions) ||
    guesses.length < 2
  )
    return;
  const regular = new D(pricing.price).mul(100);
  const saving = regular.minus(
    discounted(pricing.price, pricing.sr_discount).mul(100),
  );
  const full = regular.mul(admissions);
  const matches = new Set<number>();
  for (let n = 0; n <= admissions; n++) {
    const cents = full.minus(saving.mul(n)).toFixed(0);
    if (
      guesses.every(
        (g) =>
          g.length === cents.length &&
          g.length >= 6 &&
          Math.abs(Number(g) - Number(cents)) <= Number(cents) * 0.01 &&
          [...g].filter((digit, i) => digit !== cents[i]).length <= 2,
      )
    )
      matches.add(Number(cents) / 100);
    if (matches.size > 1) return;
  }
  return matches.values().next().value;
}

// Rank observed quantities and price-derived alternatives by agreement
// with both columns. A tie is too weak to use for a ticket row.
export function rowQuantity(unit: Decimal, counts: string[], sales: string[]) {
  if (!unit.isPositive()) return;
  const cents = unit.mul(100);
  const options = new Set([
    ...counts.map(Number),
    ...sales.map((g) => Math.round(Number(g) / cents.toNumber())),
  ]);
  function differences(expected: string, observations: string[]) {
    return Math.min(
      4,
      ...observations
        .filter((s) => s.length === expected.length)
        .map((s) => [...s].filter((c, i) => c !== expected[i]).length),
    );
  }
  const ranked = [...options]
    .filter((q) => Number.isInteger(q) && q > 0 && q <= 5000)
    .map((q) => {
      const amount = cents.mul(q).toFixed(0);
      const cost = differences(amount, sales) + differences(String(q), counts);
      return { q, cost: sales.includes(amount) ? -1 : cost };
    })
    .sort((a, b) => a.cost - b.cost);
  if (
    ranked.length &&
    ranked[0].cost <= 3 &&
    ranked[0].cost !== ranked[1]?.cost
  )
    return ranked[0].q;
  if (
    counts.length >= 3 &&
    counts.every((c) => c === counts[0]) &&
    Number(counts[0]) > 0 &&
    Number(counts[0]) <= 5000 &&
    ranked[0]?.cost !== -1
  )
    return Number(counts[0]);
}

type StandardCounts = Pick<Report, "r" | "sr" | "pwd">;
// Allow one disputed count per screening, only with a unique correction
// actually seen by the scanner and supported by a printed subtotal.
export function reconcileShowing(
  pricing: Pricing,
  counts: StandardCounts,
  options: Record<keyof StandardCounts, string[]>,
  subtotals: { count: string; gross: string }[],
) {
  function supported(group: StandardCounts) {
    const row = { ...pricing, ...group, specials: [] };
    const count = String(printedCount(row)),
      gross = calculate(row).gross.mul(100).toFixed(0);
    return subtotals.some((v) => v.count === count || v.gross === gross);
  }
  if (supported(counts)) return counts;
  const matches: StandardCounts[] = [];
  for (const key of ["sr", "pwd", "r"] as const)
    for (const qty of new Set(options[key].map(Number))) {
      if (qty <= 0 || qty > 5000 || !Number.isInteger(qty)) continue;
      const candidate = { ...counts, [key]: qty };
      if (supported(candidate)) matches.push(candidate);
    }
  if (matches.length === 1) return matches[0];
}
