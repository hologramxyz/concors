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
    await page.getByRole("button", { name: "Explore demo" }).click();
    const frame = page.frameLocator('iframe[title="Concors workspace"]');
    await expect(frame.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({
      path: join(shots, `${name}-${colorScheme}.png`),
      style: ".__expo_fast_refresh { visibility: hidden !important; }",
    });
  });
