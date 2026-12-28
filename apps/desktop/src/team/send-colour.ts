import type { CSSProperties } from "react";
import { primitive } from "@/design-system/tokens";
import { contrastRatio, perceivedContrast } from "@/theme/color-math";
import { hex, type Rgb } from "./attention-colour";

/** What an icon needs against the fill it stands on (WCAG 2, the parts of a control). */
const ICON_RATIO = 3;

/**
 * The arrow on Send in a bot's colour: ink or white, whichever reads better by perceived contrast,
 * as on every pill, unless that one is under 3:1. A pill then darkens its fill (attentionPill);
 * Send keeps the bot's own colour, the avatar's, and takes the other one.
 */
export function sendArrow(rgb: Rgb): string {
  const { ink, white } = primitive.color;
  const fill = hex(rgb);
  const [best, other] =
    perceivedContrast(ink, fill) >= perceivedContrast(white, fill) ? [ink, white] : [white, ink];
  return contrastRatio(best, fill) >= ICON_RATIO ? best : other;
}

/** What [data-bot-send] (styles.css) takes Send's colours from. */
export const sendVars = (rgb: Rgb) =>
  ({ "--send-fill": hex(rgb), "--send-arrow": sendArrow(rgb) }) as CSSProperties;
