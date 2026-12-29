import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";

test.skip(
  process.env.CINEMA_PREVIEW !== "1",
  "Requires the production preview",
);

test("installed app offers a downloaded update, defers and activates on request", async ({
  page,
  context,
  baseURL,
}) => {
  // Serve two cache versions without changing the build or other tests' origin.
  let release = 1;
  const server = createServer(async (req, res) => {
    try {
      const upstream = await fetch(baseURL + req.url);
      res.writeHead(upstream.status, {
        "content-type":
          upstream.headers.get("content-type") || "application/octet-stream",
        "cache-control": "no-store",
      });
      if (req.url === "/sw.js") {
        const script = await upstream.text();
        res.end(
          script.replace(
            "cinema-static-",
            "cinema-static-test" + release + "-",
          ),
        );
      } else res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  try {
    await context.addInitScript(() => {
      const match = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        query === "(display-mode: standalone)"
          ? { matches: true }
          : match(query);
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(url);
    const dialog = page.getByRole("dialog", { name: "Update available" });
    await expect(page.getByLabel("Username")).toBeVisible();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await expect(dialog).toHaveCount(0);
    release = 2;
    await page.reload();
    await expect(dialog).toBeVisible({ timeout: 60000 });
    await dialog.getByRole("button", { name: "Later" }).click();
    await expect(dialog).toHaveCount(0);
    await page.reload();
    await expect(dialog).toBeVisible();
    const other = await context.newPage();
    await other.goto(url);
    await dialog.getByRole("button", { name: "Update now" }).click();
    await expect(dialog).toContainText("Close other Cinema Checker tabs");
    await other.close();
    await Promise.all([
      page.waitForEvent("load"),
      dialog.getByRole("button", { name: "Update now" }).click(),
    ]);
    await expect(page.getByLabel("Username")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => caches.keys())).toEqual([
      expect.stringMatching(/^cinema-static-test2-/),
    ]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
