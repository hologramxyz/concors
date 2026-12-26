import { describe, expect, it } from "vitest";
import { atEnd, goesBack } from "./glide-end";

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
    expect(atEnd(40, true, false)).toBe(false);
    expect(atEnd(0, true, false)).toBe(true);
    expect(atEnd(40, false, false)).toBe(true);
  });
});

describe("goesBack", () => {
  it("is the wheel turned up, a drag, or a key that goes up", () => {
    expect(goesBack({ type: "wheel", deltaY: -40 })).toBe(true);
    expect(goesBack({ type: "touchmove" }, 12)).toBe(true);
    expect(goesBack({ type: "keydown", key: "PageUp" })).toBe(true);
  });

  it("is not the wheel turned down, a drag up or any other key", () => {
    expect(goesBack({ type: "wheel", deltaY: 40 })).toBe(false);
    expect(goesBack({ type: "touchmove" }, -12)).toBe(false);
    expect(goesBack({ type: "touchstart" }, 12)).toBe(false);
    expect(goesBack({ type: "keydown", key: "ArrowDown" })).toBe(false);
    expect(goesBack({ type: "keydown", key: "a" })).toBe(false);
  });
});
