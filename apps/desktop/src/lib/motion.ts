import { primitive } from "@/design-system/tokens";

/**
 * Motion driven from code, on the same tokens as CSS (docs/design-system/motion.md). For a size
 * CSS cannot animate: a height that fits its content, two panes trading room.
 */
type Length = "fast" | "quick" | "base" | "slow";

/** A token's length in milliseconds, arriving or leaving. */
export function duration(length: Length, leaving = false) {
  return Number.parseInt(primitive.motion.duration[leaving ? (`${length}-out` as const) : length]);
}

/** Size and place move on this curve, either way. */
export const moveCurve = curveOf(primitive.motion.easing.move);

/**
 * A fold, card or row closing leaves on this one: on the move curve nearly all of so short a closing
 * would fall in its middle three or four frames.
 */
export const leaveCurve = curveOf(primitive.motion.easing.in);

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Calls `frame` on every frame with how far the move is (on the move curve) and how much time has
 * passed, both 0 to 1, ending on 1, 1 and then `done`. Reduced motion goes straight there. Returns
 * what stops it where it is. `since` is when it began, for one that carries on the time of a move
 * it replaces.
 */
export function move(
  milliseconds: number,
  frame: (progress: number, time: number) => void,
  done?: () => void,
  curve = moveCurve,
  since?: number,
) {
  if (reducedMotion()) {
    frame(1, 1);
    done?.();
    return () => undefined;
  }
  frame(0, 0);
  const start = since ?? performance.now();
  let request = requestAnimationFrame(function step(now) {
    const time = Math.min(1, Math.max(0, (now - start) / milliseconds));
    frame(curve(time), time);
    if (time < 1) request = requestAnimationFrame(step);
    else done?.();
  });
  return () => cancelAnimationFrame(request);
}

/** Appearing: fast at first, settling at the end. */
export const outCurve = curveOf(primitive.motion.easing.out);

/**
 * How visible what is inside a moving size is: it fades in over the last two thirds of an opening,
 * and out with the size over the whole of a closing, from `from`, which is where it was. Opening, it is
 * never quite gone, so the browser draws it before the move rather than in the middle of it.
 */
export function contentOpacity(opening: boolean, time: number, from: number) {
  if (!opening) return from * (1 - time ** 1.25);
  return Math.max(0.01, from + (1 - from) * outCurve(Math.max(0, (time - 1 / 3) * 1.5)));
}

/** CSS's cubic-bezier() timing function: progress through time → progress of the motion. */
function curveOf(css: string) {
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = (css.match(/-?[\d.]+(?=[,)])/g) ?? []).map(Number);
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
