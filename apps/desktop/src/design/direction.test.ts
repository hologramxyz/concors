import { describe, expect, it } from "vitest";
import { pickDesignDirection } from "./direction";

// EXPLORATION ONLY: the design language switch on explore/design-language*.
describe("pickDesignDirection", () => {
  it("shows today's look when nothing was picked", () => {
    expect(pickDesignDirection(null, null)).toEqual({ direction: null, remember: undefined });
  });
  it("switches to and remembers a direction from the address", () => {
    expect(pickDesignDirection("glass", null)).toEqual({ direction: "glass", remember: "glass" });
    expect(pickDesignDirection(" Bright ", "glass")).toEqual({
      direction: "bright",
      remember: "bright",
    });
  });
  it("keeps the remembered direction when the address names none", () => {
    expect(pickDesignDirection(null, "midnight")).toEqual({
      direction: "midnight",
      remember: undefined,
    });
  });
  it("forgets the direction for off or baseline", () => {
    expect(pickDesignDirection("off", "glass")).toEqual({ direction: null, remember: null });
    expect(pickDesignDirection("baseline", "bright")).toEqual({ direction: null, remember: null });
  });
  it("ignores unknown values on either side, the retired a, b and c among them", () => {
    expect(pickDesignDirection("a", "midnight")).toEqual({
      direction: "midnight",
      remember: undefined,
    });
    expect(pickDesignDirection(null, "c")).toEqual({ direction: null, remember: undefined });
    expect(pickDesignDirection("z", "bright")).toEqual({
      direction: "bright",
      remember: undefined,
    });
    expect(pickDesignDirection(null, "z")).toEqual({ direction: null, remember: undefined });
  });
});
