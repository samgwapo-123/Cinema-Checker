import test from "node:test";
import assert from "node:assert/strict";
import {
  reconcileShowing,
  rowQuantity,
  discounted,
  closing,
  calculate,
  cumulative,
  money,
  latestClosing,
} from "../src/domain.ts";
const movie = {
  id: "1",
  price: 299,
  sr_discount: 20,
  pwd_discount: 20,
  checker: "Psalm Racaza",
  title: "A Perfect Marriage",
  mall: "Ayala Center Cebu",
  cinema: "2",
  format: "2D",
};
const day = {
  ...movie,
  assignment_id: "1",
  date: "2026-12-25",
  r: 390,
  sr: 37,
  pwd: 14,
  specials: [],
  adm: 299,
  admissions: 441,
  screens: 4,
  verified: true,
};
test("exact workbook figures and closing", () => {
  assert.equal(money(calculate(day).tax), "11,709.93");
  assert.equal(
    closing(movie, day, []),
    `CLOSING
12/25/26
Ayala Center Cebu
C2 2D
A Perfect Marriage
ADM= 299
R= 390
SR= 37
PWD= 14
G= 128,809.20
N= 117,099.27
#SCREENS= 4
TDG= 128,809.20
TDN= 117,099.27
TA= 441
by: Psalm Racaza`,
  );
  assert.throws(() => closing(movie, { ...day, verified: false }, []));
});
test("closing lists only today's special ticket counts, excluding free passes", () => {
  const passes = {
    ...day,
    specials: [
      { name: "MMFF Monitoring Pass", qty: 3, price: 0, included: false },
      { name: "MTRCB Pass", qty: 1, price: 10, included: false },
      { name: "mtrcb pass", qty: 2, price: 0, included: true },
    ],
  };
  const report = closing(movie, passes, []);
  assert.match(report, /PWD= 14\nMTRCB Pass= 1\nG= 128,819.20/);
  assert.match(report, /TA= 442\n/);
  const next = { ...day, id: "2", date: "2026-12-26" };
  const standard = closing(movie, next, [passes]);
  assert.match(standard, /PWD= 14\nG= 128,809.20/);
  assert.doesNotMatch(standard, /Pass/);
  assert.match(standard, /TA= 883\n/);
});
test("replace old value, exclude other assignments, voids, future dates and drafts", () => {
  const rows = [
    day,
    ...[
      { assignment_id: "2" },
      { voided: true },
      { date: "2027-01-01" },
      { verified: false },
    ].map((o, i) => ({ ...day, id: "excluded-" + i, ...o })),
  ];
  assert.match(
    closing({ ...movie, price: 500 }, { ...day, r: 391 }, rows),
    /TDG= 129,108.20/,
  );
  const later = { ...day, date: "2026-12-26", id: "2" };
  assert.equal(
    money(cumulative([...rows, later], "1", later.date).net),
    "234,198.55",
  );
});
test("correcting day two updates day five without rewriting daily sales", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    ...day,
    id: String(i),
    date: "2026-12-" + (25 + i),
  }));
  const original = closing(movie, rows[4], rows);
  rows[1] = { ...rows[1], r: 391, admissions: 442 };
  const corrected = closing(movie, rows[4], rows);
  assert.equal(original.split("TDG=")[0], corrected.split("TDG=")[0]);
  assert.match(corrected, /TDG= 644,345.00\nTDN= 585,768.18\nTA= 2206/);
  assert.match(
    closing(movie, rows[0], rows),
    /TDG= 128,809.20\nTDN= 117,099.27\nTA= 441/,
  );
});
test("backfills and corrections refresh latest closing without changing daily lines", () => {
  const later = { ...day, id: "27", date: "2026-12-27", sr: 0, pwd: 0, r: 2 };
  const first = {
    ...later,
    id: "26",
    date: "2026-12-26",
    r: 1,
    specials: [{ name: "Guest", qty: 3, price: 0, included: false }],
  };
  const result = latestClosing(movie, first, [later]);
  assert.equal(result.row.id, "27");
  assert.doesNotMatch(result.text, /Guest/);
  assert.match(result.text, /TDG= 897.00\nTDN= 815.45\nTA= 3/);
  const rows = [
    later,
    first,
    { ...day, id: "28", date: "2026-12-28", voided: true },
  ];
  const updated = latestClosing(movie, { ...first, r: 2 }, rows);
  assert.match(updated.text, /TDG= 1,196.00\nTDN= 1,087.27\nTA= 4/);
  assert.match(closing(movie, first, rows), /TDG= 299.00\nTDN= 271.82\nTA= 1/);
});
test("retain fractional unit prices for independent discounts until display", () => {
  const row = {
    ...day,
    price: 100.01,
    sr_discount: 10,
    pwd_discount: 25,
    r: 0,
    sr: 3,
    pwd: 2,
  };
  assert.equal(calculate(row).gross.toString(), "420.042");
  assert.equal(money(calculate(row).gross), "420.04");
});
test("special prices never counted twice", () => {
  assert.equal(
    money(
      calculate({
        ...day,
        specials: [
          { qty: 3, price: 10, included: true },
          { qty: 2, price: 1.55, included: false },
        ],
      }).gross,
    ),
    "128,812.30",
  );
});

test("only reviewed gross changes daily and cumulative figures", () => {
  const row = { ...day, official: 110 };
  assert.equal(money(calculate(row).gross), "128,809.20");
  row.use_official = true;
  assert.equal(money(calculate(row).tax), "10.00");
  assert.equal(money(cumulative([row], "1", day.date).net), "100.00");
});

test("correct only a unique observed count that balances the showing", () => {
  const group = { r: 81, sr: 4, pwd: 3 },
    options = { r: ["61", "81"], sr: ["4"], pwd: ["3"] };
  assert.equal(rowQuantity(discounted(299, 20), ["7"], ["47845"]), 2);
  assert.deepEqual(reconcileShowing(movie, group, options, [{ count: "68" }]), {
    ...group,
    r: 61,
  });
  assert.equal(
    reconcileShowing(movie, group, options, [{ count: "68" }, { count: "88" }]),
    group,
  );
  assert.equal(
    reconcileShowing(movie, group, options, [{ count: "67" }]),
    undefined,
  );
  assert.equal(
    reconcileShowing(movie, group, { ...options, r: ["60", "61"] }, [
      { count: "68" },
      { count: "67" },
    ]),
    undefined,
  );
});

test("100 percent discounts exclude free categories while paid included sales count", () => {
  const report = closing(
    movie,
    {
      ...day,
      sr_discount: 100,
      pwd_discount: 100,
      specials: [{ name: "Guest", qty: 2, price: 5, included: true }],
    },
    [],
  );
  assert.doesNotMatch(report, /SR=|PWD=/);
  assert.match(report, /Guest= 2/);
  assert.match(report, /TA= 392/);
});
