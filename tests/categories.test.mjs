import test from "node:test";
import assert from "node:assert/strict";
import { parseReport } from "../src/printout.ts";
const pricing = { price: 299, sr_discount: 20, pwd_discount: 20 };

test("discount labels override REG, retaining the printed quantity and genuine passes", () => {
  for (const sc of [
    "SC",
    "sc",
    "REG SC20",
    "REG S8C20",
    "REGSC20",
    "REG SC 20%",
  ]) {
    for (const pwd of ["pwd", "PWD", "PWD20", "REG PWD20", "reg pwd"]) {
      const d = parseReport(
        `27/12/2026
1300 0072 ${sc} 239.20 5 1196.00
15 30 0073 ${pwd} 239.20 1 239.20
18:00 0177 REG 299.00 2 598.00
20.30 0186 REG School Pass 0.00 1 0.00
Day Total 9 2033.20 184.84 1848.36`,
        pricing,
      );
      assert.deepEqual([d.screens, d.r, d.sr, d.pwd], [4, 2, 5, 1]);
      assert.deepEqual(
        d.specials.map((s) => s.name),
        ["School Pass"],
      );
      assert.deepEqual(d.warnings, []);
    }
  }
});

test("flag a printed 20 percent discount that differs from saved prices", () => {
  const reading = parseReport("27/12/2026\n0072 REG SC20 239.20 5 1196.00", {
    ...pricing,
    sr_discount: 10,
  });
  assert.match(reading.warnings.join(" "), /senior price/);
});
