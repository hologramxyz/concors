import type { Page } from "@playwright/test";
import { createLocalBot } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

/** The test daemon is shared across specs: leave no bot behind. */
async function removeBot(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(page.getByPlaceholder("Message @bot", { exact: true })).toHaveCount(0);
}

test("a bot its plan limit stopped carries on by itself after the reset, unless cancelled", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await signedIn(page);
  await page.goto("/");
  await createLocalBot(page, "Custom");
  const composer = page.getByPlaceholder("Message @bot");
  await expect(composer).toBeInViewport();
  const notice = page.getByRole("region", { name: "Usage limit" });
  const carriedOn = page.getByText("Continue from where you stopped.", { exact: true });
  const stop = async () => {
    await composer.fill("primitive-usage-limit-resets");
    await composer.press("Enter");
    await expect(notice).toContainText("reached its usage limit");
    await expect(notice).toContainText("The bot continues by itself in less than a minute");
  };

  // Cancelled: the notice goes, and the reset passes with nothing sent.
  await stop();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("waiting-" + scheme + ".png") });
  }
  await notice.getByRole("button", { name: "Cancel continuing after the limit resets" }).click();
  await expect(notice).toHaveCount(0);
  await page.waitForTimeout(12_000);
  await expect(carriedOn).toHaveCount(0);

  // Left alone: the bot is told to carry on once the limit resets.
  await stop();
  await expect(carriedOn).toBeVisible({ timeout: 20_000 });
  await expect(notice).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("continued.png") });
  await removeBot(page);
});
