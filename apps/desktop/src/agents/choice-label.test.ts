import { describe, expect, it } from "vitest";
import { withoutRecommended } from "./choice-label";

describe("withoutRecommended", () => {
  it("leaves out a trailing (Recommended), in either case", () => {
    expect(withoutRecommended("Keep it (Recommended)")).toBe("Keep it");
    expect(withoutRecommended("Keep it (recommended) ")).toBe("Keep it");
  });
  it("keeps every other label as it is", () => {
    expect(withoutRecommended("Keep it")).toBe("Keep it");
    expect(withoutRecommended("(Recommended) first")).toBe("(Recommended) first");
    expect(withoutRecommended("(Recommended)")).toBe("(Recommended)");
  });
});
