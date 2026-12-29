import { test, expect } from "@playwright/test";

test("verify the sideways distributor report locally without uploading the photo", async ({
  page,
}) => {
  await verifyPhoto(page, false);
});

test("keep scanning while progress continues past 90 seconds", async ({
  page,
}) => {
  await verifyPhoto(page, true);
});

test("a stalled scanner stops and lets the checker enter figures manually", async ({
  page,
}) => {
  const { button, writes } = await openPhoto(page, true);
  await page.route("**/ocr/worker.min.js", async (route) => {
    await page.clock.fastForward(91_000);
    await route.continue();
  });
  await button("Use Photo").click();
  await expect(page.getByRole("alert")).toContainText("No scan progress", {
    timeout: 30000,
  });
  await expect(button("Stop scanning")).toHaveCount(0);
  await button("Enter manually with photo").click();
  await expect(page.getByLabel("Report date")).toHaveValue("2026-12-25");
  expect(writes).toEqual([]);
});

test("in-app camera releases the stream before review and on cancellation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 3000;
      canvas.height = 1500;
      const stream = canvas.captureStream(5);
      window.captureTrack = stream.getVideoTracks()[0];
      canvas.getContext("2d").fillRect(0, 0, 3000, 1500);
      return stream;
    };
  });
  const { button, writes } = await openPhoto(page, false, true);
  await button("Take Photo").click();
  await expect(page.getByText(/Too dark/)).toBeVisible();
  await expect(page.getByText(/Flash unavailable/)).toBeVisible();
  await expect(button("Flash")).toHaveCount(0);
  await button("Capture photo").click();
  await expect(page.getByAltText("Original printout")).toHaveJSProperty(
    "naturalWidth",
    3000,
  );
  expect(await page.evaluate(() => window.captureTrack.readyState)).toBe(
    "ended",
  );
  await button("Retake").click();
  await expect(button("Capture photo")).toBeEnabled();
  await button("Cancel camera").click();
  expect(await page.evaluate(() => window.captureTrack.readyState)).toBe(
    "ended",
  );
  await expect(button("Use Photo")).toBeVisible();
  expect(writes).toEqual([]);
});

test("flash lights the preview, resets on retake and handles denied changes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.flashCalls = [];
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.finishPhoto = () => encode.apply(this, args);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const stream = canvas.captureStream(5);
      const track = stream.getVideoTracks()[0];
      window.captureTrack = track;
      let lit = false;
      track.getCapabilities = () => ({ torch: true });
      track.getSettings = () => ({ torch: lit });
      track.applyConstraints = async ({ advanced }) => {
        if (window.denyFlash) throw Error("unavailable");
        lit = advanced[0].torch;
        window.flashCalls.push(lit);
      };
      const ctx = canvas.getContext("2d");
      const draw = () => {
        if (track.readyState !== "live") return;
        ctx.fillStyle = lit ? "white" : "black";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (lit) {
          ctx.fillStyle = "black";
          for (let x = 0; x < 640; x += 16) ctx.fillRect(x, 0, 4, 480);
        }
        setTimeout(draw, 100);
      };
      draw();
      return stream;
    };
  });
  const { button, writes } = await openPhoto(page, false, true);
  await button("Take Photo").click();
  const flash = button("Flash");
  await expect(flash).toHaveAttribute("aria-pressed", "false");
  await flash.click();
  await expect(flash).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Good quality/)).toBeVisible();
  await flash.click();
  await expect(flash).toHaveAttribute("aria-pressed", "false");
  await flash.click();
  await expect(page.getByText(/Good quality/)).toBeVisible();
  await button("Capture photo").click();
  await expect(button("Preparing photo")).toBeVisible();
  await expect(page.locator(".capture-quality")).toHaveCount(0);
  await page.evaluate(() => window.finishPhoto());
  await expect(button("Retake")).toBeVisible();
  expect(await page.evaluate(() => window.flashCalls)).toEqual([
    true,
    false,
    true,
  ]);
  expect(await page.evaluate(() => window.captureTrack.readyState)).toBe(
    "ended",
  );
  await button("Retake").click();
  await expect(flash).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => (window.denyFlash = true));
  await flash.click();
  await expect(page.getByText(/Could not turn on/)).toBeVisible();
  await expect(button("Capture photo")).toBeEnabled();
  await page.evaluate(() => (window.denyFlash = false));
  await flash.click();
  await expect(flash).toHaveAttribute("aria-pressed", "true");
  await button("Cancel camera").click();
  expect(await page.evaluate(() => window.captureTrack.readyState)).toBe(
    "ended",
  );
  expect(writes).toEqual([]);
});

