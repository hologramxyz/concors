import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { oklch } from "./oklch";
import { STATUS_SCALE, ds, primitive, resolveSemantic, semantic, tokensCss } from "./tokens";

describe("design tokens", () => {
  it("tokens.css is generated from tokens.ts and up to date", () => {
    const file = readFileSync(fileURLToPath(new URL("./tokens.css", import.meta.url)), "utf8");
    // Run `pnpm --filter @concors/desktop tokens` when this fails.
    expect(file).toBe(tokensCss());
  });

  it("every reference names a real primitive", () => {
    for (const mode of ["light", "dark"] as const)
      for (const value of Object.values(resolveSemantic(mode))) expect(value).not.toMatch(/\{/);
  });

  it("dark greys are neutral: red = green = blue", () => {
    for (const [step, hex] of Object.entries(primitive.color.dark)) {
      const [r, g, b] = [1, 3, 5].map((i) => hex.slice(i, i + 2));
      expect({ step, g, b }).toEqual({ step, g: r, b: r });
    }
  });

  it("status colours, tints and the amber sit on one OKLCH scale per theme", () => {
    const close = (actual: number, expected: number, within: number) =>
      Math.abs(actual - expected) <= within;
    const statuses = ["success", "warning", "danger", "info"] as const;
    for (const mode of ["light", "dark"] as const) {
      const text = STATUS_SCALE.text[mode];
      const tint = STATUS_SCALE.tint[mode];
      const colours: [string, string, { l: number; c: number }][] = [
        ...statuses.map((s): [string, string, { l: number; c: number }] => [
          s,
          primitive.color[s][mode],
          text,
        ]),
        ...statuses.map((s): [string, string, { l: number; c: number }] => [
          s,
          primitive.color.tint[s][mode],
          tint,
        ]),
      ];
      if (mode === "light") colours.push(["amber", primitive.color.amber.light, text]);
      for (const [name, hex, target] of colours) {
        const value = oklch(hex);
        // 8-bit hex rounds each channel, so allow a hair either way.
        expect(close(value.l, target.l, 0.006), `${mode} ${name} ${hex} L ${value.l}`).toBe(true);
        expect(close(value.c, target.c, 0.006), `${mode} ${name} ${hex} C ${value.c}`).toBe(true);
        const hue = STATUS_SCALE.hue[name as keyof typeof STATUS_SCALE.hue];
        expect(close(value.h, hue, 3), `${mode} ${name} ${hex} h ${value.h}`).toBe(true);
      }
    }
  });

  it("spacing sits on a 4px grid", () => {
    for (const value of Object.values(primitive.space)) expect(parseInt(value) % 4).toBe(0);
  });

  it("exposes every semantic token as a CSS variable reference", () => {
    for (const name of Object.keys(semantic))
      expect(ds[name as keyof typeof ds]).toBe(`var(--ds-${name})`);
  });
});
