/**
 * A Team Bot's look as data: its appearance (stored, or derived from its name) and the colour of
 * its palette. Part of the character module (three.js), so the app loads it lazily (bot-color.ts).
 */
import {
  DEFAULT_APPEARANCE,
  defaultRegistry,
  validateAppearance,
  type CharacterAppearance,
} from "@concors/supervisor-character";

const BODIES = [...defaultRegistry.bodies.values()];
const PALETTES = [...defaultRegistry.palettes.values()];
const FACES = [...defaultRegistry.faces.values()];

function hashName(text: string): number {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(n);
}

export function paletteColor(id: string): string {
  const base = defaultRegistry.palettes.get(id)?.base ?? [0, 0, 0];
  return `rgb(${base.join(" ")})`;
}

/** Unsaved bots keep the Flat material and derive their body, color and face from their name. */
export function resolveBotAppearance(
  name: string,
  stored?: Record<string, unknown> | null,
): CharacterAppearance {
  if (stored) {
    const checked = validateAppearance(stored);
    if (checked.ok) return checked.appearance;
  }
  // Renaming a bot preserves the handle that generated its original character.
  const seed = typeof stored?.["seed"] === "string" ? stored["seed"] : name;
  const h = hashName(seed.toLowerCase());
  const body = BODIES[h % BODIES.length]?.id ?? DEFAULT_APPEARANCE.body;
  const palette = PALETTES[Math.floor(h / 7) % PALETTES.length]?.id ?? DEFAULT_APPEARANCE.palette;
  const face = FACES[Math.floor(h / 19) % FACES.length]?.id ?? DEFAULT_APPEARANCE.face;
  const candidate: CharacterAppearance = {
    ...DEFAULT_APPEARANCE,
    body,
    palette,
    face,
  };
  const checked = validateAppearance(candidate);
  return checked.ok ? checked.appearance : DEFAULT_APPEARANCE;
}

/** The bot's palette colour as red, green and blue: the colour its avatar is drawn in. */
export function botPaletteRgb(
  name: string,
  stored?: Record<string, unknown> | null,
): [number, number, number] {
  const base = defaultRegistry.palettes.get(resolveBotAppearance(name, stored).palette)?.base;
  return base ? [base[0] ?? 0, base[1] ?? 0, base[2] ?? 0] : [0, 0, 0];
}

/** Supervisor's palette colour: the default Supervisor's (the attention yellow) for no or a bad look. */
export function supervisorRgb(stored?: Record<string, unknown> | null): [number, number, number] {
  const checked = validateAppearance(stored ?? DEFAULT_APPEARANCE);
  const { palette } = checked.ok ? checked.appearance : DEFAULT_APPEARANCE;
  const base = defaultRegistry.palettes.get(palette)?.base;
  return base ? [base[0] ?? 0, base[1] ?? 0, base[2] ?? 0] : [0, 0, 0];
}

/** Every palette, for the Own message story. */
export const BOT_PALETTES = PALETTES.map((palette) => ({
  id: palette.id,
  label: palette.label,
  rgb: [palette.base[0] ?? 0, palette.base[1] ?? 0, palette.base[2] ?? 0] as [
    number,
    number,
    number,
  ],
}));
