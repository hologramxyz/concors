// Records the clips the given release's What's new cards name, in light and in dark, into
// apps/desktop/src/assets/whats-new. See README.md.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Page, test } from "@playwright/test";

import { film, finish, FPS, type Part, region, render, sequence } from "./recorder.ts";
import { SCENARIOS } from "./scenarios.ts";
import { SCENE_PORT } from "./scene/port.ts";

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

/** What a scene page offers the recorder (scene/main.tsx). */
interface Scene {
  duration: number;
  result: number;
  look?: (t: number) => string;
  seek: (t: number) => Promise<void>;
}

/** Long enough for the character to build a new body; it draws the old one meanwhile. */
const BUILD = 2000;

/**
 * Draws a recording scene (scene/) one frame at a time: the page shows each moment when asked and
 * answers once it is on screen, so the clip keeps exact time however slowly the page draws. The
 * file opens on the scene's result, so its first frame, the still, shows it.
 */
async function drawScene(page: Page, scene: string, theme: string, file: string) {
  const playing = () => (window as unknown as { scene?: Scene }).scene;
  await page.goto(`http://127.0.0.1:${SCENE_PORT}/?scene=${scene}&theme=${theme}`);
  await page.waitForFunction(playing, null, { timeout: 30_000 });
  const { duration, result } = await page.evaluate(() => {
    const scene = (window as unknown as { scene: Scene }).scene;
    return { duration: scene.duration, result: scene.result };
  });
  // A whole number of frames to the loop, so the last runs into the first without a jump.
  const count = Math.round((duration * FPS) / 1000);
  const images: Buffer[] = [];
  let shown: string | undefined;
  for (let n = 0; n < count; n++) {
    const t = (result + (n * duration) / count) % duration;
    const look = await page.evaluate(
      (t) => (window as unknown as { scene: Scene }).scene.look?.(t) ?? "",
      t,
    );
    await page.evaluate((t) => (window as unknown as { scene: Scene }).scene.seek(t), t);
    if (look !== shown) await page.waitForTimeout(BUILD);
    shown = look;
    // And it settles: the picture counts once two in a row agree.
    let image = await page.screenshot({ type: "png", caret: "hide", scale: "device" });
    for (let tries = 0; tries < 20; tries++) {
      await page.waitForTimeout(30);
      const again = await page.screenshot({ type: "png", caret: "hide", scale: "device" });
      if (again.equals(image)) break;
      image = again;
    }
    images.push(image);
  }
  return sequence(images, file);
}

for (const clip of named) {
  const scenario = SCENARIOS[clip];
  test.describe(clip, () => {
    if (scenario?.scale) test.use({ deviceScaleFactor: scenario.scale });
    for (const theme of ["light", "dark"] as const) {
      test(`${clip} (${theme})`, async ({ page }) => {
        if (!scenario) throw new Error(`No scenario for the clip "${clip}" in scenarios.ts`);
        if (scenario.viewport) await page.setViewportSize(scenario.viewport);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
        await page.addInitScript(() => {
          localStorage.setItem("concors.theme", "system");
          localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
        });
        // Zoomed from the first paint, so the setup clicks where the clip will show, and the
        // pointer rests where it ends.
        if (scenario.zoom)
          await page.addInitScript((zoom) => {
            // Before parsing there is no <html> to zoom yet.
            document.addEventListener("DOMContentLoaded", () => {
              document.documentElement.style.zoom = zoom;
            });
          }, String(scenario.zoom));
        if (scenario.scene) {
          const dir = mkdtempSync(join(tmpdir(), "whats-new-scene-"));
          try {
            const part = await drawScene(page, scenario.scene, theme, join(dir, "scene.mp4"));
            const size = finish([part], join(out, `${clip}-${theme}`));
            process.stdout.write(`${clip}-${theme}: ${size.video} + ${size.still} bytes\n`);
          } finally {
            rmSync(dir, { recursive: true, force: true });
          }
          return;
        }
        if (!scenario.setup) throw new Error(`The scenario "${clip}" has no setup or scene`);
        const setup = await scenario.setup(page);
        const shots = "shots" in setup ? setup.shots : [async () => setup];
        const dir = mkdtempSync(join(tmpdir(), "whats-new-shots-"));
        const parts: Part[] = [];
        const log: string[] = [];
        try {
          for (const [i, next] of shots.entries()) {
            const { around, act, edit, lead, hold, scale } = await next();
            // Let the setup's own motion settle, so the shot starts still.
            await page.waitForTimeout(800);
            // A box the edit shapes (padded, or with a band closed) is filmed as it is; any other
            // is widened to 16:10 first.
            const shaped = edit?.pad || edit?.close;
            const box = shaped && !Array.isArray(around) ? around : await region(page, around);
            const { frames, marks } = await film(page, box, act, {
              lead: lead ?? scenario.lead,
              hold: hold ?? scenario.hold,
            });
            const file = join(dir, `shot-${i}.mp4`);
            parts.push(render(frames, file, { marks, edit, box, scale: scale ?? scenario.scale }));
            const start = frames[0]?.at ?? 0;
            const moments = Object.entries(marks).map(
              ([name, at]) => `${name} ${((at - start) / 1000).toFixed(2)}s`,
            );
            log.push(`shot ${i + 1}: ${frames.length} frames ${moments.join(", ")}`);
          }
          const joined = "shots" in setup ? setup : undefined;
          const size = finish(parts, join(out, `${clip}-${theme}`), {
            fade: joined?.fade,
            open: joined?.open,
          });
          process.stdout.write(
            `${clip}-${theme}: ${size.video} + ${size.still} bytes; ${log.join("; ")}\n`,
          );
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      });
    }
  });
}
