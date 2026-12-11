import { describe, expect, it } from "vitest";
import { pickDesignDirection, pickDesignPalette } from "./direction";

// EXPLORATION ONLY: the design language switch on explore/design-language*.
describe("pickDesignDirection", () => {
  it("shows today's look when nothing was picked", () => {
    expect(pickDesignDirection(null, null)).toEqual({ direction: null, remember: undefined });
  });
  it("switches to and remembers a direction from the address", () => {
    expect(pickDesignDirection("soft", null)).toEqual({ direction: "soft", remember: "soft" });
    expect(pickDesignDirection(" Soft ", null)).toEqual({ direction: "soft", remember: "soft" });
  });
  it("keeps the remembered direction when the address names none", () => {
    expect(pickDesignDirection(null, "soft")).toEqual({ direction: "soft", remember: undefined });
  });
  it("forgets the direction for off or baseline", () => {
    expect(pickDesignDirection("off", "soft")).toEqual({ direction: null, remember: null });
    expect(pickDesignDirection("baseline", "soft")).toEqual({ direction: null, remember: null });
  });
  it("ignores unknown values on either side, the retired rounds' looks among them", () => {
    expect(pickDesignDirection("linear", "soft")).toEqual({
      direction: "soft",
      remember: undefined,
    });
    expect(pickDesignDirection(null, "terminal")).toEqual({ direction: null, remember: undefined });
    expect(pickDesignDirection(null, "glass")).toEqual({ direction: null, remember: undefined });
    expect(pickDesignDirection(null, "z")).toEqual({ direction: null, remember: undefined });
  });
});

describe("pickDesignPalette", () => {
  it("is Signal when nothing was picked", () => {
    expect(pickDesignPalette(null, null)).toEqual({ palette: "signal", remember: undefined });
  });
  it("switches to and remembers a palette from the address", () => {
    expect(pickDesignPalette(" Signal ", "cobalt")).toEqual({
      palette: "signal",
      remember: "signal",
    });
  });
  it("keeps the remembered palette, and ignores unknown values", () => {
    expect(pickDesignPalette(null, "cobalt")).toEqual({ palette: "cobalt", remember: undefined });
    expect(pickDesignPalette("teal", "mono")).toEqual({ palette: "mono", remember: undefined });
    expect(pickDesignPalette(null, "petrol")).toEqual({ palette: "signal", remember: undefined });
  });
});
