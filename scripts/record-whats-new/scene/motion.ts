// The design system's motion tokens as functions of time, so a scene drawn frame by frame moves
// exactly as the app's transitions do. No curve or length of its own: each comes from tokens.ts.
import { primitive } from "@/design-system/tokens";

type Duration = keyof typeof primitive.motion.duration;
type Easing = keyof typeof primitive.motion.easing;

/** A duration token in milliseconds. */
export const ms = (token: Duration) => parseFloat(primitive.motion.duration[token]);

/** A cubic-bezier easing token as a function from 0..1 to 0..1. */
export function curve(token: Easing): (x: number) => number {
  const [x1, y1, x2, y2] = (primitive.motion.easing[token].match(/[\d.]+/g) ?? []).map(Number);
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined)
    throw new Error(`Not a cubic-bezier: ${token}`);
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    // The curve's x rises with s, so halving finds the s for x.
    let [low, high] = [0, 1];
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (at(x1, x2, mid) < x) low = mid;
      else high = mid;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

/** How far a change from `start` lasting `token` has come at `t`, eased by `easing`. */
export function progress(t: number, start: number, token: Duration, easing: Easing) {
  return curve(easing)((t - start) / ms(token));
}

export const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
