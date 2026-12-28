import test from "node:test";
import assert from "node:assert/strict";
import { blurryTotal, foldedReading } from "../src/folded.ts";

test("recognize mixed and regular-only screenings even with damaged times and codes", () => {
  const pricing = { price: 100, sr_discount: 20, pwd_discount: 20 };
  const text =
    "From Friday 02/062026 06:00 Until Saturday 02/07/2026 06:00\n1000 0072 REG S8C20 80.00\n0177 REG 100.00\nmm ???? REG 100.00";
  const bands = [
    ["2", "16000"],
    ["4", "40000"],
    ["6", "56000"],
    ["5", "50000"],
    ["5", "50000"],
    ["11", "106000"],
    ["11", "106000"],
  ].map(([count, gross]) => [{ count, gross }]);
  const d = foldedReading(text, bands, pricing);
  assert.deepEqual(
    [d.date, d.screens, d.r, d.sr, d.pwd, d.specials],
    ["2026-02-06", 2, 9, 2, 0, []],
  );
  assert.equal(
    foldedReading(text.replace("02/07", "02/08"), bands, pricing),
    null,
  );
  assert.equal(
    foldedReading(text.replace("S8C20", "Monitoring Pass"), bands, pricing),
    null,
  );
});

test("folded ticket columns require a complete standard group and independent totals", () => {
  const pricing = { price: 100, sr_discount: 20, pwd_discount: 20 };
  const labels = "08/03/2026\nREG SC20\nREG PWD20\nREG 100.00";
  const bands = [
    ["2", "16000"],
    ["1", "8000"],
    ["8", "30000"],
    ["6", "54000"],
    ["6", "54000"],
    ["6", "54000"],
  ].map(([count, gross]) => [{ count, gross }]);
  const read = () => foldedReading(labels, bands, pricing);
  assert.equal(read().r, 3);
  assert.equal(read().official, 540);
  assert.equal(
    foldedReading(labels + "\nREG Monitoring Pass", bands, pricing),
    null,
  );
  assert.equal(foldedReading(labels + "\n09/03/2026", bands, pricing), null);
  for (const i of [3, 4, 5]) {
    bands[i][0].count = "5";
    assert.equal(read(), null);
    bands[i][0].count = "6";
  }
  bands[4][0].gross = "53000";
  assert.equal(read(), null);
});

test("a damaged footer only suggests a unique gross supported by multiple readings", () => {
  const pricing = { price: 299, sr_discount: 20, pwd_discount: 20 };
  const footer = "Day Tot ?? 128 439 20";
  const read = { count: "441", gross: "12849920" };
  const bands = [[read, read], []];
  const draft = blurryTotal(footer, bands, pricing);
  assert.equal(draft.official, 128809.2);
  assert.ok(Number.isNaN(draft.r));
  assert.equal(blurryTotal(footer, [[read], []], pricing), null);
  assert.equal(blurryTotal("Guest Pass\n" + footer, bands, pricing), null);
  assert.equal(
    blurryTotal(footer, bands, { ...pricing, pwd_discount: 15 }),
    null,
  );
});
