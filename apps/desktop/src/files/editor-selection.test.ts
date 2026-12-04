import { expect, it } from "vitest";
import { clampCaret } from "./editor-selection";

it("clamps a collapsed caret without splitting a Unicode surrogate pair", () => {
  const text = "a😀b";
  expect(clampCaret(text, 2)).toBe(1);
  expect(clampCaret(text, 3)).toBe(3);
  expect(clampCaret(text, 0)).toBe(0);
  expect(clampCaret(text, 9)).toBe(text.length);
});
