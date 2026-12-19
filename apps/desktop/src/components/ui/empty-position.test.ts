import { expect, it } from "vitest";
import { roomAbove } from "./empty-position";

it("puts the state in one place, whatever is above it", () => {
  const top = (above: number) => above + roomAbove(800, 200, above);
  expect([0, 40, 120, 284].map(top)).toEqual([300, 300, 300, 300]);
});

it("moves it down only past what would overlap it", () => {
  expect(300 + roomAbove(800, 200, 300)).toBe(316);
  expect(380 + roomAbove(800, 200, 380)).toBe(396);
});

it("keeps it inside a panel shorter than it", () => {
  expect(roomAbove(120, 200, 0)).toBe(0);
});
