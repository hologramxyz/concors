import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * The phone layout's workspace chat at 390 × 844, light and dark (see mobile.config.ts).
 * DS_SHOTS (relative to the repo) and DS_PHONE_NAME choose where it goes and its name.
 */
const shots = join(
  import.meta.dirname,
  "../..",
  process.env["DS_SHOTS"] ?? "screens/design-system/app",
);
const name = process.env["DS_PHONE_NAME"] ?? "11-phone";
/** DS_PHONE_EXTRA=1 also takes the home screen and the splash, rendered from app.config.ts. */
const extra = process.env["DS_PHONE_EXTRA"] === "1";
const mobile = join(import.meta.dirname, "../../apps/mobile");
test.use({ deviceScaleFactor: 1 });
for (const colorScheme of ["light", "dark"] as const)
  test(`phone ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() => {
      window.addEventListener("message", (event) => {
        const message = event.data?.concorsMobile;
        if (window.parent !== window && message?.type === "state")
          message.state.safeArea = { top: 59, bottom: 34, left: 0, right: 0 };
      });
    });
    await page.goto("/?view=workspaces");
    if (extra) {
      await expect(page.getByRole("button", { name: "Explore demo" })).toBeVisible();
      await page.waitForTimeout(800);
      await page.screenshot({
        path: join(shots, `${name}-home-${colorScheme}.png`),
        style: ".__expo_fast_refresh { visibility: hidden !important; }",
      });
    }
    await page.getByRole("button", { name: "Explore demo" }).click();
    const frame = page.frameLocator('iframe[title="Concors workspace"]');
    await expect(frame.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({
      path: join(shots, `${name}-${colorScheme}.png`),
      style: ".__expo_fast_refresh { visibility: hidden !important; }",
    });
  });

// The web build has no native splash: draw it from the splash plugin's own values in app.config.ts,
// the image centred at its configured width on its configured background, as the native one is.
for (const colorScheme of ["light", "dark"] as const)
  test(`phone splash ${colorScheme}`, async ({ page }) => {
    test.skip(!extra, "DS_PHONE_EXTRA=1 only");
    const source = readFileSync(join(mobile, "app.config.ts"), "utf8");
    const plugin = source.slice(source.indexOf('"expo-splash-screen"'));
    const light = /backgroundColor: "(#[0-9a-f]{6})"/.exec(plugin)?.[1];
    const dark = /dark: \{[^}]*backgroundColor: "(#[0-9a-f]{6})"/.exec(plugin)?.[1];
    const width = Number(/imageWidth: (\d+)/.exec(plugin)?.[1]);
    expect(light && dark && width).toBeTruthy();
    const image = readFileSync(
      join(mobile, colorScheme === "dark" ? "assets/splash-dark.png" : "assets/splash.png"),
    ).toString("base64");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent(
      `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${colorScheme === "dark" ? dark : light}"><img width="${width}" src="data:image/png;base64,${image}"></body>`,
    );
    await page.screenshot({ path: join(shots, `${name}-splash-${colorScheme}.png`) });
  });
