import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { maxChroma, oklch } from "./oklch";
import {
  LAYOUT_COMPACT_BELOW,
  STATUS_SCALE,
  ds,
  primitive,
  resolveLayout,
  resolveSemantic,
  semantic,
  tokensCss,
} from "./tokens";

describe("design tokens", () => {
  it("tokens.css is generated from tokens.ts and up to date", () => {
    const file = readFileSync(fileURLToPath(new URL("./tokens.css", import.meta.url)), "utf8");
    // Run `pnpm --filter @concors/desktop tokens` when this fails.
    expect(file).toBe(tokensCss());
  });

  it("the splash painted before the app loads is the work area's surface, light and dark", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../startup/startup.css", import.meta.url)),
      "utf8",
    );
    const splash = (selector: string) =>
      css.match(new RegExp(`${selector} \\{[^}]*--startup-background: (#[0-9a-f]{6})`))?.[1];
    expect(splash(":root")).toBe(resolveSemantic("light").surface);
    expect(splash(":root\\.dark")).toBe(resolveSemantic("dark").surface);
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

  it("status colours and marks share one lightness per theme and look equally vivid", () => {
    const statuses = ["success", "warning", "danger", "info"] as const;
    const check = (
      label: string,
      hex: string,
      lightness: number,
      hue: number,
      share: readonly [number, number],
      hueSlack: number,
    ) => {
      const value = oklch(hex);
      // 8-bit hex rounds each channel, so allow a hair either way.
      expect(Math.abs(value.l - lightness), `${label} ${hex} L ${value.l}`).toBeLessThanOrEqual(
        0.006,
      );
      expect(Math.abs(value.h - hue), `${label} ${hex} h ${value.h}`).toBeLessThanOrEqual(hueSlack);
      const ratio = value.c / maxChroma(lightness, hue);
      expect(ratio, `${label} ${hex} chroma share ${ratio}`).toBeGreaterThanOrEqual(share[0]);
      expect(ratio, `${label} ${hex} chroma share ${ratio}`).toBeLessThanOrEqual(share[1]);
    };
    for (const mode of ["light", "dark"] as const)
      for (const status of statuses) {
        const hue = STATUS_SCALE.hue[status];
        check(
          `${mode} ${status}`,
          primitive.color[status][mode],
          STATUS_SCALE.text[mode],
          hue,
          STATUS_SCALE.text.share,
          2,
        );
        // A mark: one lightness per theme, the most chroma its hue allows.
        check(
          `${mode} ${status} mark`,
          primitive.color.mark[status][mode],
          STATUS_SCALE.mark[mode],
          hue,
          STATUS_SCALE.mark.share,
          2,
        );
      }
  });

  it("spacing sits on a 4px grid", () => {
    for (const value of Object.values(primitive.space)) expect(parseInt(value) % 4).toBe(0);
  });

  it("exposes every semantic token as a CSS variable reference", () => {
    for (const name of Object.keys(semantic))
      expect(ds[name as keyof typeof ds]).toBe(`var(--ds-${name})`);
  });

  it("the page frame: sidebar, gutters, header, content widths, spacing roles and board", () => {
    expect(resolveLayout()).toEqual({
      sidebar: "256px",
      "sidebar-compact": "216px",
      gutter: "24px",
      "gutter-compact": "16px",
      header: "48px",
      narrow: "640px",
      reading: "768px",
      thread: "40%",
      "thread-min": "360px",
      "thread-max": "50%",
      "space-control": "4px",
      "space-related": "8px",
      "space-group": "16px",
      "space-section": "32px",
      "space-empty": "48px",
      "board-column": "160px",
      "board-gap": "16px",
    });
    expect(LAYOUT_COMPACT_BELOW).toBe(720);
    // A thread's shares of the content area are not sizes, so they are off the 4px scale.
    for (const value of Object.values(resolveLayout()))
      if (!value.endsWith("%")) expect(parseInt(value) % 4).toBe(0);
  });

  it("the 4px radius (xs) is for checks only", () => {
    // Every use of the xs radius in the app's source; only the checkbox may take it.
    const src = fileURLToPath(new URL("..", import.meta.url));
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return files(path);
        return /\.(tsx?|css)$/.test(entry.name) && !/\.(stories|test)\.tsx?$/.test(entry.name)
          ? [path]
          : [];
      });
    const uses = files(src)
      .filter((path) =>
        /rounded-ds-xs|radius-ds-xs|ds-radius-xs|radius\.xs/.test(readFileSync(path, "utf8")),
      )
      .map((path) => path.slice(src.length));
    // styles.css and tokens.css define it (with the corner style settings); choice.tsx uses it.
    expect(uses.sort()).toEqual([
      "components/ui/choice.tsx",
      "design-system/tokens.css",
      "styles.css",
    ]);
  });
});
