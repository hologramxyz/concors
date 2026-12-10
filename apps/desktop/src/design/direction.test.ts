import { describe, expect, it } from "vitest";
import { pickDesignDirection } from "./direction";

// EXPLORATION ONLY: the design language switch on explore/design-language.
describe("pickDesignDirection", () => {
  it("shows today's look when nothing was picked", () => {
    expect(pickDesignDirection(null, null)).toEqual({ direction: null, remember: undefined });
  });
  it("switches to and remembers a direction from the address", () => {
    expect(pickDesignDirection("b", null)).toEqual({ direction: "b", remember: "b" });
    expect(pickDesignDirection(" C ", "a")).toEqual({ direction: "c", remember: "c" });
  });
  it("keeps the remembered direction when the address names none", () => {
    expect(pickDesignDirection(null, "a")).toEqual({ direction: "a", remember: undefined });
  });
  it("forgets the direction for off or baseline", () => {
    expect(pickDesignDirection("off", "a")).toEqual({ direction: null, remember: null });
    expect(pickDesignDirection("baseline", "c")).toEqual({ direction: null, remember: null });
  });
  it("ignores unknown values on either side", () => {
    expect(pickDesignDirection("z", "b")).toEqual({ direction: "b", remember: undefined });
    expect(pickDesignDirection(null, "z")).toEqual({ direction: null, remember: undefined });
  });
});
