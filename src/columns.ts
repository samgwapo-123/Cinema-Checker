import type { locateRows } from "./numericBands.ts";
// Read category, admissions and gross independently. Fixed row pitch keeps
// skipped cells from moving all subsequent counts into the wrong showing.
export const pitch = 60;
export function columnImage(
  canvas: HTMLCanvasElement,
  rows: ReturnType<typeof locateRows>,
  mode: number,
) {
  if (rows.length < 4 || rows.length > 60) return;
  const out = document.createElement("canvas");
  out.width = [580, 180, 390][mode];
  out.height = pitch * rows.length;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, out.width, out.height);
  const w = canvas.width;
  rows.forEach(({ right, top, y }, i) => {
    const [l, r, dest] = [
      [-0.477, -0.29, 8],
      [-0.036, 0.015, 12],
      [0.042, 0.155, 12],
    ][mode];
    const width = (r - l) * w;
    ctx.drawImage(
      canvas,
      right + l * w,
      top - 5,
      width,
      y - top + 11,
      dest,
      i * pitch + 5,
      out.width - 2 * dest,
      46,
    );
  });
  // Enhance local edges on top of the shadow-corrected first pass.
  const image = ctx.getImageData(0, 0, out.width, out.height);
  const a = image.data.slice();
  const stride = 4 * out.width;
  for (let j = stride; j < a.length - stride; j += 4) {
    const mean = (a[j - stride] + a[j + stride] + a[j - 4] + a[j + 4]) / 4;
    const v = 255 - ((255 - a[j]) * 1.5 + (mean - a[j]) * 3 - 15);
    image.data[j] = image.data[j + 1] = image.data[j + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}
