import { test, expect } from "@playwright/test";
test("read the supplied sideways detailed distributor report locally", async ({
  page,
}) => {
  test.skip(!process.env.CHECKER_PHOTO, "Requires a local reference printout");
  page.on("console", (m) => console.log(m.text().slice(0, 2500)));
  await page.goto("/");
  await page.setContent('<input type="file">');
  await page.locator("input").setInputFiles(process.env.CHECKER_PHOTO);
  const result = await page.evaluate(async () => {
    const { readPrintout } = await import("/src/ocr.ts");
    return await readPrintout(
      document.querySelector("input").files[0],
      new AbortController().signal,
      () => {},
      { price: 299, sr_discount: 20, pwd_discount: 20 },
    );
  });

  expect(result).toMatchObject({
    date: "2026-12-26",
    screens: 4,
    r: 202,
    sr: 41,
    pwd: 9,
    official: 72358,
    printedAdmissions: 255,
    printedNet: 65780.14,
    specials: [{ name: "MMFF Monitoring Pass", qty: 3, price: 0 }],
  });
});
