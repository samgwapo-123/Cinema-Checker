import { calculate, discounted, ticketCount, type Pricing } from "./domain.ts";
import type { Reading } from "./printout.ts";

type Cell = { count: string; gross: string };
type Key = "r" | "sr" | "pwd";

// Only use this fallback for complete standard ticket groups. An unknown
// label, special pass or missing row must stay on the normal review path.
export function foldedReading(
  text: string,
  bands: Cell[][],
  pricing: Pricing,
): Reading | null {
  const dates = [...text.matchAll(/^\s*(\d{2})\/(\d{2})\/(\d{4})\s*$/gm)];
  if (dates.length !== 1 || bands.length < 6 || (bands.length - 2) % 4)
    return null;
  const keys: Key[] = [];
  for (const line of text.split("\n")) {
    const label = line.match(/\bREG\s+(.*)/i)?.[1];
    if (!label) continue;
    if (/^SC\s*\d/i.test(label)) keys.push("sr");
    else if (/^PWD\s*\d/i.test(label)) keys.push("pwd");
    else if (/^\d/.test(label)) keys.push("r");
    else return null;
  }
  const screens = (bands.length - 2) / 4;
  if (keys.length !== screens * 3) return null;
  const totals = { r: 0, sr: 0, pwd: 0, specials: [] };
  for (let i = 0; i < screens; i++) {
    const group = keys.slice(i * 3, i * 3 + 3);
    if (new Set(group).size !== 3) return null;
    let admissions = 0;
    for (const [j, key] of group.entries()) {
      const price = discounted(
        pricing.price,
        key === "r"
          ? 0
          : key === "sr"
            ? pricing.sr_discount
            : pricing.pwd_discount,
      );
      if (!price.isPositive()) return null;
      const candidates = new Set<number>();
      for (const { gross } of bands[i * 4 + j]) {
        if (!gross) continue;
        const qty = Math.round(Number(gross) / Number(price.mul(100)));
        if (
          Number.isSafeInteger(qty) &&
          qty > 0 &&
          price.mul(qty).mul(100).toFixed(0) === gross
        )
          candidates.add(qty);
      }
      // A blurred sale can still have a clear count. Require unanimous reads
      // and keep the independent screening and day checks below.
      const reads = bands[i * 4 + j];
      const count = Number(reads[0]?.count);
      if (
        !candidates.size &&
        Number.isSafeInteger(count) &&
        count > 0 &&
        reads.every((v) => v.count === String(count))
      )
        candidates.add(count);
      if (candidates.size !== 1) return null;
      const [qty] = candidates;
      totals[key] += qty;
      admissions += qty;
    }
    if (!bands[i * 4 + 3].some((v) => v.count === String(admissions)))
      return null;
  }
  const count = ticketCount(totals);
  const gross = calculate({ ...totals, ...pricing })
    .gross.mul(100)
    .toFixed(0);
  if (
    !bands.slice(-2).every((b) => b.some((v) => v.count === String(count))) ||
    !bands.at(-2)!.some((v) => v.gross === gross)
  )
    return null;
  const [, d, m, y] = dates[0];
  return {
    ...totals,
    date: [y, m, d].join("-"),
    screens,
    official: Number(gross) / 100,
    printedAdmissions: count,
    warnings: [
      "The paper was uneven. Counts were recovered from line sales and checked against showing admissions and day totals. Verify every figure, including net.",
    ],
  };
}
