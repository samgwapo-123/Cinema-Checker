// Work on a small preview for framing and a native-resolution tile for focus.
export function assessFrame(
  preview: Uint8ClampedArray,
  width: number,
  focus: Uint8ClampedArray,
  focusWidth: number,
) {
  let light = 0,
    edges = 0;
  const tiles = new Uint16Array(24);
  const height = preview.length / (4 * width);
  for (let y = 2; y < height - 2; y += 2)
    for (let x = 2; x < width - 2; x += 2) {
      const i = (y * width + x) * 4 + 1;
      light += preview[i];
      if (
        Math.max(
          Math.abs(preview[i + 8] - preview[i - 8]),
          Math.abs(preview[i + 8 * width] - preview[i - 8 * width]),
        ) > 23
      ) {
        edges++;
        tiles[Math.floor((4 * y) / height) * 6 + Math.floor((6 * x) / width)]++;
      }
    }
  const samples = ((width - 4) * (height - 4)) / 4;
  if (light / samples < 65) return "dark";
  if (light / samples > 248 && edges / samples < 0.01) return "glare";
  let energy = 0,
    detail = 0;
  const stride = focusWidth * 4;
  for (let i = stride + 5; i < focus.length - stride - 4; i += 4) {
    if (i % stride < 4 || i % stride >= stride - 4) continue;
    const dx = focus[i - 4] - focus[i + 4],
      dy = focus[i - stride] - focus[i + stride];
    if (Math.abs(dx) + Math.abs(dy) < 18) continue;
    energy += dx * dx + dy * dy;
    const lap =
      4 * focus[i] -
      focus[i - 4] -
      focus[i + 4] -
      focus[i - stride] -
      focus[i + stride];
    detail += lap * lap;
  }
  if (energy > 0 && detail / energy < 0.12) return "blur";
  if (
    tiles.filter((n) => n > 12).length < 8 ||
    edges / samples < 0.017 ||
    !energy
  )
    return "small";
  return "ready";
}
export const advice = {
  dark: "Too dark — add light or move out of shadow",
  glare: "Too bright — tilt away from glare",
  blur: "Image blurry — hold steady and let the camera focus",
  small: "Move closer — fill the frame with the ticket table",
  ready: "Good quality — ready to scan",
};
export const maxSide = 3264;
export function captureScale(width: number, height: number) {
  return Math.min(
    1,
    maxSide / Math.max(width, height),
    Math.sqrt(8000000 / (width * height)),
  );
}
