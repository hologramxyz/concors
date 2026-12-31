import { expect, type Page } from "@playwright/test";

/**
 * Opens one of Settings' pages, such as Schedules or Webhooks, from wherever the app is: via
 * the guest gear or the signed-in account menu, then from the list of settings pages.
 */
export async function openSettingsPage(page: Page, name: string) {
  const settings = page.getByRole("navigation", { name: "Settings" });
  if (!(await settings.isVisible())) {
    const trigger = page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: /^Account:|^Settings$/ });
    const menu = (await trigger.getAttribute("aria-haspopup")) === "menu";
    await trigger.click();
    if (menu) await page.getByRole("menuitem", { name: /^Settings/ }).click();
  }
  await settings.getByRole("button", { name, exact: true }).click();
  await expect(settings.getByRole("button", { name, exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
}
