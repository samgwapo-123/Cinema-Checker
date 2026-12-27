// Rank horizontal and vertical table rules in a small preview. Subtotal
// rules and the money columns occupy the right side of an upright report.
export function orientation(image: HTMLImageElement) {
  const preview = document.createElement("canvas");
  const scale = Math.min(
    1,
    640 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const w = (preview.width = Math.max(
    1,
    Math.round(image.naturalWidth * scale),
  ));
  const h = (preview.height = Math.max(
    1,
    Math.round(image.naturalHeight * scale),
  ));
  const ctx = preview.getContext("2d")!;
  ctx.drawImage(image, 0, 0, w, h);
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
