import { describe, expect, it } from "vitest";
import { pickDesignDirection } from "./direction";

// EXPLORATION ONLY: the design language switch on explore/design-language*.
describe("pickDesignDirection", () => {
  it("shows today's look when nothing was picked", () => {
    expect(pickDesignDirection(null, null)).toEqual({ direction: null, remember: undefined });
  });
  it("switches to and remembers a direction from the address", () => {
    expect(pickDesignDirection("linear", null)).toEqual({
      direction: "linear",
      remember: "linear",
    });
    expect(pickDesignDirection(" Soft ", "linear")).toEqual({
      direction: "soft",
      remember: "soft",
    });
  });
  it("keeps the remembered direction when the address names none", () => {
    expect(pickDesignDirection(null, "terminal")).toEqual({
      direction: "terminal",
      remember: undefined,
    });
  });
  it("forgets the direction for off or baseline", () => {
    expect(pickDesignDirection("off", "linear")).toEqual({ direction: null, remember: null });
    expect(pickDesignDirection("baseline", "soft")).toEqual({ direction: null, remember: null });
  });
  it("ignores unknown values on either side, the retired rounds' looks among them", () => {
    expect(pickDesignDirection("a", "terminal")).toEqual({
      direction: "terminal",
      remember: undefined,
    });
    expect(pickDesignDirection(null, "c")).toEqual({ direction: null, remember: undefined });
    expect(pickDesignDirection(null, "glass")).toEqual({ direction: null, remember: undefined });
    expect(pickDesignDirection("z", "soft")).toEqual({
      direction: "soft",
      remember: undefined,
    });
    expect(pickDesignDirection(null, "z")).toEqual({ direction: null, remember: undefined });
  });
});
