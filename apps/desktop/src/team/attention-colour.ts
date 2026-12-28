import type { CSSProperties } from "react";
import { primitive, resolveSemantic } from "@/design-system/tokens";
import { contrastRatio, mixColor, perceivedContrast } from "@/theme/color-math";

export type Rgb = readonly [number, number, number];

export const hex = (rgb: Rgb) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** What a pill's label needs to read well: the lightness contrast Lc of APCA. */
export const PILL_LC = 60;

/**
 * Attention's pill in Supervisor's colour: its fill and the ink or white on it, whichever reads better by perceived
 * contrast. Where neither reaches PILL_LC the pill, and only the pill, has as little ink mixed into
 * its fill as that takes.
 */
export function attentionPill(rgb: Rgb): { fill: string; text: string } {
  const { ink, white } = primitive.color;
  for (let share = 0; ; share += 0.005) {
    const fill = mixColor(hex(rgb), ink, share);
    const text = perceivedContrast(ink, fill) >= perceivedContrast(white, fill) ? ink : white;
    if (perceivedContrast(text, fill) >= PILL_LC) return { fill, text };
  }
}

/**
 * The colour for a small mark on light: the colour itself where it reaches 3:1 on the canvas, else
 * with as much ink in it as that takes. The default yellow's is the token color.yellow.mark.
 */
export function attentionMarkOnLight(rgb: Rgb): string {
  const canvas = resolveSemantic("light").canvas;
  for (let share = 0; share < 1; share += 0.01) {
    const mark = mixColor(hex(rgb), primitive.color.ink, share);
    if (contrastRatio(mark, canvas) >= 3) return mark;
  }
  return primitive.color.ink;
}

/** What [data-attention-colour] (styles.css) takes the attention tokens from. */
export const attentionVars = (rgb: Rgb) => {
  const { fill, text } = attentionPill(rgb);
  return {
    "--attention-colour": hex(rgb),
    "--attention-fill": fill,
    "--attention-text": text,
    "--attention-mark": attentionMarkOnLight(rgb),
  } as CSSProperties;
};
