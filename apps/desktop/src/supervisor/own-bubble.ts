import { useMemo, type CSSProperties } from "react";
import { supervisorLook } from "./bot-look";
import { paletteColor } from "./bot-palette";
import { useSupervisorAppearance } from "./supervisor-identity";

/**
 * The colour the person's bubbles on the Supervisor's page are tinted with: its character's, as
 * Customize last saved it (the package's default, yellow, until then). Set as `--supervisor-color`
 * on a bubble drawn with `bg-own-bubble`, whose mix with the bubble's surface, light and dark, is
 * in the stylesheet. A save from anywhere redraws it.
 */
export function useSupervisorTint(): CSSProperties {
  const stored = useSupervisorAppearance();
  const palette = useMemo(() => supervisorLook(stored).appearance.palette, [stored]);
  return useMemo(
    () => ({ "--supervisor-color": paletteColor(palette) }) as CSSProperties,
    [palette],
  );
}
