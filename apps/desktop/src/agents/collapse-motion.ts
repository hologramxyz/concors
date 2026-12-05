/** The sidebar lists' motion (`.sidebar-collapse` in styles.css), which `Collapse` moves with. */
export const COLLAPSE_MS = 200;
export const COLLAPSE_EASE = cubicBezier(0.2, 0, 0, 1);

/** CSS's cubic-bezier() timing function: progress through time → progress of the motion. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const curve = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  return (x: number) => {
    if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 24; i++) {
      const t = (low + high) / 2;
      if (curve(x1, x2, t) < x) low = t;
      else high = t;
    }
    return curve(y1, y2, (low + high) / 2);
  };
}
