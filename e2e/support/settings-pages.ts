import { expect, type Page } from "@playwright/test";

/**
 * Opens one of Settings' pages, such as Schedules or Webhooks, from wherever the app is: through
 * the account menu when Settings is not open, then from the list of settings pages.
 */
export async function openSettingsPage(page: Page, name: string) {
  const settings = page.getByRole("navigation", { name: "Settings" });
  if (!(await settings.isVisible())) {
    await page
      .getByRole("button", { name: /^Account:|^Using this computer without an account$/ })
      .click();
    await page.getByRole("menuitem", { name: /^Settings/ }).click();
  }
  await settings.getByRole("button", { name, exact: true }).click();
  await expect(settings.getByRole("button", { name, exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
}
