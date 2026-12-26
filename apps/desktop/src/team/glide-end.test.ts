import { describe, expect, it } from "vitest";
import { atEnd } from "./glide-end";

describe("atEnd", () => {
  it("is at the end within a line or two of it", () => {
    expect(atEnd(0, false, false)).toBe(true);
    expect(atEnd(40, true, true)).toBe(true);
  });

  it("stays at the end when a reply grew under the reader", () => {
    expect(atEnd(1015, false, true)).toBe(true);
  });

  it("leaves the end when the reader scrolls up", () => {
    expect(atEnd(300, true, true)).toBe(false);
  });

  it("is not back at the end until the reader scrolls there", () => {
    expect(atEnd(300, false, false)).toBe(false);
  });
});
