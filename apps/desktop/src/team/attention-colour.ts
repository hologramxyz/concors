import type { CSSProperties } from "react";
import { primitive, resolveSemantic } from "@/design-system/tokens";
import { contrastRatio, mixColor } from "@/theme/color-math";

type Rgb = readonly [number, number, number];

const hex = (rgb: Rgb) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Ink or white on a bot's colour, whichever reads better. */
export function attentionText(rgb: Rgb): string {
  const { ink, white } = primitive.color;
  return contrastRatio(ink, hex(rgb)) >= contrastRatio(white, hex(rgb)) ? ink : white;
}

/**
 * A bot's colour for a small mark on light: the colour itself where it reaches 3:1 on the canvas,
 * else with as much ink in it as that takes, as the app's amber is to its yellow.
 */
export function attentionMarkOnLight(rgb: Rgb): string {
  const canvas = resolveSemantic("light").canvas;
  for (let share = 0; share < 1; share += 0.01) {
    const mark = mixColor(hex(rgb), primitive.color.ink, share);
    if (contrastRatio(mark, canvas) >= 3) return mark;
  }
  return primitive.color.ink;
}

/** What gives the attention tokens a bot's colour for everything inside (styles.css). */
export const attentionVars = (rgb: Rgb) =>
  ({
    "--bot-attention": hex(rgb),
    "--bot-attention-text": attentionText(rgb),
    "--bot-attention-mark": attentionMarkOnLight(rgb),
  }) as CSSProperties;
