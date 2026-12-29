import {
  reconcileShowing,
  rowQuantity,
  closestStandardGross,
  calculate,
  discounted,
  printedCount,
  type Pricing,
} from "./domain.ts";
import { category, type Reading } from "./printout.ts";

type Cell = { count: string; gross: string };
type Key = "r" | "sr" | "pwd";

function reportDate(text: string) {
  const dates = [...text.matchAll(/^\s*(\d{2})\/(\d{2})\/(\d{4})\s*$/gm)];
  if (dates.length > 1) return;
  if (dates.length) {
    const [, d, m, y] = dates[0];
    return [y, m, d].join("-");
  }
  // The header uses month/day/year. Only recover a damaged date if both
  // printed endpoints describe exactly one day.
  const range = text.match(
    /\bFrom\b.*?\b(\d{1,2})\/(\d{2})\/?(\d{4})\b.*?\bUntil\b.*?\b(\d{1,2})\/(\d{2})\/?(\d{4})\b/i,
  );
  if (!range) return;
  const [, m, d, y, m2, d2, y2] = range;
  const start = [y, m.padStart(2, "0"), d].join("-");
  const end = [y2, m2.padStart(2, "0"), d2].join("-");
  if (
    Date.parse(end) - Date.parse(start) === 86400000 &&
    new Date(start).toISOString().startsWith(start)
  )
    return start;
}

function quantity(reads: Cell[], key: Key, pricing: Pricing) {
  const price = discounted(
    pricing.price,
    key === "r" ? 0 : key === "sr" ? pricing.sr_discount : pricing.pwd_discount,
  );
  if (!price.isPositive()) return;
  const candidates = new Set<number>();
  for (const { gross } of reads) {
    const qty = Math.round(Number(gross) / Number(price.mul(100)));
    if (
      Number.isSafeInteger(qty) &&
      qty > 0 &&
      price.mul(qty).mul(100).toFixed(0) === gross
    )
      candidates.add(qty);
  }
  if (candidates.size === 1) return [...candidates][0];
  const count = Number(reads[0]?.count);
  if (
    !candidates.size &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    reads.every((v) => v.count === String(count))
  )
    return count;
}

// A screening has one subtotal and only the ticket types sold. Match the
// printed counts independently before accepting a variable-length group.
export function foldedReading(
  text: string,
  bands: Cell[][],
  pricing: Pricing,
): Reading | null {
  const date = reportDate(text);
  if (
    !date ||
    bands.length < 4 ||
    bands.length > 100 ||
    (text.match(/\bDay Total\b/gi)?.length ?? 0) > 1
  )
    return null;
  const keys: Key[] = [];
  for (const line of text.split("\n")) {
    const label = line.match(/\b(?:REG|S8?C\d*|PWD\d*)\b.*/i)?.[0];
    if (!label) continue;
    const key =
      category(label) ?? (/^REG\s+\d+[.,%\s]/i.test(label) ? "r" : undefined);
    if (!key) return null;
    keys.push(key);
  }
  const screens = bands.length - 2 - keys.length;
  if (screens < 1 || screens > keys.length || keys.length > screens * 3)
    return null;
  const totals = { r: 0, sr: 0, pwd: 0, specials: [] };
  let index = 0;
  for (let i = 0; i < screens; i++) {
    const group = new Set<Key>();
    let admissions = 0;
    while (index < keys.length) {
      const key = keys[index];
      if (group.has(key)) return null;
      group.add(key);
      const qty = quantity(bands[index + i], key, pricing);
      if (!qty) return null;
      totals[key] += qty;
      admissions += qty;
      index++;
      const subtotal = bands[index + i];
      const remaining = keys.length - index;
      const groupsLeft = screens - i - 1;
      if (
        remaining >= groupsLeft &&
        remaining <= groupsLeft * 3 &&
        subtotal.some((v) => v.count === String(admissions))
      )
        break;
      if (index === keys.length) return null;
    }
    if (!admissions) return null;
  }
  if (index !== keys.length) return null;
  const count = printedCount(totals);
  const gross = calculate({ ...pricing, ...totals })
    .gross.mul(100)
    .toFixed(0);
  if (
    !bands.slice(-2).every((b) => b.some((v) => v.count === String(count))) ||
    !bands.at(-2)!.some((v) => v.gross === gross)
  )
    return null;
  return {
    ...totals,
    date,
    screens,
    official: Number(gross) / 100,
    printedAdmissions: count,
    warnings: [
      "Some text was unclear. Counts were checked against each screening and the day totals. Verify the date and all figures, including gross.",
    ],
  };
}

