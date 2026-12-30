import { test, expect } from "@playwright/test";
const live = process.env.CINEMA_LIVE === "1";

async function prepareMovie(page, fixedDate, google = false, legacy = false) {
  const movies = [],
    rows = [];
  let links = [];
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 500));
  });
  page.on("pageerror", (e) => errors.push(e.message));
  if (!live)
    await page.route("https://cinema.test/**", async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const body = req.postData() ? req.postDataJSON() : null;
      let json;
      if (path.endsWith("checker-auth")) {
        const payload = Buffer.from(
          JSON.stringify({
            exp: Math.floor((fixedDate?.getTime() ?? Date.now()) / 1000) + 3600,
            sub: "user",
          }),
        ).toString("base64url");
        json = {
          session: {
            access_token: "eyJhbGciOiJIUzI1NiJ9." + payload + ".dGVzdA",
            refresh_token: "test-refresh",
          },
        };
      } else if (path.endsWith("sheet-sync"))
        json = { configured: false, connected: false };
      else if (path.endsWith("/user")) json = { id: "user" };
      else if (path.endsWith("sheet_config"))
        json = google
          ? [{ client_id: "123-test.apps.googleusercontent.com" }]
          : [];
      else if (path.endsWith("sheet_links")) {
        if (body) links = [body];
        json = links;
      } else if (path.endsWith("movie_assignments")) {
        if (req.method() === "PATCH") {
          const id = new URL(req.url()).searchParams.get("id").slice(3);
          const movie = movies.find((m) => m.id === id);
          Object.assign(movie, body, { version: movie.version + 1 });
          json = { id };
        } else if (body) {
          movies.push({ ...body, version: 1 });
          if (legacy)
            links = [
              {
                managed: true,
                book: "legacyworkbook",
                tabs: { [body.id]: 42 },
                version: 1,
              },
            ];
          json = { id: body.id };
        } else json = movies;
      } else if (path.endsWith("delete_archived_movie_and_tab")) {
        const index = movies.findIndex(
          (m) =>
            m.id === body.movie_id &&
            m.archived &&
            m.version === body.expected_version,
        );
        expect(index).toBeGreaterThanOrEqual(0);
        expect(body.report_versions).toEqual({});
        movies.splice(index, 1);
        json = [];
      } else if (path.endsWith("daily_reports")) json = rows;
      else if (path.endsWith("save_report")) {
        const r = body.payload;
        if (r.version)
          rows.splice(
            rows.findIndex((x) => x.id === r.id),
            1,
          );
        rows.push({ ...r, version: r.version + 1, images: [] });
        json = r.id;
      } else throw Error(path);
      await route.fulfill({ json });
    });
  const button = (name) => page.getByRole("button", { name });
  const fill = (label, v) => page.getByLabel(label).fill(v);
  await page.setViewportSize({ width: 375, height: 812 });
  if (fixedDate) await page.clock.setFixedTime(fixedDate);
  await page.goto("/");
  await fill("Username", live ? process.env.QA_A : "test_checker");
  await page
    .getByLabel("Password", { exact: true })
    .fill(live ? process.env.QA_PASS_A : "test-password");
  await button("Log In").click();
  await button("Add Movie").click();
  for (const [label, v] of [
    ["Movie Name", "QA screening"],
    ["Mall", "Test cinema"],
    ["Cinema Number", "2"],
    ["Checker Name", "QA Checker"],
    ["Regular Ticket Price", "300"],
    ["Start Date", "2026-12-25"],
  ])
    await fill(label, v);
  await button("Create Movie").click();
  return { button, fill, rows, errors };
}

