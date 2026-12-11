import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ds, primitive, resolveSemantic, semantic, tokensCss } from "./tokens";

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

  it("spacing sits on a 4px grid", () => {
    for (const value of Object.values(primitive.space)) expect(parseInt(value) % 4).toBe(0);
  });

  it("exposes every semantic token as a CSS variable reference", () => {
    for (const name of Object.keys(semantic))
      expect(ds[name as keyof typeof ds]).toBe(`var(--ds-${name})`);
  });
});
