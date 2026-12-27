import { test, expect } from "@playwright/test";

test("verify the sideways distributor report locally without uploading the photo", async ({
  page,
}) => {
  test.skip(
    !process.env.CHECKER_PHOTO || process.env.CINEMA_LIVE === "1",
    "Local reference photo and simulated backend required",
  );
  const writes = [];
  await page.route("https://cinema.test/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let json = [];
    if (path.endsWith("/checker-auth")) {
      const parts = [
        { alg: "HS256" },
        { exp: Math.floor(Date.now() / 1000) + 3600, sub: "demo" },
        "test",
      ].map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"));
      json = {
        session: { access_token: parts.join("."), refresh_token: "demo" },
      };
    } else if (path.endsWith("/user")) json = { id: "demo" };
    else if (path.endsWith("/movie_assignments"))
      json = [
        {
          id: "one",
          title: "A Perfect Marriage",
          mall: "Ayala Center Cebu",
          cinema: "C2",
          format: "2D",
          price: 299,
          sr_discount: 20,
          pwd_discount: 20,
          checker: "Test",
          archived: false,
          start_date: "2026-12-25",
        },
      ];
    else if (req.method() !== "GET") writes.push(path);
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  const button = (name) => page.getByRole("button", { name });
  await page.goto("/");
  await page.getByLabel("Username").fill("demo");
  await page.getByLabel("Password", { exact: true }).fill("demo-password");
  await button("Log In").click();
  await expect(button("A Perfect Marriage")).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-28T01:00:00Z"));
  await button("A Perfect Marriage").click();
  await button("Scan Printout").click();
  await page
    .getByLabel("Choose printout")
    .setInputFiles(process.env.CHECKER_PHOTO);
  await button("Use Photo").click();
  await expect(page.getByLabel("Report date")).toHaveValue("2026-12-26", {
    timeout: 90000,
  });
  await expect(page.getByText(/You asked for 12\/25\/26/)).toContainText(
    "12/26/26",
  );
  for (const [field, value] of [
    ["Screens", "4"],
    ["Regular (R)", "202"],
    ["Senior (SR)", "41"],
    ["PWD", "9"],
    ["Category", "MMFF Monitoring Pass"],
    ["Quantity", "3"],
    ["Unit price", "0"],
    ["Official gross", "72358"],
  ]) {
    await expect(page.getByLabel(field)).toHaveValue(value);
  }
  await expect(page.getByText(/Printed admissions 255/)).toContainText(
    "65,780.14",
  );
  await expect(button("Save & Copy")).toBeDisabled();
  await page.getByText(/Printed net differs/).click();
  await page.getByText(/I verified/).click();
  await expect(page.locator("pre")).toHaveCount(1);
  await expect(page.locator("pre")).toContainText("MMFF Monitoring Pass= 3");
  await expect(page.locator("pre")).toContainText("TA= 255");
  await expect(page.locator("pre")).toContainText("C2 2D");
  await expect(page.locator("pre")).toContainText("N= 65,780.00");
  expect(writes).toEqual([]);
});