// When whole-line OCR loses the footer label, require an independent
// numeric pass and a unique price-compatible gross before suggesting it.
export function blurryTotal(
  text: string,
  bands: Cell[][],
  pricing: Pricing,
): Reading | null {
  const lines = text.split("\n").filter((l) => /\b[DB]ay\s+Tot/i.test(l));
  if (
    lines.length !== 1 ||
    /\bpass\b/i.test(text) ||
    (text.match(/^\s*\d{2}\/\d{2}\/\d{4}\s*$/gm)?.length ?? 0) > 1
  )
    return null;
  const footer = lines[0].match(
    /\bTot[a-z]*\s+\S+\s+((?:\d{1,3}[., ]\d{3}|\d+)[., ]\d{2})\b/i,
  );
  if (!footer) return null;
  const guess = footer[1].replace(/\D/g, "");
  const reads = bands.at(-2) ?? [];
  const candidates = new Set<number>();
  for (const { count, gross } of reads) {
    if (reads.filter((r) => r.gross === gross).length < 2) continue;
    const candidate = closestStandardGross(pricing, Number(count), [
      guess,
      gross,
    ]);
    if (candidate !== undefined) candidates.add(candidate);
  }
  if (candidates.size !== 1) return null;
  return {
    date: reportDate(text) ?? "",
    screens: NaN,
    r: NaN,
    sr: NaN,
    pwd: NaN,
    specials: [],
    official: [...candidates][0],
    warnings: [
      "Estimated gross from faint digits and standard ticket prices. Verify the gross and fill in missing counts.",
    ],
  };
}

// Use the repeated SC/PWD/regular layout only when category labels,
// screening subtotals and both day columns independently support it.
export function standardColumns(
  passes: string[][],
  bands: Cell[][],
  pricing: Pricing,
  draft: Reading,
): Reading | null {
  const screens = (bands.length - 2) / 4;
  if (
    screens < 2 ||
    !Number.isInteger(screens) ||
    passes.length !== bands.length ||
    !draft.official ||
    draft.specials.length
  )
    return null;
  const totals = { r: 0, sr: 0, pwd: 0, specials: [] };
  let senior = 0,
    pwd = 0,
    regular = 0;
  for (let i = 0; i < screens; i++) {
    const index = i * 4;
    const labels = passes
      .slice(index, index + 4)
      .map((p) => p[0].toUpperCase());
    if (
      labels[3] ||
      labels.some((l) => /PASS|GUEST|MONIT|FREE/.test(l)) ||
      labels[0].includes("PWD") ||
      labels[1].includes("SC") ||
      /SC|PWD/.test(labels[2])
    )
      return null;
    if (labels[0].includes("SC")) senior++;
    if (labels[1].includes("PWD")) pwd++;
    if (/REG$/.test(labels[2])) regular++;
    const group = { r: 0, sr: 0, pwd: 0 };
    const options: Record<Key, string[]> = { r: [], sr: [], pwd: [] };
    for (const [offset, key] of (["sr", "pwd", "r"] as const).entries()) {
      const row = index + offset;
      const counts = bands[row]
        .map((x) => x.count)
        .concat(passes[row][1].replace(/\D/g, ""));
      const sales = bands[row]
        .map((x) => x.gross)
        .concat(passes[row][2].replace(/\D/g, ""));
      const unit = discounted(
        pricing.price,
        key === "sr"
          ? pricing.sr_discount
          : key === "pwd"
            ? pricing.pwd_discount
            : 0,
      );
      const qty = rowQuantity(unit, counts, sales);
      options[key] = counts;
      if (!qty) return null;
      group[key] = qty;
    }
    const verified = reconcileShowing(pricing, group, options, [
      ...bands[index + 3],
      {
        count: passes[index + 3][1],
        gross: passes[index + 3][2].replace(/\D/g, ""),
      },
    ]);
    if (!verified) return null;
    for (const key of ["r", "sr", "pwd"] as const) totals[key] += verified[key];
  }
  if (Math.min(senior, pwd, regular) < Math.ceil(screens / 2)) return null;
  const count = printedCount(totals);
  if (
    !bands.at(-2)!.some((v) => v.count === String(count)) ||
    (draft.printedAdmissions !== undefined &&
      draft.printedAdmissions !== count) ||
    !calculate({ ...pricing, ...totals })
      .gross.toDecimalPlaces(2)
      .equals(draft.official)
  )
    return null;
  return {
    ...draft,
    ...totals,
    printedAdmissions: count,
    screens,
    warnings: [
      ...draft.warnings.filter((w) => w.includes("discount")),
      draft.date
        ? "Recovered counts match screening totals and day gross. Check the ticket categories."
        : "Counts match the screening totals and day gross. The date was unclear. Confirm the report date.",
    ],
  };
}
