import { test } from "node:test";
import assert from "node:assert/strict";
import {
  linkTab,
  tabUrl,
  newTabs,
  readDay,
  sheetsApi,
} from "../src/googleSheets.ts";
const url = "https://docs.google.com/spreadsheets/d/abcdefghijklm/edit";
test("accept only Google tab links and isolate assignments in a single book", () => {
  const first = linkTab(null, "one", url + "?gid=0#gid=0");
  assert.equal(tabUrl(first.book, first.tabs.one), url + "#gid=0");
  assert.equal(linkTab(first, "two", url + "#gid=22").tabs.two, 22);
  for (const text of [
    url,
    url + "#gid=0",
    url.replace("google.com", "google.com.example.org") + "#gid=4",
    url.replace("abc", "def") + "#gid=1",
  ])
    assert.throws(() => linkTab(first, "two", text));
});
import { layout, writeLayout } from "../src/sheetLayout.ts";
const movie = {
  id: "one",
  title: "Same/A",
  start_date: "2026-12-25",
  price: 299,
  sr_discount: 20,
  pwd_discount: 20,
  version: 1,
};
const report = {
  ...movie,
  id: "saved",
  assignment_id: "one",
  version: 2,
  date: movie.start_date,
  r: 1,
  sr: 0,
  pwd: 2,
  screens: 1,
  verified: true,
  specials: [{ name: "Pass", qty: 2, price: 0, included: false }],
};
const lines = (data) =>
  data.map((row) =>
    row.values.map(
      ({ userEnteredValue: v }) =>
        v?.stringValue ?? v?.numberValue ?? v?.formulaValue ?? "",
    ),
  );
