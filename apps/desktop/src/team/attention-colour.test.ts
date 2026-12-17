import { DEFAULT_APPEARANCE } from "@concors/supervisor-character";
import { expect, it } from "vitest";
import { contrastRatio, perceivedContrast } from "@/theme/color-math";
import { primitive, resolveSemantic } from "@/design-system/tokens";
import { attentionMarkOnLight, attentionPill, PILL_LC } from "./attention-colour";
import { BOT_PALETTES, supervisorRgb } from "./bot-palette";

const { ink, white } = primitive.color;
const hex = (rgb: readonly number[]) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

it("measures perceived contrast as APCA does", () => {
  // The reference pairs its authors publish.
  for (const [text, background, lc] of [
    ["#000000", "#ffffff", 106.04],
    ["#ffffff", "#000000", 107.88],
    ["#888888", "#ffffff", 63.06],
    ["#ffffff", "#888888", 68.54],
  ] as const)
    expect(perceivedContrast(text, background)).toBeCloseTo(lc, 1);
});

it("keeps the default tokens on the default Supervisor's colour", () => {
  const { yellow } = primitive.color;
  expect(yellow[500]).toBe(hex(supervisorRgb()));
  expect(attentionPill(supervisorRgb())).toEqual({ fill: yellow[500], text: ink });
  expect(yellow.mark).toBe(attentionMarkOnLight(supervisorRgb()));
});

it("takes the colour of a saved look, and the default's for a bad one", () => {
  expect(hex(supervisorRgb({ ...DEFAULT_APPEARANCE, palette: "blue" }))).toBe("#336aff");
  expect(supervisorRgb({ palette: "no such colour" })).toEqual(supervisorRgb());
});

it("puts ink or white on the pill in each bot colour, whichever reads better, at 60 or more", () => {
  for (const { label, rgb } of BOT_PALETTES) {
    const { fill, text } = attentionPill(rgb);
    const other = text === ink ? white : ink;
    expect(perceivedContrast(text, fill), label).toBeGreaterThanOrEqual(PILL_LC);
    expect(perceivedContrast(text, fill), label).toBeGreaterThan(perceivedContrast(other, fill));
  }
});

it("darkens only the pills neither reaches 60 on, and only just", () => {
  const changed = BOT_PALETTES.filter(({ rgb }) => attentionPill(rgb).fill !== hex(rgb));
  expect(changed.map(({ label }) => label)).toEqual(["Stone", "Sky", "Pink", "Orange"]);
  for (const { label, rgb } of changed)
    expect(perceivedContrast(white, attentionPill(rgb).fill), label).toBeLessThan(PILL_LC + 1);
});

it("keeps the small mark at 3:1 in light and dark", () => {
  for (const { rgb } of BOT_PALETTES) {
    const { canvas } = resolveSemantic("light");
    expect(contrastRatio(attentionMarkOnLight(rgb), canvas)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(hex(rgb), resolveSemantic("dark").canvas)).toBeGreaterThanOrEqual(3);
  }
});
