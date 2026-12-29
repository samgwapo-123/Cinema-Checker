import { test, expect } from "@playwright/test";
test("public homepage and policies work without signing in", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.getByText(/Scan a cinema printout/)).toBeVisible();
  await expect(page.getByText(/Optional Google Sheets/)).toBeVisible();
  for (const [title, path] of [
    ["Privacy Policy", "/privacy"],
    ["Terms of Service", "/terms"],
  ]) {
    await page.getByRole("link", { name: title }).click();
    await expect(page).toHaveURL(new RegExp(path + "$"));
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    await page.getByRole("link", { name: "Cinema Checker home" }).click();
  }
});
