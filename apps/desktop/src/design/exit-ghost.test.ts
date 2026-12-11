import { describe, expect, it } from "vitest";
import { cssTimeMs } from "./exit-ghost";

// EXPLORATION ONLY: the design looks' exit clock, read from their token.
describe("cssTimeMs", () => {
  it("reads milliseconds and seconds", () => {
    expect(cssTimeMs("160ms")).toBe(160);
    expect(cssTimeMs(" 0.2s ")).toBe(200);
  });
  it("treats no time, zero and anything unreadable as no exit", () => {
    expect(cssTimeMs("")).toBe(0);
    expect(cssTimeMs("0ms")).toBe(0);
    expect(cssTimeMs("-5ms")).toBe(0);
    expect(cssTimeMs("var(--x)")).toBe(0);
  });
});
