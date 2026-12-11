import { describe, expect, it } from "vitest";
import { nextToastPhase } from "./toast-phase";

describe("toast phases", () => {
  it("shows an open toast, from any phase", () => {
    expect(nextToastPhase("gone", true, false)).toBe("shown");
    expect(nextToastPhase("leaving", true, false)).toBe("shown");
  });
  it("leaves, still mounted, when closed with an exit to play", () => {
    expect(nextToastPhase("shown", false, false)).toBe("leaving");
  });
  it("goes at once under reduced motion", () => {
    expect(nextToastPhase("shown", false, true)).toBe("gone");
  });
  it("stays gone", () => {
    expect(nextToastPhase("gone", false, false)).toBe("gone");
  });
});
