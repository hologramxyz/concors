import { expect, it } from "vitest";
import { COLOR_THEMES, DEFAULT_COLOR_THEME, customColorTheme } from "@concors/protocol";
import { contrastRatio } from "./color-math";
import { ANSI_COLORS, terminalPalette } from "./terminal-palette";

it("preserves every original Concors ANSI color in both modes", () => {
  for (const mode of ["light", "dark"] as const)
    expect(terminalPalette(DEFAULT_COLOR_THEME, mode)).toMatchObject(ANSI_COLORS[mode]);
});

it("gives every named palette readable, distinct ANSI colors on desktop and mobile", () => {
  for (const theme of COLOR_THEMES.filter((theme) => theme.id !== "concors"))
    for (const mode of ["light", "dark"] as const)
      for (const compact of [false, true]) {
        const colors = terminalPalette(theme, mode, compact);
        expect(Object.keys(colors)).toHaveLength(20);
        for (const name of ["red", "green", "yellow", "blue", "magenta", "cyan"] as const) {
          expect(colors[name]).not.toBe(ANSI_COLORS[mode][name]);
          expect(contrastRatio(colors[name], colors.background)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(colors[`bright-${name}`], colors.background)).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      }
});

it("honors custom terminal colors without changing their alpha or contrast", () => {
  const terminal = {
    background: "#eeeeee",
    foreground: "#88888880",
    red: "#eeeeee",
    "bright-blue": "#12345678",
  };
  const theme = customColorTheme({
    version: 1,
    id: "test",
    name: "Test",
    extends: "cobalt",
    dark: { terminal },
  });
  const colors = terminalPalette(theme, "dark");
  expect(colors).toMatchObject(terminal);
  expect(contrastRatio(colors.green, colors.background)).toBeGreaterThanOrEqual(4.5);
  expect(terminalPalette(theme, "light").red).not.toBe(terminal.red);
});

it("gives an editor theme its own terminal colors, and its code those too", () => {
  const tokyo = COLOR_THEMES.find((theme) => theme.id === "tokyo-night")!;
  const colors = terminalPalette(tokyo, "dark");
  // Tokyo Night's own, readable as they are on its background.
  expect(colors).toMatchObject({ red: "#f7768e", blue: "#7aa2f7", magenta: "#bb9af7" });
  // A light background keeps each hue, darkened only as far as reading needs.
  const solarized = COLOR_THEMES.find((theme) => theme.id === "solarized")!;
  const light = terminalPalette(solarized, "light");
  expect(contrastRatio(light.yellow, light.background)).toBeGreaterThanOrEqual(4.5);
  // A custom theme built on it keeps its colors under its own.
  const custom = customColorTheme({
    version: 1,
    id: "my-tokyo",
    name: "Mine",
    extends: "tokyo-night",
    dark: { terminal: { red: "#ff0000" } },
  });
  expect(terminalPalette(custom, "dark")).toMatchObject({ red: "#ff0000", blue: "#7aa2f7" });
});
