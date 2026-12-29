import { test, expect } from "@playwright/test";
const live = process.env.CINEMA_LIVE === "1";

async function prepareMovie(page, fixedDate) {
  const movies = [],
    rows = [];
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
      } else if (path.endsWith("/user")) json = { id: "user" };
      else if (path.endsWith("movie_assignments")) {
        if (req.method() === "PATCH") {
          const id = new URL(req.url()).searchParams.get("id").slice(3);
          const movie = movies.find((m) => m.id === id);
          Object.assign(movie, body, { version: movie.version + 1 });
          json = { id };
        } else if (body) {
          movies.push({ ...body, version: 1 });
          json = { id: body.id };
        } else json = movies;
      } else if (path.endsWith("delete_archived_movie")) {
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

test("phone entry, reload, correct from records and open desktop workbook", async ({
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
  await button("Records").click();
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
  await button("Open Excel").click();
  await expect(page.locator("canvas").first()).toBeAttached({ timeout: 45000 });
  await expect(button(/Review/i).first()).toBeEnabled({ timeout: 5000 });
  await page.screenshot({ path: "test-results/grid.png" });
  await expect(button("Export week")).toBeEnabled();
  await page.locator(".workbook").click({ position: { x: 385, y: 108 } });
  await page.keyboard.type("12", { delay: 220 });
  await page.keyboard.press("Enter");
  await page.locator(".workbook").click({ position: { x: 230, y: 192 } });
  await page.keyboard.type("Guest", { delay: 180 });
  await page.keyboard.press("Enter");
  await page.locator(".workbook").click({ position: { x: 385, y: 192 } });
  await page.keyboard.type("3", { delay: 180 });
  await page.keyboard.press("Enter");
  await page.screenshot({ path: "test-results/grid-after.png" });
  await expect(page.getByText(/Unsaved changes/)).toBeVisible();
  await button("Review day").click();
  await expect(page.getByLabel("Regular (R)")).toHaveValue("12");
  await expect(page.getByLabel("Category")).toHaveValue("Guest");
  await expect(page.getByLabel("Quantity")).toHaveValue("3");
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
    await button("Records").click();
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

test("phone Excel editor and full screen keep edits through review", async ({
  page,
}) => {
  test.skip(live, "Simulated accounts only");
  const { button, rows } = await prepareMovie(
    page,
    new Date("2026-12-25T01:00:00Z"),
  );
  await button("Open Excel").click();
  await expect(button("Edit day")).toBeEnabled({ timeout: 60000 });
  await button("Full screen").click();
  await expect(page.locator(".sheet-full")).toBeVisible();
  await button("Edit day").click();
  const editor = page.getByRole("dialog");
  for (const [label, value] of [
    ["Regular", "3"],
    ["Senior", "2"],
    ["PWD", "1"],
  ])
    await editor.getByLabel(label).fill(value);
  await editor.getByLabel("Category").first().fill("Monitoring Pass");
  await editor.getByLabel("Qty").first().fill("3");
  await editor.getByLabel("Price").nth(1).fill("10");
  await editor.getByLabel("Category").nth(1).fill("Guest");
  await editor.getByLabel("Qty").nth(1).fill("2");
  await button("Apply to sheet").click();
  await expect(editor).toHaveCount(0);
  await expect(button("Review day")).toBeEnabled({ timeout: 30000 });
  await button("Exit full screen").click();
  await expect(page.getByText(/Unsaved changes/)).toBeVisible();
  await button("Review day").click();
  await expect(page.getByLabel("Regular (R)")).toHaveValue("3");
  await expect(page.getByLabel("Category").first()).toHaveValue(
    "Monitoring Pass",
  );
  await page.getByLabel("Screens").fill("1");
  await page.getByText(/I verified/).click();
  await expect(page.locator("pre")).toContainText("TA= 8");
  await expect(page.locator("pre")).toContainText("Guest= 2");
  await expect(page.locator("pre")).not.toContainText("Monitoring Pass");
  expect(rows).toHaveLength(0);
  await button("Save & Copy").click();
  await expect(page.locator("aside[role=status]")).toContainText(
    "Saved and copied",
  );
  expect(rows[0].admissions).toBe(8);
  await button("Records").click();
  await button("Open Excel").click();
  await expect(button("Edit day")).toBeEnabled({ timeout: 30000 });
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = undefined;
  });
  await button("Full screen").click();
  await expect(page.locator(".sheet-full")).toBeVisible();
  await button("Edit day").click();
  await expect(editor.getByLabel("Regular")).toHaveValue("3");
  await editor.getByLabel("Regular").fill("5");
  await editor.getByRole("button", { name: "Apply to sheet" }).click();
  await expect(button("Review day")).toBeEnabled({ timeout: 30000 });
  await page.goBack();
  await expect(page.locator(".sheet-full")).toHaveCount(0);
  await button("Review day").click();
  await expect(page.getByLabel("Regular (R)")).toHaveValue("5");
  await page.getByText(/I verified/).click();
  await expect(page.locator("pre")).toContainText("TA= 10");
  await button("Save & Copy").click();
  await expect(page.locator("aside[role=status]")).toContainText(
    "Saved and copied",
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].version).toBe(2);
});