test("prompt for Dec 25 through 27, resume after a break and stop before today", async ({
  page,
}) => {
  test.skip(live, "Fixed calendar and simulated saves");
  const { button, fill, rows, errors } = await prepareMovie(
    page,
    new Date("2026-12-27T17:00:00Z"),
  );
  const prompt = page.getByRole("dialog", { name: /Add the report for/ });
  await expect(prompt).toContainText("3 days left");
  await expect(page.locator("dialog:modal")).toBeVisible();
  await expect(
    prompt.getByRole("button", { name: "Scan Printout" }),
  ).toBeFocused();
  await page.screenshot({ path: "test-results/reminder.png" });
  await button("Scan Printout").click();
  await expect(page.getByText("Printout for December 25, 2026")).toBeVisible();
  await button("Back").click();
  await expect(prompt).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(prompt).toHaveCount(0);
  await button("Home").click();
  await button("QA screening").click();
  await button("Do this later").click();
  await expect(prompt).toHaveCount(0);
  await button("Home").click();
  await button("QA screening").click();
  for (const day of [25, 26, 27]) {
    await expect(prompt).toContainText(`December ${day}, 2026`);
    await prompt.getByRole("button", { name: "Manual Entry" }).click();
    await expect(page.getByLabel("Report date")).toHaveValue(`2026-12-${day}`);
    await fill("Screens", "4");
    await fill("Regular (R)", "2");
    await fill("Senior (SR)", "0");
    await fill("PWD", "0");
    await page.getByText(/I verified/).click();
    await button("Save & Copy").click();
    await expect(page.locator("aside[role=status]")).toContainText(
      "Saved and copied",
    );
    if (day === 25) {
      await page.reload();
      await button("QA screening").click();
    }
  }
  await expect(prompt).toHaveCount(0);
  await expect(page.locator("pre")).toContainText("TA= 6");
  expect(rows.map((r) => r.date)).toEqual([
    "2026-12-25",
    "2026-12-26",
    "2026-12-27",
  ]);
  expect(errors).toEqual([]);
});

