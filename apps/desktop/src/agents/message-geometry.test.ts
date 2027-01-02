import { expect, it, vi } from "vitest";
import { firstBelow, heldTop } from "./message-geometry";

it("distinguishes partially visible rows from prompts starting below the reading line", () => {
  const rows = [0, 15.5, 15.5, 92, 110].map((top, i, offsets) => ({
    getBoundingClientRect: () => ({ top, bottom: offsets[i + 1] ?? 210 }),
  }));
  expect(firstBelow(rows, -1, "top")).toBe(0);
  expect(firstBelow(rows, 15.5, "bottom")).toBe(2);
  expect(firstBelow(rows, 15.5, "top")).toBe(3);
  expect(firstBelow(rows, 209, "bottom")).toBe(4);
  expect(firstBelow(rows, 210, "bottom")).toBe(rows.length);
  expect(firstBelow([], 0, "top")).toBe(0);
});

it("locates a message near the end of a full window within eight layout reads", () => {
  const measure = vi.fn((i: number) => ({ top: i * 40, bottom: (i + 1) * 40 }));
  const rows = Array.from({ length: 240 }, (_, i) => ({ getBoundingClientRect: () => measure(i) }));
  expect(firstBelow(rows, 9300, "bottom")).toBe(232);
  expect(measure.mock.calls.length).toBeLessThanOrEqual(8);
});

it("keeps the line being read in place when a paragraph is rewrapped to another width", () => {
  const saved = { top: -300, width: 400, height: 900, line: 0 };
  // A third of the paragraph was above the fold, and still is at its new height.
  expect(heldTop(saved, { width: 640, height: 600 })).toBe(-200);
  expect(heldTop({ ...saved, top: -200, width: 640, height: 600 }, saved)).toBe(-300);
  // Two lines that became four, cut 7px into the last: still cut 7px into the last, both ways.
  const lines = { top: -31, width: 640, height: 48, line: 24 };
  expect(heldTop(lines, { width: 400, height: 96 })).toBe(-79);
  expect(heldTop({ ...lines, top: -79, width: 400, height: 96 }, lines)).toBe(-31);
  // Cut in an earlier line, the lines before the last share what they became.
  expect(heldTop({ ...lines, top: -12 }, { width: 400, height: 96 })).toBe(-36);
  expect(heldTop({ ...lines, top: -36, width: 400, height: 96 }, lines)).toBe(-12);
  // A reply still being written grows below the reader.
  expect(heldTop(saved, { width: 400, height: 1200 })).toBe(-300);
  // Code that does not rewrap keeps its height, and so its top.
  expect(heldTop(saved, { width: 640, height: 900 })).toBe(-300);
  // What starts on screen is held by its top.
  expect(heldTop({ ...saved, top: 24 }, { width: 640, height: 600 })).toBe(24);
});
