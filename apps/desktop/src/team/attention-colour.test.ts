import { expect, it } from "vitest";
import { contrastRatio } from "@/theme/color-math";
import { resolveSemantic } from "@/design-system/tokens";
import { attentionMarkOnLight, attentionText } from "./attention-colour";
import { BOT_PALETTES } from "./bot-palette";

const hex = (rgb: readonly number[]) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

it("reads at 4.5:1 on every bot colour but Terracotta, which neither ink nor white reaches", () => {
  const short = BOT_PALETTES.filter(
    ({ rgb }) => contrastRatio(attentionText(rgb), hex(rgb)) < 4.5,
  ).map(({ label, rgb }) => [label, contrastRatio(attentionText(rgb), hex(rgb)).toFixed(2)]);
  expect(short).toEqual([["Terracotta", "4.49"]]);
});

it("keeps the small mark at 3:1 in light and dark", () => {
  for (const { rgb } of BOT_PALETTES) {
    const { canvas } = resolveSemantic("light");
    expect(contrastRatio(attentionMarkOnLight(rgb), canvas)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(hex(rgb), resolveSemantic("dark").canvas)).toBeGreaterThanOrEqual(3);
  }
});