test("phone entry, reload, correct from records and add special tickets", async ({
  page,
}) => {
  const { button, fill, rows, errors } = await prepareMovie(page);
  async function dismissReminder() {
    await expect(page.locator("small[role=status]")).toHaveCount(0);
    if (await button("Do this later").isVisible())
      await button("Do this later").click();
  }
  await button("Manual Entry").click();
  for (const [label, v] of [
    ["Report date", "2026-12-25"],
    ["Screens", "4"],
    ["Regular (R)", "10"],
    ["Senior (SR)", "2"],
    ["PWD", "1"],
    ["Official gross", "3720"],
  ])
    await fill(label, v);
  await page.getByRole("checkbox").check();
  await expect(page.locator("pre")).toContainText("TDN= 3,381.82");
  await button("Save & Copy").click();
  await expect(page.locator("aside[role=status]")).toContainText(
    "Saved and copied",
    {
      timeout: 30000,
    },
  );
  await dismissReminder();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "TA= 13",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.reload();
  await button(/^Records$/).click();
  await button(/^Edit$/).click();
  await fill("Regular (R)", "11");
  await expect(page.getByText(/Gross differs/)).toBeVisible();
  await page.getByText(/Gross differs/).click();
  await page.getByText(/I verified/).click();
  await button("Save & Copy").click();
  await expect(page.locator("aside[role=status]")).toContainText(
    "Saved and copied",
    {
      timeout: 30000,
    },
  );
  await dismissReminder();
  await expect(page.locator("pre")).toContainText("TDG= 4,020.00");
  if (!live) expect(rows).toHaveLength(1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await button("Home").click();
  await expect(button("Open Excel")).toHaveCount(0);
  await button("QA screening").click();
  await dismissReminder();
  await button(/^Records$/).click();
  await button(/^Edit$/).click();
  await fill("Regular (R)", "12");
  await button(/Add Special Ticket/i).click();
  await fill("Category", "Guest");
  await fill("Quantity", "3");
  await page.getByText(/Gross differs/).click();
  await page.getByText(/I verified/).click();
  await button("Save & Copy").click();
  await expect(page.getByRole("status")).toContainText("Saved and copied", {
    timeout: 30000,
  });
  await expect(page.locator("pre")).toContainText("TDG= 4,320.00");
  await expect(page.locator("pre")).toContainText("TA= 15");
  await expect(page.locator("pre")).not.toContainText("Guest=");
  if (live) {
    await page.reload();
    await button(/^Records$/).click();
    await expect(button("Edit")).toHaveCount(1, { timeout: 20000 });
    await expect(page.getByText(/4,320.00 gross/)).toBeVisible();
  } else {
    expect(rows).toHaveLength(1);
    await button("Home").click();
    await button("QA screening").click();
    await button("Manual Entry").click();
    await fill("Report date", "2026-12-24");
    await fill("Screens", "4");
    await fill("Regular (R)", "1");
    await fill("Senior (SR)", "0");
    await fill("PWD", "0");
    await page.getByText(/I verified/).click();
    await expect(page.getByText(/latest closing for/)).toBeVisible();
    await button("Save & Copy").click();
    await expect(page.locator("aside[role=status]")).toContainText(
      "Saved and copied",
    );
    await dismissReminder();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("12/25/26");
    expect(copied.replaceAll("\r\n", "\n")).toContain(
      "TDG= 4,620.00\nTDN= 4,200.00\nTA= 16",
    );
    await page.getByLabel("Reporting date").selectOption(rows[1].id);
    await expect(page.locator("pre")).toContainText("TA= 1");
    await expect(page.locator("pre")).not.toContainText("Guest");
  }
  expect(errors).toEqual([]);
});
test("Dec 27: void a misdated report, backfill both days and reuse its version", async ({
  page,
}) => {
  test.skip(live, "Simulated saves only");
  const { button, fill, rows } = await prepareMovie(
    page,
    new Date("2026-12-27T04:00:00Z"),
  );
  const prompt = page.getByRole("dialog", { name: /Add the report/ });
  async function enter(day, qty, replace = false) {
    await prompt.getByRole("button", { name: "Manual Entry" }).click();
    await fill("Report date", "2026-12-" + day);
    await fill("Screens", "4");
    await fill("Regular (R)", qty);
    await fill("Senior (SR)", "0");
    await fill("PWD", "0");
    if (replace) await button("Review replacement").click();
    await page.getByText(/I verified/).click();
    await button("Save & Copy").click();
    await expect(page.locator("aside[role=status]")).toContainText(
      "Saved and copied",
    );
  }
  await enter(26, "10");
  const original = rows[0].id;
  await expect(prompt).toContainText("1 day left");
  await button("Do this later").click();
  await button(/^Records$/).click();
  page.once("dialog", (d) => d.accept());
  await button(/^Void$/).click();
  await expect(page.getByText("Record voided.")).toBeVisible();
  await button("Home").click();
  await button("QA screening").click();
  await expect(prompt).toContainText("2 days left");
  await expect(prompt).toContainText("December 25");
  await enter(25, "3");
  await expect(prompt).toContainText("December 26");
  await enter(26, "4", true);
  await expect(prompt).toHaveCount(0);
  await expect(page.locator("pre")).toContainText("TA= 7");
  expect(rows).toHaveLength(2);
  expect(rows.find((r) => r.id === original)).toMatchObject({
    version: 3,
    voided: false,
    r: 4,
  });
});

test("only archived movies can be deleted, with confirmation", async ({
  page,
}) => {
  test.skip(live, "Simulated accounts only");
  const { button } = await prepareMovie(page, new Date("2026-12-25T01:00:00Z"));
  await button("Home").click();
  const remove = button("Delete movie");
  await expect(remove).toHaveCount(0);
  await button(/^Archive$/).click();
  await button(/^Archived/).click();
  await expect(remove).toBeEnabled();
  await page.context().setOffline(true);
  await expect(remove).toBeDisabled();
  await page.context().setOffline(false);
  await expect(remove).toBeEnabled();
  page.once("dialog", async (d) => {
    expect(d.message()).toContain("QA screening");
    expect(d.message()).toContain("Google Sheets tab");
    await d.dismiss();
  });
  await remove.click();
  await expect(remove).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await remove.click();
  await expect(page.getByText("No archived movies yet.")).toBeVisible();
  await page.goBack();
  await expect(button("Add Movie")).toBeVisible();
  await page.reload();
  await button(/^Archived/).click();
  await expect(page.getByText("No archived movies yet.")).toBeVisible();
});

test("manual link opens the saved movie tab directly after reload", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated accounts only");
  const { button } = await prepareMovie(page, new Date("2026-12-25T01:00:00Z"));
  const url =
    "https://docs.google.com/spreadsheets/d/abcdefghijklm/edit#gid=42";
  await context.route("https://docs.google.com/**", (r) =>
    r.fulfill({ body: "Google Sheets" }),
  );
  await button("Open Excel").click();
  await page.getByLabel("Google Sheets tab URL").fill(url);
  await button("Save tab link").click();
  await expect(button("Open Excel")).toBeEnabled();
  await page.reload();
  await button("QA screening").click();
  await expect(button("Open Excel")).toContainText("View & edit movie tab");
  const opened = context.waitForEvent("page");
  await button("Open Excel").click();
  const tab = await opened;
  await expect(tab).toHaveURL(url);
});
test("Google automatic sync resumes on reload and sends a saved report without a second click", async ({
  page,
}) => {
  test.skip(live, "Simulated accounts only");
  const { button, fill, rows } = await prepareMovie(
    page,
    new Date("2026-12-25T01:00:00Z"),
    true,
    true,
  );
  let savedSyncs = 0;
  await page.route(
    "https://cinema.test/functions/v1/sheet-sync",
    async (route) => {
      const { action } = route.request().postDataJSON();
      if (action === "status")
        return route.fulfill({ json: { configured: true, connected: true } });
      expect(action).toBe("sync");
      if (rows.length) savedSyncs++;
      return route.fulfill({
        json: {
          links: {
            book: "legacyworkbook",
            tabs: {},
            managed: true,
            version: 2,
            layout_version: 3,
          },
        },
      });
    },
  );
  await page.reload();
  await expect(page.getByText(/Google Sheets synced/)).toBeVisible();
  await button("QA screening").click();
  await button("Manual Entry").click();
  for (const [field, v] of [
    ["Screens", "3"],
    ["Regular (R)", "2"],
    ["Senior (SR)", "0"],
    ["PWD", "0"],
  ])
    await fill(field, v);
  await page.getByText(/I verified/).click();
  await button("Save & Copy").click();
  await expect.poll(() => savedSyncs).toBe(1);
  await expect(page.getByText(/Google Sheets synced/)).toBeVisible();
  expect(rows).toHaveLength(1);
});

