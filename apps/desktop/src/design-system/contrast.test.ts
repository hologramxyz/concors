import { describe, expect, it } from "vitest";
import { ALL_SEMANTIC, MEASURED, contrastReport, opaqueToken } from "./contrast";

describe("semantic token contrast", () => {
  const report = contrastReport();

  it.each(report.map((result) => [result.mode, result.fg, result.bg, result] as const))(
    "%s: %s on %s passes",
    (_mode, _fg, _bg, result) => {
      expect(
        result.ratio,
        `${result.use}: ${result.ratio}:1, needs ${result.needs}:1`,
      ).toBeGreaterThanOrEqual(result.needs);
    },
  );

  it("measures every colour token that text or a control is drawn in or on", () => {
    // Tokens that are not a text or control colour: surfaces' own effects and lines, which the
    // design system keeps faint on purpose (spacing over lines), and the scrim.
    const notMeasured = new Set([
      "glass",
      "glass-edge",
      "glass-blur",
      "glass-saturate",
      // The ink every text strength, fill and line mixes from; the mixes are measured.
      "text-ink",
      "fill-control",
      "divider",
      "border-default",
      "border-subtle",
      "border-control",
      "scrim",
      "shadow-floating",
      "edge-fade",
      "selection",
    ]);
    for (const token of ALL_SEMANTIC)
      if (!notMeasured.has(token)) expect(MEASURED, token).toContain(token);
  });

  it("keeps the disabled fill neutral grey, never a faded brand colour", () => {
    for (const mode of ["light", "dark"] as const) {
      const hex = opaqueToken("surface-disabled", mode, "#808080");
      const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(Math.max(...channels) - Math.min(...channels), `${mode} ${hex}`).toBeLessThanOrEqual(
        4,
      );
    }
  });

  it("composites translucent tokens before measuring", () => {
    expect(opaqueToken("fill-active", "light", "#ffffff")).not.toBe("#ffffff");
    expect(opaqueToken("glass", "dark", "#000000")).toMatch(/^#[0-9a-f]{6}$/);
  });
});
