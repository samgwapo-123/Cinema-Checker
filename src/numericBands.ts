// Backup for folded distributor forms. Locate rows by the Admits column,
// then match isolated digits to rendered glyphs at several ink thresholds.
// These are candidates only. Require independent totals before using them.
type Band = { top: number; left: number; right: number; y: number };
export function locateRows(c: HTMLCanvasElement, wideHeader = false) {
  const w = c.width,
    h = c.height;
  // A crop that includes the From/Until header has a larger left margin
  // variation. Keep the first gross digits outside the Admits window.
  const start = Math.floor((wideHeader ? 0.555 : 0.59) * w),
    span = Math.ceil((wideHeader ? 0.645 : 0.68) * w) - start;
  const image = c.getContext("2d")!.getImageData(start, 0, span, h).data;
  const rows: Band[] = [];
  for (let y = Math.floor(h * (wideHeader ? 0.24 : 0.17)); y < h; y++) {
    let xs = [];
    for (let x = start; x < start + span; x++)
      if (image[(y * span + x - start) * 4] < 200) xs.push(x);
    if (xs.length < 3 || xs.length > w * 0.05) continue;
    let last = rows.at(-1);
    if (!last || y > last.y + 4) {
      last = { top: y, y, left: w, right: 0 };
      rows.push(last);
    }
    last.y = y;
    last.left = Math.min(last.left, xs[0]);
    last.right = Math.max(last.right, xs.at(-1)!);
  }
  const lines = rows.filter((a) => a.y - a.top > 10);

  // "Admits" can be mistaken for a count above the date row. Discard
  // only an isolated heading, separated by more than three digit heights.
  if (
    lines.length > 4 &&
    lines[1].top - lines[0].y > 3 * (lines[1].y - lines[1].top)
  )
    lines.shift();
  if (lines.length < 4 || lines.length > 100) return [];
  return lines;
}
export function numericBands(c: HTMLCanvasElement, wideHeader = false) {
  return readNumbers(c, locateRows(c, wideHeader));
}
function readNumbers(c: HTMLCanvasElement, lines: Band[]) {
  const w = c.width,
    ctx = c.getContext("2d")!;
  const tmp = document.createElement("canvas");
  tmp.width = 80;
  tmp.height = 80;
  const font = tmp.getContext("2d")!;
  function norm(
    data: Uint8Array,
    width: number,
    start: number,
    end: number,
    top: number,
    bot: number,
    cut: number,
  ) {
    let x0 = end,
      x1 = start,
      y0 = bot,
      y1 = top;
    for (let y = top; y <= bot; y++)
      for (let x = start; x <= end; x++)
        if (data[y * width + x] > cut) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    const vec = new Float32Array(12 * 16);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i =
          Math.floor(((x - x0 + 0.5) * 12) / (x1 - x0 + 1)) +
          12 * Math.floor(((y - y0 + 0.5) * 16) / (y1 - y0 + 1));
        vec[i] += data[y * width + x];
      }
    const smooth = vec.map(
      (n, i) =>
        4 * n +
        2 *
          ((vec[i - 1] || 0) +
            (vec[i + 1] || 0) +
            (vec[i + 12] || 0) +
            (vec[i - 12] || 0)) +
        (vec[i - 11] || 0) +
        (vec[i + 11] || 0) +
        (vec[i - 13] || 0) +
        (vec[i + 13] || 0),
    );
    const len = Math.hypot(...smooth);
    return smooth.map((v) => v / len);
  }
  const templates: Float32Array[] = [];
  for (const style of ["bold ", ""])
    for (let n = 0; n < 10; n++) {
      font.fillStyle = "white";
      font.fillRect(0, 0, 80, 80);
      font.fillStyle = "black";
      font.font = style + "60px Arial";
      font.fillText(String(n), 10, 65);
      const p = font.getImageData(0, 0, 80, 80).data;
      templates.push(
        norm(
          Uint8Array.from({ length: 6400 }, (_, i) => 255 - p[i * 4]),
          80,
          0,
          79,
          0,
          79,
          128,
        ),
      );
    }
  return lines.map(({ right, top, y }, index) => {
    const height = y - top + 1;
    const x0 = right - Math.round(w * 0.075),
      width = Math.round(w * 0.225);
    const p = ctx.getImageData(x0, top - 3, width, height + 6).data;
    const data = Uint8Array.from(
      { length: width * height },
      (_, i) =>
        255 -
        p[(i + 3 * width + Math.round((i / width - height / 2) * 0.14)) * 4],
    );
    function read(a: number, b: number, threshold: number) {
      let digits = "",
        part: number[] = [];

      for (let x = a; x <= b; x++) {
        let n = 0;
        for (let j = 0; j < height; j++)
          if (data[j * width + x] > threshold) n++;
        if (n > height * 0.14) {
          part.push(x);
          continue;
        }
        if (!part.length) continue;
        if (
          part.length > height * 0.21 &&
          part.some(
            (x) =>
              data[Math.floor(height * 0.45) * width + x] > threshold ||
              data[Math.floor(height * 0.32) * width + x] > threshold,
          )
        ) {
          const count = Math.max(1, Math.round(part.length / (height * 0.72)));
          for (let i = 0; i < count; i++) {
            const vec = norm(
              data,
              width,
              part[0] + Math.round((part.length * i) / count),
              part[0] + Math.round((part.length * (i + 1)) / count) - 1,
              0,
              height - 1,
              threshold,
            );
            const scores = templates.map((t) =>
              t.reduce((sum, v, j) => sum + v * vec[j], 0),
            );
            digits += scores.indexOf(Math.max(...scores)) % 10;
          }
        }
        part = [];
      }
      return digits;
    }
    const boundary = Math.round(w * 0.107);
    // The two footer lines often have lighter ink than the detail rows.
    const thresholds =
      index >= lines.length - 2
        ? [15, 25, 35, 45, 60, 85, 110]
        : [25, 45, 60, 85, 110];
    return thresholds.map((t) => ({
      count: read(0, boundary, t),
      gross: read(boundary, width - 1, t),
    }));
  });
}
