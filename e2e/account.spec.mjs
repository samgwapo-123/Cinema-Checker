import { test, expect } from "@playwright/test";
test("register, save codes, recover password and manage profile on a phone", async ({
  page,
}) => {
  test.skip(
    process.env.CINEMA_LIVE !== "1",
    "Requires an unused disposable username",
  );
  const username = process.env.QA_A;
  expect(username).toMatch(/^qa_[a-f0-9]{8}$/);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const enter = (label, v) => page.getByLabel(label, { exact: true }).fill(v);
  async function fresh(p) {
    await enter("New password", p);
    await enter("Repeat new password", p);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await button("Create account").click();
  await enter("Username", username);
  await enter("Recovery email", username + "@example.com");
  await fresh(crypto.randomUUID());
  await button("Create account").click();
  await expect(page.locator("code")).toHaveCount(4, { timeout: 30000 });
  const code = await page.locator("code").first().innerText();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("code").first()).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await button("I saved my codes").click();
  await button("Forgot password?").click();
  await button("Use verified email instead").click();
  await expect(page.getByLabel("Recovery email")).toBeVisible();
  await button("Use a recovery code instead").click();
  await enter("Recovery code", code);
  await fresh(process.env.QA_PASS_A);
  await button("Reset password").click();
  await expect(page.locator("code")).toHaveCount(4, { timeout: 30000 });
  await button("I saved my codes").click();
  await enter("Password", process.env.QA_PASS_A);
  await button("Log In").click();
  await button("Settings").click();
  await expect(button("Verify Email")).toBeVisible({ timeout: 25000 });
  await expect(page.getByText(username + "@example.com")).toBeVisible();
  await button("Get new recovery codes").click();
  await enter("Current password", process.env.QA_PASS_A);
  await button("Replace codes").click();
  await expect(page.locator("code")).toHaveCount(4, { timeout: 30000 });
  await button("I saved my codes").click();
  await button("Sign Out").click();
  await expect(button("Log In")).toBeVisible({ timeout: 20000 });
});
