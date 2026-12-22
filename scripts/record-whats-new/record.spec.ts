// Records the clips the given release's What's new cards name, in light and in dark, into
// apps/desktop/src/assets/whats-new. See README.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";

import { encode, film, region } from "./recorder.ts";
import { SCENARIOS } from "./scenarios.ts";

const root = join(import.meta.dirname, "../..");
const highlights = JSON.parse(
  readFileSync(join(root, "apps/desktop/src/whats-new/highlights.json"), "utf8"),
) as Record<string, { title: string; clip?: string }[]>;
const version = process.env["WHATS_NEW_VERSION"] ?? Object.keys(highlights).at(-1) ?? "";
const only = process.env["WHATS_NEW_CLIPS"]?.split(",");
const named = (highlights[version] ?? [])
  .flatMap((card) => (card.clip ? [card.clip] : []))
  .filter((clip) => !only || only.includes(clip));
const out = join(root, "apps/desktop/src/assets/whats-new");

for (const clip of named) {
  for (const theme of ["light", "dark"] as const) {
    test(`${clip} (${theme})`, async ({ page }) => {
      const scenario = SCENARIOS[clip];
      if (!scenario) throw new Error(`No scenario for the clip "${clip}" in scenarios.ts`);
      if (scenario.viewport) await page.setViewportSize(scenario.viewport);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
      await page.addInitScript(() => {
        localStorage.setItem("concors.theme", "system");
        localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
      });
      const { around, act } = await scenario.setup(page);
      if (scenario.zoom) {
        const zoom = String(scenario.zoom);
        await page.evaluate((zoom) => (document.documentElement.style.zoom = zoom), zoom);
      }
      // Let the setup's own motion settle, so the clip starts still.
      await page.waitForTimeout(800);
      const frames = await film(page, await region(page, around), act, {
        lead: scenario.lead,
        hold: scenario.hold,
      });
      const size = encode(frames, join(out, `${clip}-${theme}`));
      process.stdout.write(
        `${clip}-${theme}: ${frames.length} frames, ${size.video} + ${size.still} bytes\n`,
      );
    });
  }
}
