import { join } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * EXPLORATION ONLY (explore/design-language-v2, -bold, -v3, -v4 and -v5, never merged). Key screen i: the mobile workspace's
 * chat with an approval, at 390 × 844, for today's look and each look, light and dark.
 */
const shots = join(import.meta.dirname, "../../screens/design-language-v5");
test.use({ deviceScaleFactor: 1 });
for (const colorScheme of ["light", "dark"] as const)
  for (const design of ["off", "soft"] as const)
    test(`phone ${design} ${colorScheme}`, async ({ page }) => {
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
      if (design !== "off")
        await frame.locator("html").evaluate((root, value) => {
          root.dataset["design"] = value;
          root.dataset["palette"] = "signal";
        }, design);
      await page.waitForTimeout(800);
      const folder = design === "off" ? "baseline" : "soft-signal";
      await page.screenshot({
        path: join(shots, folder, `i1-phone-${colorScheme}.png`),
        style: ".__expo_fast_refresh { visibility: hidden !important; }",
      });
    });
