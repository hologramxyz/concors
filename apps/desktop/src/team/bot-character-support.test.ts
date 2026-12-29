import { describe, expect, it } from "vitest";
import { drawnInSoftware } from "./bot-character-support";

describe("drawnInSoftware", () => {
  it("is true for a renderer that draws on the processor", () => {
    expect(
      drawnInSoftware(
        "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      ),
    ).toBe(true);
    expect(drawnInSoftware("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(drawnInSoftware("Microsoft Basic Render Driver")).toBe(true);
  });

  it("is false for a graphics card", () => {
    expect(
      drawnInSoftware("ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)"),
    ).toBe(false);
    expect(drawnInSoftware("Adreno (TM) 740")).toBe(false);
    expect(drawnInSoftware("")).toBe(false);
  });
});
