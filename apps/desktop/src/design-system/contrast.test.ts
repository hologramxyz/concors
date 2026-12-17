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
      "glass-rim",
      "glass-rim-1x",
      "glass-rim-width",
      "glass-shade",
      "floating-edge",
      "glass-blur",
      "glass-saturate",
      "glass-brighten",
      // The ink every text strength, fill and line mixes from; the mixes are measured.
      "text-ink",
      "divider",
      "border-default",
      "border-subtle",
      "border-control",
      "border-hover",
      "scrim",
      "shadow-floating",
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

  it("marks a field by its fill and reaches 3:1 only at the focus edge", () => {
    const fields = report.filter((result) => result.use.startsWith("Field"));
    for (const mode of ["light", "dark"] as const) {
      const fills = fields.filter((r) => r.mode === mode && r.fg === "fill-control");
      const focus = fields.filter((r) => r.mode === mode && r.fg === "focus-ring");
      expect(fills.map((r) => r.bg).sort()).toEqual(
        ["canvas", "glass-solid", "surface", "surface-raised", "surface-sunken"].sort(),
      );
      // The fill shows at least as clearly as a card against the page.
      for (const fill of fills)
        expect(fill.ratio, `${mode} ${fill.bg}`).toBeGreaterThanOrEqual(1.08);
      expect(focus).toHaveLength(5);
      for (const edge of focus)
        expect(edge.ratio, `${mode} ${edge.over}`).toBeGreaterThanOrEqual(3);
    }
    // The rest edge is a line, not a 3:1 outline.
    expect(fields.some((r) => r.fg === "border-default" || r.fg === "border-hover")).toBe(false);
  });

  it("composites translucent tokens before measuring", () => {
    expect(opaqueToken("fill-active", "light", "#ffffff")).not.toBe("#ffffff");
    expect(opaqueToken("glass", "dark", "#000000")).toMatch(/^#[0-9a-f]{6}$/);
  });
});
