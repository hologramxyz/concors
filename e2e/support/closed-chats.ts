import { expect, type Locator, type Page } from "@playwright/test";

/** Pin before closing so the closed chat still has a sidebar menu. */
export async function pinChat(page: Page, row: Locator) {
  await row.hover();
  await row.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
  await expect(row.getByRole("img", { name: "Pinned" })).toBeVisible();
}

/** Open the list of running terminals after their panes have closed. */
export async function backgroundTerminals(page: Page, workspace: string) {
  await page.getByRole("button", { name: `Actions for ${workspace}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Background terminals" }).click();
  return page.getByRole("dialog", { name: "Background terminals" });
}