test("delete only queued managed tabs, preserving other tabs and retrying safely", async (t) => {
  const link = {
    book: "examplebook",
    tabs: { "delete:one": 42 },
    managed: true,
    layout_version: 3,
    version: 4,
  };
  let ids = [42, 17],
    batches = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("?fields="))
      return Response.json({
        sheets: ids.map((sheetId) => ({ properties: { sheetId } })),
      });
    if (url.endsWith("batchGetByDataFilter"))
      return Response.json({
        valueRanges: [
          {
            dataFilters: [{ gridRange: { sheetId: 42 } }],
            valueRange: { values: lines(layout(movie, []).rowData) },
          },
        ],
      });
    batches.push(JSON.parse(init.body).requests);
    return Response.json({});
  });
  const api = sheetsApi("simulation");
  await assert.rejects(api.sync({ ...link, managed: false }, [], []), /Manual/);
  await assert.rejects(api.sync(link, [movie], []), /Refresh/);
  await api.sync({ ...link, tabs: { one: 42 } }, [], []);
  assert.equal(batches.length, 0);
  const next = await api.sync(link, [], []);
  assert.deepEqual(next.tabs, {});
  assert.deepEqual(batches[0], [{ deleteSheet: { sheetId: 42 } }]);
  ids = [42];
  await api.sync(link, [], []);
  assert.deepEqual(batches[1], [
    { addSheet: { properties: {} } },
    { deleteSheet: { sheetId: 42 } },
  ]);
  ids = [17];
  assert.deepEqual((await api.sync(link, [], [])).tabs, {});
  assert.equal(batches.length, 2);
});
test("editable TOP GROSS week matches the reference and retains review versions", () => {
  const tabs = {};
  const sheets = newTabs(
    [movie, { ...movie, id: "two", title: "Same:A" }],
    [report],
    new Set(),
    tabs,
  );
  assert.notEqual(tabs.one, tabs.two);
  assert.equal(sheets[1].properties.title, "Same A (2)");
  const data = sheets[0].data[0].rowData;
  const values = lines(data);
  assert.equal(values[0][0], "TOP GROSS");
  assert.deepEqual(
    sheets[0].data[0].columnMetadata.slice(0, 6).map((c) => c.pixelSize),
    [96, 110, 94, 137, 124, 126],
  );
  assert.equal(data[7].values[0].userEnteredFormat.textFormat.fontSize, 16);
  assert.equal(sheets[0].data[0].rowMetadata[10].pixelSize, 30);
  assert.equal(values[66][1], "Pass");
  assert.equal(values[3][0], "");
  assert.equal(values[11][7], "Day 2 Total:");
  assert.equal(values[12][9], "=C5+C13");
  assert.equal(values[57][12], "=K58-L58");
  assert.equal(values[52][9], "=C5+C13+C21+C29+C37+C45+C53");
  const before = values.map((row) =>
    row.map((v, i) => (i >= 7 && i <= 12 ? "" : v)),
  );
  const ops = writeLayout(42, layout(movie, [report], before), true);
  assert.equal(ops.filter((op) => op.updateCells).length, 6);
  assert.ok(
    ops.every(
      (op) =>
        op.repeatCell?.fields.startsWith("userEnteredFormat.") ||
        op.updateCells.start.columnIndex === 7,
    ),
  );
  before[12][10] = "personal note";
  assert.deepEqual(writeLayout(42, layout(movie, [report], before), true), []);
  assert.deepEqual(data[62].values[5].userEnteredFormat.backgroundColor, {
    red: 234 / 255,
    green: 153 / 255,
    blue: 153 / 255,
  });
  const old = values.map((row) => [...row.slice(0, 6), ...row.slice(22)]);
  old[0][9] = "CC-week:legacy";
  for (let i = 3; i <= 51; i += 8) old[i][0] = old[i][6];
  const migrated = layout(movie, [report], old);
  assert.equal(migrated.carry.length, 7);
  assert.ok(migrated.archive.length);
  assert.equal(migrated.rowData.length, 71);
  assert.equal(values[7][0], "1ST DAY");
  assert.equal(values[55][0], "7th DAY");
  assert.equal(values[4][3], "=C1*C5");
  assert.equal(values[1][2], "=C1*0.8");
  assert.equal(values[63][3], "=C1*C64");
  assert.equal(values[64][3], "=C2*C65");
  assert.equal(values[18][2], "=SUM(C13:C18)");
  assert.equal(values[68][2], "=SUM(C64:C67)");
  const v2 = values.map((row) => row.slice());
  v2[0][25] = v2[0][25].replace("CC-week:3:", "CC-week:2:");
  const upgrade = layout(movie, [report], v2);
  assert.equal(upgrade.carry.length, 7);
  assert.equal(upgrade.carry[0].shift, 16);
  assert.equal(values[10][2], "=SUM(C5:C10)");
  assert.match(values[66][2], /SUMIF\(W8:W10/);
  assert.equal(values[68][1], "TOTAL");
  assert.equal(values[68][3], "=SUM(D64:D67)");
  assert.ok(data[62].values[5].userEnteredFormat.backgroundColor);
  assert.equal(
    data[7].values[0].userEnteredFormat.textFormat.foregroundColor.red,
    1,
  );
  assert.equal(sheets[0].protectedRanges, undefined);
  values[4][2] = 4;
  assert.deepEqual(readDay(values, report.date, [report]), { ...report, r: 4 });
  assert.throws(() =>
    readDay(values, report.date, [{ ...report, version: 3 }]),
  );
  values[4][2] = "=12";
  assert.throws(() => readDay(values, report.date, [report]));
  assert.equal(layout(movie, [report], values).rowData.length, 0);
});
test("later weeks keep local references, overflow tickets and unchanged drafts", () => {
  const next = {
    ...report,
    id: "later",
    date: "2027-01-01",
    specials: Array(4).fill(report.specials[0]),
  };
  const original = lines(layout(movie, [report, next]).rowData);
  const start = original.findIndex((l, i) => i > 0 && l[0] === "TOP GROSS");
  assert.equal(original[start + 4][3], "=C" + (start + 1) + "*C" + (start + 5));
  assert.equal(readDay(original, next.date, [report, next]).specials.length, 4);
  const block = layout(movie, [{ ...report, version: 3 }, next], original);
  assert.equal(block.carry.length, 6);
  const ops = writeLayout(12, block, true);
  assert.equal(ops[0].insertDimension.range.startIndex, 0);
  assert.ok(ops[2].copyPaste);
});
test("legacy tables stay below inserted weeks and new movies get formatted tabs", async (t) => {
  const calls = [];
  const links = {
    managed: true,
    book: "examplebook",
    tabs: { one: 1 },
    version: 1,
  };
  const header = [
    "Date (YYYY-MM-DD)",
    "Regular",
    "Senior",
    "PWD",
    "Screens",
    "Saved TA",
    "Saved gross",
    "Saved tax",
    "Saved net",
    "Status",
    "Report ID",
    "Version",
  ];
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    calls.push([url, JSON.parse(opt.body ?? "{}")]);
    return Response.json(
      url.includes("batchGet")
        ? {
            valueRanges: [
              {
                dataFilters: [{ gridRange: { sheetId: 1 } }],
                valueRange: { values: [header, [movie.start_date, 4, 2, 1]] },
              },
            ],
          }
        : { sheets: [{ properties: { title: "Same A" } }] },
    );
  });
  const next = await sheetsApi("mock").sync(
    links,
    [movie, { ...movie, id: "two" }],
    [report],
  );
  assert.equal(next.version, 2);
  assert.equal(next.layout_version, 3);
  const ops = calls.at(-1)[1].requests;
  assert.equal(
    ops.find((r) => r.addSheet).addSheet.properties.title,
    "Same A (2)",
  );
  assert.ok(ops.find((r) => r.insertDimension));
  const written = ops.find((r) => r.updateCells).updateCells.rows;
  assert.equal(lines(written)[0][0], "TOP GROSS");
  const hidden = ops.find(
    (r) =>
      r.updateDimensionProperties?.range.dimension === "ROWS" &&
      r.updateDimensionProperties.properties.hiddenByUser,
  ).updateDimensionProperties;
  assert.equal(hidden.range.startIndex, written.length);
  assert.equal(hidden.range.endIndex, written.length + 2);
  assert.equal(ops.filter((r) => r.updateCells).length, 2);
});
