import test from "node:test";
import assert from "node:assert/strict";
import { closing, calculate, cumulative, money } from "../src/domain.ts";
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
test("replace old value, exclude other assignments, voids, future dates and drafts", () => {
  const rows = [
    day,
    ...[
      { assignment_id: "2" },
      { voided: true },
      { date: "2027-01-01" },
      { verified: false },
    ].map((o) => ({ ...day, id: Math.random(), ...o })),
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
