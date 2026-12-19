import { expect, it } from "vitest";
import { settleCurve } from "./sidebar-gesture";

/** The speed a curve starts at: the slope of its first handle. */
const startOf = (curve: string) => {
  const [x = 0, y = 0] = (curve.match(/[\d.]+(?=,)/g) ?? []).map(Number);
  return y / x;
};

it("settles a swipe from the finger's speed, and never from a stop", () => {
  expect(startOf(settleCurve(2.4))).toBeCloseTo(2.4, 1);
  // Let go of at rest, or moving back: it still sets off at once.
  expect(startOf(settleCurve(0))).toBe(1);
  expect(startOf(settleCurve(-3))).toBe(1);
  // A flick faster than the curve can draw keeps the handle inside it.
  expect(settleCurve(20)).toBe("cubic-bezier(0.050, 1.000, 0.2, 1)");
});
