// Follow each ruling outward from the centre. A fold changes its slope
// gradually, so search a narrow band around each predicted position.
export function traceRule(
  ink: Uint8Array,
  w: number,
  line: { y: number; slope: number },
) {
  const path = new Float32Array(w);
  const centre = w >> 1;
  for (const d of [-1, 1]) {
    let y = line.y,
      slope = line.slope * d;
    path[centre] = y;
    for (let x = centre; x + d * 16 >= 0 && x + d * 16 < w; x += d * 16) {
      let best = 0,
        next = y + slope * 16;
      for (let offset = -6; offset <= 6; offset++) {
        const delta = slope * 16 + offset;
        let score = -Math.abs(offset) * 220;
        for (let i = 1; i <= 16; i++) {
          const at = Math.round(y + (delta * i) / 16) * w + x + d * i;
          score += Math.max(
            ink[at] || 0,
            0.6 * (ink[at - w] || 0),
            0.6 * (ink[at + w] || 0),
          );
        }
        if (score > best) {
          best = score;
          next = y + delta;
        }
      }
      for (let i = 1; i <= 16; i++) path[x + i * d] = y + ((next - y) * i) / 16;
      slope = Math.max(-0.3, Math.min(0.3, (next - y) / 32 + slope / 2));
      y = next;
    }
  }
  return path;
}