test("read a folded distributor table and verify every standard category", async ({
  page,
}) => {
  test.skip(!process.env.CHECKER_FOLDED);
  const { button, writes } = await openPhoto(
    page,
    false,
    false,
    process.env.CHECKER_FOLDED,
  );
  await button("Use Photo").click();
  await expect(page.getByLabel("Report date")).toHaveValue("2026-12-25", {
    timeout: 180000,
  });
  for (const [field, value] of [
    ["Screens", "4"],
    ["Regular (R)", "390"],
    ["Senior (SR)", "37"],
    ["PWD", "14"],
    ["Official gross", "128809.2"],
  ]) {
    await expect(page.getByLabel(field)).toHaveValue(value);
  }
  await expect(page.getByLabel("Category")).toHaveCount(0);
  await expect(page.getByText(/Printed admissions 441/)).toBeVisible();
  await expect(button("Save & Copy")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("read variable screening groups without a duplicate discount pass", async ({
  page,
}) => {
  test.skip(!process.env.CHECKER_MIXED);
  const { button, writes } = await openPhoto(
    page,
    false,
    false,
    process.env.CHECKER_MIXED,
  );
  await button("Use Photo").click();
  await expect(page.getByLabel("Report date")).toHaveValue("2026-12-27", {
    timeout: 180000,
  });
  for (const [field, value] of [
    ["Screens", "4"],
    ["Regular (R)", "133"],
    ["Senior (SR)", "17"],
    ["PWD", "1"],
    ["Official gross", "44072.6"],
  ]) {
    await expect(page.getByLabel(field)).toHaveValue(value);
  }
  await expect(page.getByLabel("Category")).toHaveCount(0);
  await expect(page.getByText(/Printed admissions 151/)).toBeVisible();
  await expect(button("Save & Copy")).toBeDisabled();
  expect(writes).toEqual([]);
});

async function openPhoto(
  page,
  virtualClock,
  camera = false,
  photo = process.env.CHECKER_PHOTO,
) {
  test.skip(
    (!camera && !photo) || process.env.CINEMA_LIVE === "1",
    "Local reference photo and simulated backend required",
  );
  const writes = [];
  const now = new Date("2026-12-28T01:00:00Z");
  if (virtualClock) await page.clock.install({ time: now });
  else await page.clock.setFixedTime(now);
  await page.route("https://cinema.test/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let json = [];
    if (path.endsWith("/checker-auth")) {
      const parts = [
        { alg: "HS256" },
        { exp: Math.floor(now.getTime() / 1000) + 3600, sub: "demo" },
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
  await button("A Perfect Marriage").click();
  await button("Scan Printout").click();
  if (camera) return { button, writes };
  await page.getByLabel("Choose printout").setInputFiles(photo);
  await expect(page.getByAltText("Original printout")).toHaveClass("sideways");
  return { button, writes };
}

async function verifyPhoto(page, slow) {
  const { button, writes } = await openPhoto(page, slow);
  const photo = page.getByAltText("Original printout");
  const rotate = button("Rotate photo");
  async function checkFrame() {
    await expect(photo).toBeVisible();
    const image = await photo.boundingBox();
    const frame = await page.locator(".printout-frame").boundingBox();
    for (const key of ["x", "y", "width", "height"])
      expect(Math.abs(image[key] - frame[key])).toBeLessThan(1);
  }
  for (const [width, height] of slow
    ? []
    : [
        [1280, 900],
        [812, 375],
        [375, 812],
      ]) {
    await page.setViewportSize({ width, height });
    for (let i = 0; i < 4; i++) {
      await checkFrame();
      const instructions = await page.getByText(/Keep one day/).boundingBox();
      const image = await photo.boundingBox();
      const control = await rotate.boundingBox();
      expect(image.y).toBeGreaterThan(instructions.y + instructions.height);
      expect(image.y + image.height).toBeLessThan(control.y);
      await rotate.click();
    }
  }
  const started = Date.now();
  const delays = [];
  if (slow) {
    // Advance only the page clock. Keep the real engine, photo and model.
    await page
      .context()
      .route(
        /\/ocr\/(worker\.min\.js|eng\.traineddata\.gz)$/,
        async (route) => {
          delays.push(new URL(route.request().url()).pathname);
          await page.clock.fastForward(50_000);
          await route.continue();
        },
      );
  }
  await button("Use Photo").click();
  const date = page.getByLabel("Report date");
  const error = page.locator('section [role="alert"]');
  await expect(date.or(error)).toBeVisible({ timeout: 200_000 });
  if (slow)
    expect(delays).toEqual(["/ocr/worker.min.js", "/ocr/eng.traineddata.gz"]);
  expect(await error.allTextContents()).toEqual([]);
  await expect(date).toHaveValue("2026-12-26");
  console.log("OCR to review (real ms)", Date.now() - started);
  await expect(page.getByText(/You asked for 12\/25\/26/)).toContainText(
    "12/26/26",
  );
  await checkFrame();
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
  await expect(page.getByText(/Printed admissions 255/)).toBeVisible();
  await expect(button("Save & Copy")).toBeDisabled();
  await page.getByText(/I verified/).click();
  await expect(page.locator("pre")).toHaveCount(1);
  await expect(page.locator("pre")).toContainText("MMFF Monitoring Pass= 3");
  await expect(page.locator("pre")).toContainText("TA= 255");
  await expect(page.locator("pre")).toContainText("C2 2D");
  await expect(page.locator("pre")).toContainText("N= 65,780.00");
  expect(writes).toEqual([]);
}

test("low contrast printout recovers gross without uploading", async ({
  page,
}) => {
  test.skip(!process.env.CHECKER_SCREEN);
  const { button, writes } = await openPhoto(
    page,
    false,
    false,
    process.env.CHECKER_SCREEN,
  );
  if (process.env.CINEMA_PREVIEW === "1") {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.context().setOffline(true);
  }
  await button("Use Photo").click();
  await expect(
    page
      .getByLabel("Official gross")
      .or(page.locator('section [role="alert"]')),
  ).toBeVisible({ timeout: 90000 });
  await expect(page.getByLabel("Official gross")).toHaveValue("128809.2", {
    timeout: 2000,
  });
  for (const [label, value] of [
    ["Screens", "4"],
    ["Regular (R)", "390"],
    ["Senior (SR)", "37"],
    ["PWD", "14"],
  ]) {
    await expect(page.getByLabel(label)).toHaveValue(value);
  }
  await expect(page.getByText(/Printed admissions 441/)).toBeVisible();
  await expect(page.getByText("₱11,709.93", { exact: true })).toBeVisible();
  await expect(page.getByText("₱117,099.27", { exact: true })).toBeVisible();
  await expect(button("Save & Copy")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("a tiny embedded report keeps manual entry available", async ({
  page,
}) => {
  test.skip(!process.env.CHECKER_TINY);
  const { button, writes } = await openPhoto(page, false, true);
  await page
    .getByLabel("Choose printout")
    .setInputFiles(process.env.CHECKER_TINY);
  await button("Use Photo").click();
  await expect(page.locator('section [role="alert"]')).toContainText(
    "too small",
    { timeout: 90000 },
  );
  await button("Enter manually with photo").click();
  await expect(page.getByLabel("Official gross")).toHaveValue("");
  expect(writes).toEqual([]);
});

test("phone Back preserves cancelled review and follows the actual page history", async ({
  page,
}) => {
  const { button, writes } = await openPhoto(page, false, true);
  await page.getByLabel("Choose printout").setInputFiles({
    name: "blank.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await button("Enter manually with photo").click();
  const gross = page.getByRole("spinbutton", { name: /Official gross/ });
  await gross.fill("110");
  await expect(page.getByText("₱10.00", { exact: true })).toBeVisible();
  await expect(page.getByText("₱100.00", { exact: true })).toBeVisible();
  await page.getByLabel("Regular (R)").fill("1");
  await page.getByLabel("Senior (SR)").fill("0");
  await page.getByLabel("PWD").fill("0");
  await expect(page.getByText(/Ticket sales differ by/)).toBeVisible();
  await gross.fill("299");
  await expect(page.getByText(/Gross matches ticket sales/)).toBeVisible();
  await gross.fill("110");
  page.once("dialog", (d) => d.dismiss());
  await page.goBack();
  await expect(gross).toHaveValue("110");
  await page.waitForFunction(() => history.state.index === 3);
  page.once("dialog", (d) => d.accept());
  await page.goBack();
  await expect(button("Take Photo")).toBeVisible();
  await expect(page.getByText(/Printout for December/)).toBeVisible();
  await page.goBack();
  await button("Do this later").click();
  await button(/^Records$/).click();
  await button("Settings").last().click();
  await page.goBack();
  await expect(page.getByLabel("Assignment", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(button("Scan Printout")).toBeVisible();
  await page.goBack();
  await expect(button("A Perfect Marriage")).toBeVisible();
  expect(writes).toEqual([]);
});
