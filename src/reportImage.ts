import { captureScale } from "./quality.ts";
import { traceRule } from "./curves.ts";
// Detect the long horizontal rules of the distributor table. Measure slope
// independently at the top and bottom to compensate for a tilted phone.
export function tableImage(image: ImageBitmap, turns: number) {
  const sideways = turns % 2 !== 0;
  const scale = captureScale(image.width, image.height);
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.round(
    (sideways ? image.height : image.width) * scale,
  ));
  const h = (canvas.height = Math.round(
    (sideways ? image.width : image.height) * scale,
  ));
  const ctx = canvas.getContext("2d")!;
  ctx.translate(w / 2, h / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.scale(scale, scale);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  canvas.width = 0;
  const gray = new Uint8Array(w * h);
  const sum = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      gray[i] = pixels[i * 4 + 1];
      acc += gray[i];
      sum[i] = acc + (y ? sum[i - w] : 0);
    }
  }
  const ink = new Uint8Array(w * h),
    radius = Math.max(8, Math.round(w / 100));
  for (let y = radius; y < h - radius; y++)
    for (let x = radius; x < w - radius; x++) {
      const i = y * w + x,
        a = i - radius * w,
        b = i + radius * w;
      const mean =
        (sum[b + radius] -
          sum[b - radius] -
          sum[a + radius] +
          sum[a - radius]) /
        (4 * radius * radius);
      ink[i] = Math.max(
        0,
        Math.min(
          255,
          w < 1100 ? (mean - gray[i] - 2) * 8 : (mean - gray[i] - 6) * 4.7,
        ),
      );
    }
  const cutoff = w < 1100 ? 24 : 75;
  const lines: {
    y: number;
    slope: number;
    hits: number;
    left: number;
    right: number;
  }[] = [];
  for (let k = -60; k <= 60; k++) {
    const slope = k / 400;
    const counts = new Uint16Array(h);
    let samples = 0;
    for (let x = Math.round(w * 0.32); x < w * 0.68; x += 3) {
      const shift = Math.round((x - w / 2) * slope);
      samples++;
      for (let y = 0; y < h; y++)
        if (ink[y * w + x] > cutoff) counts[y - shift]++;
    }
    for (let y = 0; y < h; y++)
      if (counts[y] > samples * (w < 1100 ? 0.44 : 0.56)) {
        const matches = (x: number) => {
          const i = Math.round(y + (x - w / 2) * slope) * w + x;
          return ink[i] > cutoff || ink[i - w] > cutoff || ink[i + w] > cutoff;
        };
        const end = (d: number) => {
          let last = w >> 1;
          for (
            let x = last;
            x > 0 && x < w && Math.abs(x - last) < w * 0.025;
            x += d
          )
            if (matches(x)) last = x;
          return last;
        };
        lines.push({ y, slope, hits: counts[y], left: end(-1), right: end(1) });
      }
  }
  const found: typeof lines = [];
  for (const line of lines.sort((a, b) => b.hits - a.hits)) {
    if (
      line.right - line.left > w * 0.35 &&
      !found.some((l) => Math.abs(l.y - line.y) < h * 0.008)
    )
      found.push(line);
  }
  found.sort((a, b) => a.y - b.y);
  while (found.length > 5 && found[1].y - found[0].y > h * 0.125) found.shift();
  while (found.length > 5 && found.at(-1)!.y - found.at(-2)!.y > h * 0.15)
    found.pop();
  const top = found[0],
    bottom = found.at(-1);
  if (!top || !bottom || bottom.y - top.y < h * 0.12)
    throw Error("Table not found");
  const left = Math.min(...found.map((l) => l.left)),
    right = Math.max(...found.map((l) => l.right));
  const curved = w >= 1100 && top.right - top.left < (right - left) * 0.75;
  // Rectify the horizontal scale too when both table edges are visible.
  // Ignore short subtotal rules and require matching endpoints at each end.
  const full = found.filter((l) => l.right - l.left > (right - left) * 0.92);
  const first = full[0],
    last = full.at(-1);
  const taper =
    !curved &&
    last &&
    full.length >= 4 &&
    last.y - first.y > (bottom.y - top.y) * 0.6 &&
    full.every((l) => {
      const t = (l.y - first.y) / (last.y - first.y);
      return (
        Math.abs(l.left - first.left - (last.left - first.left) * t) <
          w * 0.012 &&
        Math.abs(l.right - first.right - (last.right - first.right) * t) <
          w * 0.012
      );
    })
      ? last
      : null;
  const curves = curved ? found.map((l) => traceRule(ink, w, l)) : null;
  // The output canvas and its RGBA staging buffer coexist during sampling.
  // Bound both even if background lines span the entire camera frame.
  const zoom = Math.min(
    w < 1100 ? 4 : curved ? 2 : 2.5,
    Math.sqrt(5_000_000 / ((right - left) * (bottom.y - top.y))),
  );
  const output = document.createElement("canvas");
  const width = (output.width = Math.round((right - left) * zoom));
  const height = (output.height = Math.round((bottom.y - top.y) * zoom));
  const out = output.getContext("2d", { willReadFrequently: curved })!,
    data = out.createImageData(width, height);
  for (let x = 0; x < width; x++) {
    const base = left + x / zoom;
    let n = 1;
    for (let y = 0; y < height; y++) {
      const level = top.y + y / zoom;
      while (n < found.length - 1 && level > found[n].y) n++;
      const a = found[n - 1],
        b = found[n],
        t = (level - a.y) / (b.y - a.y);
      let u = base;
      if (taper) {
        const depth = (level - first.y) / (taper.y - first.y);
        const start = first.left + depth * (taper.left - first.left);
        const end = first.right + depth * (taper.right - first.right);
        u = Math.max(0, Math.min(w - 2, start + (x / width) * (end - start)));
      }
      const v = curves
        ? curves[n - 1][Math.floor(u)] * (1 - t) + curves[n][Math.floor(u)] * t
        : level + (u - w / 2) * (a.slope * (1 - t) + b.slope * t);
      if (v < 0 || v >= h - 1 || Math.min(level - a.y, b.y - level) < 1.9) {
        data.data.fill(255, 4 * (y * width + x), 4 * (y * width + x + 1));
        continue;
      }
      const i = Math.floor(v) * w + Math.floor(u),
        dx = u % 1,
        dy = v % 1;
      const value =
        255 -
        ((1 - dx) * ((1 - dy) * ink[i] + dy * ink[i + w]) +
          dx * ((1 - dy) * ink[i + 1] + dy * ink[i + w + 1]));
      const j = 4 * (y * width + x);
      data.data[j] = data.data[j + 1] = data.data[j + 2] = value;
      data.data[j + 3] = 255;
    }
  }
  out.putImageData(data, 0, 0);
  return output;
}
