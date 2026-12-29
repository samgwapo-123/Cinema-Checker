import { test } from "node:test";
import assert from "node:assert/strict";
import {
  linkTab,
  tabUrl,
  newTabs,
  reportLine,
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
const report = {
  id: "saved",
  assignment_id: "one",
  version: 2,
  date: "2026-12-25",
  r: 1,
  sr: 0,
  pwd: 2,
  screens: 1,
  admissions: 3,
  gross: 800,
  tax: 72.73,
  net: 727.27,
  specials: [{ name: "Pass", qty: 2, price: 0, included: false }],
};
test("duplicate titles have distinct tabs and report edits preserve version", () => {
  const tabs = {};
  const sheets = newTabs(
    [
      { title: "Same/A", id: "one" },
      { title: "Same:A", id: "two" },
    ],
    [report],
    new Set(),
    tabs,
  );
  assert.notEqual(tabs.one, tabs.two);
  assert.equal(sheets[1].properties.title, "Same A (2)");
  assert.equal(sheets[1].data[0].rowData.length, 1);
  const line = reportLine(report);
  line[1] = 4;
  assert.deepEqual(readDay([[], line], report.date, [report]), {
    ...report,
    r: 4,
  });
  assert.throws(() =>
    readDay([[], line], report.date, [{ ...report, version: 3 }]),
  );
  line[1] = "=12";
  assert.throws(() => readDay([[], line], report.date, [report]));
});
test("sync skips editable revisions already present and appends new movies", async (t) => {
  const calls = [];
  const links = {
    managed: true,
    book: "examplebook",
    tabs: { one: 1 },
    version: 1,
  };
  const header = newTabs(
    [{ title: "Film", id: "one" }],
    [],
    new Set(),
    {},
  )[0].data[0].rowData[0].values.map((v) => v.userEnteredValue.stringValue);
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    calls.push([url, JSON.parse(opt.body ?? "{}")]);
    return Response.json(
      url.includes("batchGet")
        ? {
            valueRanges: [
              {
                dataFilters: [{ gridRange: { sheetId: 1 } }],
                valueRange: { values: [header, reportLine(report)] },
              },
            ],
          }
        : { sheets: [{ properties: { title: "Film" } }] },
    );
  });
  const next = await sheetsApi("mock").sync(
    links,
    [{ id: "one" }, { id: "two", title: "Film" }],
    [report],
  );
  assert.equal(next.version, 2);
  assert.equal(
    calls.at(-1)[1].requests[0].addSheet.properties.title,
    "Film (2)",
  );
  assert.ok(!calls.at(-1)[1].requests.some((r) => r.appendCells));
});
