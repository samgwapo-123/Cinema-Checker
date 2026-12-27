import test from "node:test";
import assert from "node:assert/strict";
import { foldedReading } from "../src/folded.ts";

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
