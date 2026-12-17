import { expect, it, vi } from "vitest";
import { firstBelow } from "./message-geometry";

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
