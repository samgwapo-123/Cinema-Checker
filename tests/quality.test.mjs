import test from "node:test";
import assert from "node:assert/strict";
import { assessFrame, captureScale } from "../src/quality.ts";
test("camera keeps extra detail while bounding capture memory", () => {
  assert.equal(captureScale(3000, 1500), 1);
  const scale = captureScale(6000, 4000);
  assert.ok(Math.round(6000 * scale) <= 3264 && 24000000 * scale * scale <= 8000000);
});
test("live framing, light and sharpness feedback", () => {
  const pixels = (fn) =>
    Uint8ClampedArray.from({ length: 320 * 240 * 4 }, (_, i) =>
      fn((i >> 2) % 320),
    );
  const assess = (a) => assessFrame(a, 320, a, 320);
  assert.equal(assess(pixels(() => 30)), "dark");
  assert.equal(assess(pixels(() => 255)), "glare");
  assert.equal(assess(pixels(() => 160)), "small");
  assert.equal(assess(pixels((x) => 130 + 90 * Math.sin(x * 0.3))), "blur");
  assert.equal(assess(pixels((x) => (x % 16 < 8 ? 210 : 30))), "ready");
});
