// Ignore blank margins and app chrome surrounding a photographed page.
// Require a solid, inset rectangle with bright margins on all four sides.
export function photoBounds(image: HTMLImageElement) {
  const w = image.naturalWidth,
    h = image.naturalHeight;
  if (h < w * 1.5) return;
  const sample = document.createElement("canvas");
  sample.width = 240;
  sample.height = Math.round((h * 240) / w);
  const ctx = sample.getContext("2d")!;
  ctx.drawImage(image, 0, 0, 240, sample.height);
  const pixels = ctx.getImageData(0, 0, 240, sample.height).data;
  let start = -1;
  for (let y = 0; y < sample.height; y++) {
    let dark = 0;
    for (let x = 12; x < 228; x++)
      if (pixels[(y * 240 + x) * 4 + 1] < 211) dark++;
    if (dark > 155) {
      if (start < 0) start = y;
      continue;
    }
    if (start > 0 && y - start > 96 && y - start < 310) {
      const mid = (y + start) >> 1;
      const bright = (x: number) => pixels[(mid * 240 + x) * 4 + 1] > 225;
      let left = 0,
        right = 239;
      while (left < 80 && bright(left)) left++;
      while (right > 160 && bright(right)) right--;
      if (left > 4 && right < 235 && right - left > 145) {
        const scale = w / 240;
        return {
          x: Math.round(left * scale),
          y: Math.round(start * scale),
          width: Math.round((right - left + 1) * scale),
          height: Math.round((y - start) * scale),
        };
      }
    }
    start = -1;
  }
}
// Rank horizontal and vertical table rules in a small preview. Subtotal
// rules and the money columns occupy the right side of an upright report.
export function orientation(image: HTMLImageElement) {
  const region = photoBounds(image);
  const width = region?.width ?? image.naturalWidth,
    height = region?.height ?? image.naturalHeight;
  const preview = document.createElement("canvas");
  const scale = Math.min(1, 640 / Math.max(width, height));
  const w = (preview.width = Math.max(1, Math.round(width * scale)));
  const h = (preview.height = Math.max(1, Math.round(height * scale)));
  const ctx = preview.getContext("2d")!;
  ctx.drawImage(
    image,
    region?.x ?? 0,
    region?.y ?? 0,
    width,
    height,
    0,
    0,
    w,
    h,
  );
  const data = ctx.getImageData(0, 0, w, h).data;
  const points: number[][] = [];
  for (let y = 3; y < h - 3; y++)
    for (let x = 3; x < w - 3; x++) {
      const p = (y * w + x) * 4 + 1;
      if (
        Math.max(
          Math.min(data[p - 12], data[p + 12]),
          Math.min(data[p - w * 12], data[p + w * 12]),
        ) -
          data[p] >
        19
      )
        points.push([x, y]);
    }
  function axis(vertical: boolean) {
    const length = vertical ? h : w,
      depth = vertical ? w : h;
    const scores = new Float32Array(depth);
    for (let k = -10; k <= 10; k++) {
      const counts = new Uint16Array(depth);
      for (const point of points) {
        const u = point[vertical ? 1 : 0],
          v = point[vertical ? 0 : 1];
        counts[Math.round(v + ((u - length / 2) * k) / 50)]++;
      }
      for (let i = 0; i < depth; i++)
        scores[i] = Math.max(scores[i], counts[i]);
    }
    const peaks: number[] = [];
    for (const i of Array.from(scores.keys()).sort(
      (a, b) => scores[b] - scores[a],
    )) {
      if (scores[i] < length * 0.25 || peaks.length === 12) break;
      if (peaks.every((p) => Math.abs(p - i) > 4)) peaks.push(i);
    }
    const lo = Math.min(...peaks),
      hi = Math.max(...peaks);
    // When only the header rules survive downsampling, include the body
    // instead of estimating direction from the title alone.
    const margin = hi - lo < depth * 0.2 ? depth * 0.3 : 0;
    let balance = 0;
    for (const point of points) {
      const u = point[vertical ? 1 : 0],
        v = point[vertical ? 0 : 1];
      if (v >= lo - margin && v <= hi + margin)
        balance += u > length / 2 ? 1 : -1;
    }
    return { score: peaks.reduce((n, p) => n + scores[p], 0), balance };
  }
  const horizontal = axis(false),
    vertical = axis(true);
  if (!vertical.score && !horizontal.score) return h > w ? -1 : 0;
  if (vertical.score > horizontal.score) return vertical.balance < 0 ? 1 : -1;
  return horizontal.balance < 0 ? 2 : 0;
}
