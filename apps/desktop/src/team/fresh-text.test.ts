import { describe, expect, it } from "vitest";
import { freshLevel, FRESH_LEVELS, shiftOf } from "./fresh-text";

describe("shiftOf", () => {
  it("sees words added on the end", () => {
    expect(shiftOf("The checklist", "The checklist is in")).toEqual({ common: 13, end: 13 });
  });

  it("follows the text when markdown drops a character before the end", () => {
    // "*empty" was drawn with its asterisk; closing the emphasis removes it.
    const before = "is the *empty state";
    const now = "is the empty state copy.";
    const shift = shiftOf(before, now);
    expect(shift).toEqual({ common: 7, end: 18 });
    // What follows the old text starts exactly at the new words.
    expect(now.slice(shift?.end)).toBe(" copy.");
  });

  it("gives up when the old text is gone", () => {
    expect(shiftOf("Something else entirely", "A rewritten reply")).toBeNull();
  });
});

describe("freshLevel", () => {
  it("steps from dim to full over the length, then stops", () => {
    expect(freshLevel(0, 200)).toBe(0);
    expect(freshLevel(100, 200)).toBeGreaterThan(0);
    expect(freshLevel(199, 200)).toBeLessThanOrEqual(FRESH_LEVELS - 1);
    expect(freshLevel(200, 200)).toBeNull();
  });
});
