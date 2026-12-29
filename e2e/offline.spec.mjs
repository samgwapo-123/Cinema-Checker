import { test, expect } from "@playwright/test";
test.skip(
  process.env.CINEMA_PREVIEW !== "1",
  "Requires a production build with simulated credentials",
);
test.use({
  userAgent:
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0 Mobile Safari/537.36",
  viewport: { width: 375, height: 812 },
});
test("install guidance, offline movie and report, restart, reconnect and conflict recovery", async ({
  page,
  context,
}) => {
  test.setTimeout(360000);
  const movies = [],
    rows = [],
    writes = [];
  let conflict = false;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name });
  const fill = (label, value) => page.getByLabel(label).fill(value);
  const now = new Date("2026-12-26T09:00:00Z");
  await page.clock.install({ time: now });
  let disconnected = false;
  let refreshed = false;
  await context.route("https://cinema.test/**", async (route) => {
    if (disconnected) return route.abort("internetdisconnected");
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const body = req.postData() ? req.postDataJSON() : null;
    let json = [];
    if (path.endsWith("/token")) {
      refreshed = true;
      const token = Buffer.from(
        JSON.stringify({ sub: "checker", exp: now.getTime() / 1000 + 14400 }),
      ).toString("base64url");
      json = {
        access_token: "eyJhbGciOiJIUzI1NiJ9." + token + ".dGVzdA",
        refresh_token: "test-refreshed",
        expires_in: 7200,
        token_type: "bearer",
        user: { id: "checker" },
      };
    } else if (path.endsWith("checker-auth")) {
      const token = Buffer.from(
        JSON.stringify({ sub: "checker", exp: now.getTime() / 1000 + 3600 }),
      ).toString("base64url");
      json = {
        session: {
          access_token: "eyJhbGciOiJIUzI1NiJ9." + token + ".dGVzdA",
          refresh_token: "test-refresh",
        },
      };
    } else if (path.endsWith("/user")) json = { id: "checker" };
    else if (path.endsWith("movie_assignments")) {
      if (body) {
        writes.push("movie");
        movies.push({ ...body, version: 1 });
        json = { id: body.id };
      } else json = movies;
    } else if (path.endsWith("daily_reports")) json = rows;
    else if (path.endsWith("save_report")) {
      writes.push("report");
      if (conflict)
        return route.fulfill({
          status: 409,
          json: { message: "Report changed on another device" },
        });
      rows.push({ ...body.payload, version: 1, images: [] });
      json = body.payload.id;
    }
    await route.fulfill({ json });
  });
  await page.goto("/");
  await expect(page.getByRole("dialog")).toContainText(
    "Install Cinema Checker",
    { timeout: 30000 },
  );
  await button("Continue in browser").click();
  await fill("Username", "test_checker");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await button("Log In").click();
  await expect(page.getByText("App and scanner available offline")).toBeVisible(
    { timeout: 90000 },
  );
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  disconnected = true;
  await context.setOffline(true);
  await page.reload();
  await button("Add Movie").click();
  for (const [label, v] of [
    ["Movie Name", "Offline show"],
    ["Mall", "Test cinema"],
    ["Cinema Number", "2"],
    ["Checker Name", "Test checker"],
    ["Regular Ticket Price", "299"],
    ["Start Date", "2026-12-26"],
  ])
    await fill(label, v);
  await button("Create Movie").click();
  await expect(page.getByText(/Offline · 1 pending/)).toBeVisible();
  await button("Manual Entry").click();
  for (const [label, v] of [
    ["Screens", "4"],
    ["Regular (R)", "3"],
    ["Senior (SR)", "0"],
    ["PWD", "0"],
  ])
    await fill(label, v);
  await page.getByText(/I verified/).click();
  await button("Save & Copy").click();
  await expect(page.getByText(/Offline · 2 pending/)).toBeVisible();
  await expect(page.locator("pre")).toContainText("TDG= 897.00");
  await button("Settings").click();
  await button("Sign Out").click();
  await expect(
    page.getByText("Sync pending changes before signing out."),
  ).toBeVisible();
  const backup = page.waitForEvent("download");
  await button("Download private backup").click();
  expect((await backup).suggestedFilename()).toMatch(/zip$/);
  await page.clock.fastForward(7200000);
  await page.reload();
  await button("Offline show").click();
  await button(/^Records$/).click();
  await expect(button("Open Google Sheets")).toBeDisabled();
  await page.getByText("Excel files").click();
  const download = page.waitForEvent("download");
  await button("Export week").click();
  expect((await download).suggestedFilename()).toMatch(/xlsx$/);
  await button("Home").click();
  await button("Offline show").click();
  if (process.env.CHECKER_PHOTO) {
    await button("Scan Printout").click();
    await page
      .getByLabel("Choose printout")
      .setInputFiles(process.env.CHECKER_PHOTO);
    await button("Use Photo").click();
    await expect(page.getByLabel("Regular (R)")).toHaveValue("202", {
      timeout: 180000,
    });
    await expect(page.getByLabel("Category")).toHaveValue(
      "MMFF Monitoring Pass",
    );
    await expect(page.getByLabel("Official gross")).toHaveValue("72358");
    page.once("dialog", (d) => d.accept());
    await button("Home").click();
  }
  expect(writes).toEqual([]);
  disconnected = false;
  await context.setOffline(false);
  await expect(page.getByText(/All changes synced/)).toBeVisible({
    timeout: 30000,
  });
  expect(writes).toEqual(["movie", "report"]);
  expect(refreshed).toBe(true);
  expect(rows[0].admissions).toBe(3);
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await button(/^Edit$/).click();
  await context.setOffline(true);
  await fill("Regular (R)", "7");
  await page.getByText(/I verified/).click();
  await button("Save & Copy").click();
  await expect(page.getByText(/Offline · 1 pending/)).toBeVisible();
  conflict = true;
  await context.setOffline(false);
  await expect(page.getByText("Report changed on another device")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.locator("pre")).toContainText("TA= 7");
  expect(rows[0].r).toBe(3);
  await page.reload();
  await expect(page.getByText(/1 pending/)).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("iPhone installation", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
  });
  test("show home screen steps once and allow browser access", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("dialog")).toContainText("Add to Home Screen");
    await page.getByRole("button", { name: "Continue in browser" }).click();
    await page.reload();
    await expect(page.getByLabel("Username")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