test("Open Excel waits for successful weekly migration of a linked flat tab", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated accounts only");
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.google={accounts:{oauth2:{initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:"test",expires_in:3600})})}}}',
    }),
  );
  let attempts = 0;
  await page.route("https://sheets.googleapis.com/**", async (route) => {
    const req = route.request();
    if (req.url().endsWith(":batchUpdate")) {
      const ops = req.postDataJSON().requests;
      const update = ops.find((op) => op.updateCells).updateCells;
      expect(update.start.sheetId).toBe(42);
      expect(update.rows[0].values[0].userEnteredValue.stringValue).toBe(
        "TOP GROSS",
      );
      return route.fulfill({ status: ++attempts === 1 ? 500 : 200, json: {} });
    }
    return route.fulfill({
      json: {
        valueRanges: [
          {
            dataFilters: [{ gridRange: { sheetId: 42 } }],
            valueRange: {
              values: [
                [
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
                ],
              ],
            },
          },
        ],
      },
    });
  });
  const { button } = await prepareMovie(
    page,
    new Date("2026-12-25T01:00:00Z"),
    true,
    true,
  );
  await page.reload();
  await button("QA screening").click();
  await button("Open Excel").click();
  await expect(button("Open Excel")).toBeDisabled();
  await button("Reconnect Google").click();
  await expect(page.getByText(/Google Sheets request failed/)).toBeVisible();
  await expect(button("Open Excel")).toBeDisabled();
  const savedLink = page.waitForRequest(
    (req) => req.url().includes("/sheet_links") && req.method() === "PATCH",
    { timeout: 5000 },
  );
  await button("Sync Google Sheets").click();
  await expect(button("Open Excel")).toBeEnabled();
  expect((await savedLink).postDataJSON()).toMatchObject({
    layout_version: 3,
    version: 2,
  });
  await page.reload();
  await button("QA screening").click();
  await expect(button("Open Excel")).toContainText("View & edit movie tab");
  await context.route("https://docs.google.com/**", (r) =>
    r.fulfill({ body: "Sheets" }),
  );
  const opened = context.waitForEvent("page");
  await button("Open Excel").click();
  await expect(await opened).toHaveURL(
    "https://docs.google.com/spreadsheets/d/legacyworkbook/edit#gid=42",
  );
});
test("Google connection creates a tab and imported figures require review", async ({
  page,
}) => {
  test.skip(live, "Simulated accounts only");
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.google={accounts:{oauth2:{initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:"test",expires_in:3600})})}}}',
    }),
  );
  let sheet;
  await page.route("https://sheets.googleapis.com/**", async (route) => {
    const req = route.request();
    if (req.url().endsWith("spreadsheets")) {
      sheet = req.postDataJSON().sheets[0];
      await route.fulfill({ json: { spreadsheetId: "testspreadsheetid" } });
    } else {
      await route.fulfill({
        json: {
          valueRanges: [
            {
              dataFilters: [
                { gridRange: { sheetId: sheet.properties.sheetId } },
              ],
              valueRange: {
                values: sheet.data[0].rowData.map(({ values }, i) =>
                  values.map(({ userEnteredValue: v }, j) =>
                    i === 3 && j === 23
                      ? 1
                      : j === 2 && i >= 4 && i <= 6
                        ? 7 - i
                        : (v?.stringValue ??
                          v?.numberValue ??
                          v?.formulaValue ??
                          ""),
                  ),
                ),
              },
            },
          ],
        },
      });
    }
  });
  const { button, rows } = await prepareMovie(
    page,
    new Date("2026-12-25T01:00:00Z"),
    true,
  );
  await button("Open Excel").click();
  await button("Connect Google").click();
  await button("Review day from Sheets").click();
  expect(sheet.properties.title).toBe("QA screening");
  await expect(page.getByLabel("Regular (R)")).toHaveValue("3");
  expect(rows).toHaveLength(0);
});
