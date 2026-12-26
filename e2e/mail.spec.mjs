import { test, expect } from "@playwright/test";
test("email links verify the contact without replacing the checker session and can reset a password", async ({
  page,
}) => {
  test.skip(
    process.env.CINEMA_LIVE === "1",
    "Never send live mail in this test",
  );
  const jwt = (sub) =>
    "eyJhbGciOiJIUzI1NiJ9." +
    Buffer.from(
      JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url") +
    ".dGVzdA";
  let verified = false,
    requested = false,
    changed = false;
  await page.route("https://cinema.test/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname,
      body = req.postData() ? req.postDataJSON() : {};
    let json = [];
    if (path.endsWith("/checker-auth")) {
      if (body.action === "login")
        json = {
          session: {
            access_token: jwt("checker"),
            refresh_token: "only-checker",
          },
        };
      if (body.action === "profile")
        json = { username: "qa_person", email: "test@example.com", verified };
      if (body.action === "verify") {
        verified =
          body.proof === jwt("contact") ||
          (body.proof?.split(".")[1] &&
            JSON.parse(Buffer.from(body.proof.split(".")[1], "base64url"))
              .sub === "contact");
        expect(req.headers().authorization).toContain("Bearer ey");
        expect(
          JSON.parse(
            Buffer.from(req.headers().authorization.split(".")[1], "base64url"),
          ).sub,
        ).toBe("checker");
        json = { verified };
      }
      if (body.action === "reset") {
        changed = body.username === "qa_person" && !!body.proof;
        json = { codes: ["test-code"] };
      }
    } else if (path.endsWith("/user")) json = { id: "checker" };
    else if (path.endsWith("/otp")) {
      requested =
        !!body.code_challenge &&
        body.email === "test@example.com" &&
        body.create_user === !verified;
      json = {};
    } else if (path.endsWith("/token")) {
      expect(body.code_verifier).toBeTruthy();
      json = {
        access_token: jwt("contact"),
        refresh_token: "test-refresh",
        expires_in: 3600,
        user: { id: "contact" },
      };
    }
    await route.fulfill({ json });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const fill = (name, v) => page.getByLabel(name, { exact: true }).fill(v);
  await page.goto("/");
  await fill("Username", "qa_person");
  await fill("Password", "test-password");
  await button("Log In").click();
  await button("Settings").click();
  await button("Verify Email").click();
  await expect(page.getByText(/Open the link in your email/)).toBeVisible();
  expect(requested).toBe(true);
  await page.goto("/?code=first");
  await expect(page.getByText(/Email verified/)).toBeVisible();
  expect(verified).toBe(true);
  await button("Settings").click();
  await expect(page.getByText(/Verified. You can reset/)).toBeVisible();
  await button("Sign Out").click();
  await button("Forgot password?").click();
  await button("Use verified email instead").click();
  await fill("Username", "qa_person");
  await fill("Recovery email", "test@example.com");
  requested = false;
  await button("Send reset link").click();
  await expect(page.getByText(/If your email is verified/)).toBeVisible();
  expect(requested).toBe(true);
  await page.goto("/?code=second");
  await fill("New password", "another-test-password");
  await fill("Repeat new password", "another-test-password");
  await button("Save new password").click();
  await expect(button("I saved my codes")).toBeVisible();
  expect(changed).toBe(true);
});
