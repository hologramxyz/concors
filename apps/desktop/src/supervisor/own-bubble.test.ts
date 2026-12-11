import { describe, expect, it } from "vitest";
import { BUILTIN_THEME_IDS, COLOR_THEMES, mobileThemeBackground } from "@concors/protocol";
import { defaultRegistry } from "@concors/supervisor-character";
import css from "../styles.css?raw";

type Rgb = readonly [number, number, number];

/** A stylesheet block's own declarations, by its exact selector line. */
function block(selector: string) {
  const start = css.indexOf(`\n${selector} {\n`);
  if (start < 0) throw new Error(`No ${selector} block`);
  return css.slice(start, css.indexOf("\n}\n", start));
}

function share(selector: string, name: string) {
  const value = new RegExp(`--${name}: (\\d+(?:\\.\\d+)?)%;`).exec(block(selector))?.[1];
  if (!value) throw new Error(`No --${name} in ${selector}`);
  return Number(value) / 100;
}

const hex = (value: string): Rgb => {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (!match?.[1]) throw new Error(`Not a six-digit colour: ${value}`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** `color-mix(in srgb, a p, b)`. */
const mix = (a: Rgb, p: number, b: Rgb): Rgb =>
  [0, 1, 2].map((i) => a[i]! * p + b[i]! * (1 - p)) as unknown as Rgb;

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: Rgb, b: Rgb) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

/**
 * Concors's own colour themes. The editor themes after them keep their makers' text colours, some
 * under 4.5:1 on their own raised fill already (Tokyo Night light, Solarized light), tint or not.
 */
const OWN_THEMES = BUILTIN_THEME_IDS.slice(0, BUILTIN_THEME_IDS.indexOf("tokyo-night"));

const MODES = [
  { mode: "light", selector: ":root" },
  { mode: "dark", selector: ".dark" },
] as const;

describe("the person's bubble on the Supervisor's page", () => {
  it("is mixed as the test below works it out", () => {
    // The colour the bubbles are drawn with: the character's colour, mixed into the raised fill
    // made opaque. If this changes, the contrast below no longer checks it.
    expect(css.replace(/\s+/g, " ")).toContain(
      "--color-own-bubble: color-mix( in srgb, var(--supervisor-color, var(--foreground)) var(--own-bubble-tint), color-mix(in srgb, var(--foreground) var(--own-bubble-fill), var(--background)) );",
    );
  });

  it("keeps its text at 4.5:1 on every character colour, light and dark, in Concors's themes", () => {
    const palettes = [...defaultRegistry.palettes.values()];
    expect(palettes.length).toBeGreaterThanOrEqual(12);
    const failures: string[] = [];
    for (const { mode, selector } of MODES) {
      const tint = share(selector, "own-bubble-tint");
      const fill = share(selector, "own-bubble-fill");
      for (const theme of COLOR_THEMES.filter((each) =>
        (OWN_THEMES as readonly string[]).includes(each.id),
      )) {
        const text = hex(theme[mode].foreground);
        // The phone's Concors theme has its own page colour.
        const pages = new Set([theme[mode].background, mobileThemeBackground(theme, mode)]);
        for (const page of pages) {
          const surface = mix(text, fill, hex(page));
          for (const palette of palettes) {
            const bubble = mix(palette.base, tint, surface);
            const ratio = contrast(text, bubble);
            if (ratio < 4.5)
              failures.push(`${palette.id} on ${theme.id} ${mode} (${page}): ${ratio.toFixed(2)}`);
          }
        }
      }
    }
    expect(OWN_THEMES).toContain("concors");
    expect(failures).toEqual([]);
  });
});
