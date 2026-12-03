import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { FrameLocator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { seedOverview } from "../../../e2e/support/overview-fixture.ts";

/**
 * The phone as it is, in the scheme the test runs in: the phone reads the scheme as it loads, so
 * each scheme is its own run.
 */
async function shot(page: Page, name: string) {
  const directory = process.env["CONCORS_OVERVIEW_SHOTS"] ?? test.info().outputDir;
  await mkdir(directory, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(directory, `${name}.png`) });
}

async function openOverview(page: Page, ui: FrameLocator) {
  await page.goto("/");
  await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
  const dismissAccount = ui.getByRole("button", { name: "Dismiss account connection" });
  await expect(ui.getByTestId("supervisor-page")).toBeVisible();
  if (await dismissAccount.isVisible()) await dismissAccount.click();
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await ui
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /^Overview/ })
    .click();
  const overview = ui.getByTestId("overview-page");
  await expect(overview).toBeVisible();
  return overview;
}

for (const scheme of ["dark", "light"] as const)
  test(`the phone's Overview narrows to one stage with a row of chips (${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 375, height: 812 });
    const fixture = await seedOverview(mobileDesktopSocket);
    try {
      const ui = page.frameLocator('iframe[title="Concors workspace"]');
      const overview = await openOverview(page, ui);
      // No columns and no layout switch on a phone; the Supervisor is its own page.
      await expect(overview.getByRole("tablist", { name: "Overview layout" })).toHaveCount(0);
      await expect(ui.getByTestId("supervisor-panel")).toHaveCount(0);
      const chips = overview.getByRole("group", { name: "Stages" });
      await expect(chips.getByRole("button")).toHaveText([
        /^Needs you\s*3$/,
        /^Working\s*1$/,
        /^Ready for review\s*1$/,
        /^Done\s*1$/,
      ]);
      const needs = overview.getByRole("region", { name: "Needs you" });
      await expect(needs.locator("[data-overview-card]")).toHaveCount(3);
      await expect(needs.locator("[data-overview-command]")).toHaveText("pnpm test");
      await expect(overview.getByRole("region", { name: "Working" })).toBeVisible();
      // Nothing is wider than the phone.
      expect(await overview.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await shot(page, `p01-phone-list-${scheme}`);

      // A chip shows only its stage; Done's opens unfolded.
      await chips.getByRole("button", { name: /^Done/ }).click();
      await expect(chips.getByRole("button", { name: /^Done/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(overview.getByRole("region", { name: "Needs you" })).toHaveCount(0);
      await expect(
        overview
          .getByRole("region", { name: "Done" })
          .getByRole("button", { name: "Open Hiring notes" }),
      ).toBeVisible();
      await chips.getByRole("button", { name: /^Needs you/ }).click();
      await expect(overview.getByRole("region", { name: "Done" })).toHaveCount(0);
      await expect(overview.getByRole("region", { name: "Working" })).toHaveCount(0);
      await expect(needs.locator("[data-overview-card]")).toHaveCount(3);
      await shot(page, `p02-phone-chip-tapped-${scheme}`);
      // Tapped again, every stage is back.
      await chips.getByRole("button", { name: /^Needs you/ }).click();
      await expect(chips.getByRole("button", { name: /^Needs you/ })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await expect(overview.getByRole("region", { name: "Working" })).toBeVisible();

      // Asking about a card goes to the Supervisor's page with the chat mentioned.
      await needs
        .locator("[data-overview-card]")
        .filter({ has: ui.getByText("Changelog page", { exact: true }) })
        .getByRole("button", { name: "Ask Supervisor" })
        .click();
      await expect(ui.getByTestId("supervisor-page")).toBeVisible();
      await expect(ui.getByRole("textbox", { name: /Message / })).toHaveValue("@Changelog page ");
    } finally {
      await fixture.cleanup();
    }
  });
