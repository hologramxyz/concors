import { expect, it } from "vitest";
import { primitive } from "@/design-system/tokens";
import { contrastRatio, mixColor } from "@/theme/color-math";
import { hex } from "./attention-colour";
import { BOT_PALETTES } from "./bot-palette";
import { sendArrow } from "./send-colour";

const { ink, white } = primitive.color;

it("puts an arrow of 3:1 or more on every bot colour, at rest, hovered and pressed", () => {
  for (const { label, rgb } of BOT_PALETTES)
    // The shares of ink in styles.css ([data-bot-send]).
    for (const share of [0, 0.06, 0.12])
      expect(
        contrastRatio(sendArrow(rgb), mixColor(hex(rgb), ink, share)),
        `${label} ${share}`,
      ).toBeGreaterThanOrEqual(3);
});

it("keeps white on the darker colours and ink on the lighter", () => {
  const withArrow = (arrow: string) =>
    BOT_PALETTES.filter(({ rgb }) => sendArrow(rgb) === arrow).map(({ label }) => label);
  expect(withArrow(white)).toEqual(["Olive", "Terracotta", "Blue", "Violet", "Red"]);
  expect(withArrow(ink)).toEqual(["Yellow", "Stone", "Sky", "Pink", "Lime", "Orange", "Green"]);
});
