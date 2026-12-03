// Cosmetic surface motion only. Pickups still belong to their original tiles.
export const ORB_HOVER = 0.28;
export const ORB_HOP_SECONDS = 0.92;
const clamp01 = x => Math.min(1, Math.max(0, x));

export function orbHopInto(out, seconds, phase, amount, compact) {
  const cycle = seconds / ORB_HOP_SECONDS + phase;
  const p = cycle - Math.floor(cycle);
  // A short contact beat separates the arcs. The parabolic flight rises fast
  // and hangs near the apex; the slight squash sells the landing.
  const air = clamp01((p - 0.09) / 0.82);
  const arc = 4 * air * (1 - air);
  const near = clamp01(Math.min(p, 1 - p) / 0.16);
  const land = 1 - near * near * (3 - 2 * near);
  out.hover = ORB_HOVER + amount * (-0.05 + (compact ? 0.22 : 0.32) * arc);
  out.width = 1 + amount * 0.08 * land;
  out.height = 1 + amount * (0.07 * arc - 0.16 * land);
  return out;
}
