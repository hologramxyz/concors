import type { Locator, Page } from "@playwright/test";

/** Overview's sidebar row, first in the list. */
export const overviewNav = (page: Page) =>
  page.getByRole("navigation", { name: "Primary" }).locator("[data-overview-nav]");

/**
 * What the Supervisor's sidebar row counts as needing the person, in its count circle; 0 when it
 * shows none. Specs share one daemon, so callers compare it with what it was before.
 */
export const needsYouCount = (page: Page) => async () => {
  const label = page
    .getByRole("navigation", { name: "Primary" })
    .locator("[data-supervisor-nav] [data-needs-you-circle]");
  return (await label.count()) ? Number((await label.textContent())?.replace(/\D+/g, "")) : 0;
};

/** The Supervisor's sidebar row, under Overview's: it opens the Supervisor's page. */
export const supervisorNav = (page: Page) =>
  page
    .getByRole("navigation", { name: "Primary" })
    .locator("[data-supervisor-nav] > button")
    .first();

/**
 * Opens a Needs you dialog's raw request from the "…" menu in its header: "Show command", "Show
 * changes" or "Show details". It shows under the body until the dialog closes.
 */
export async function showRaw(dialog: Locator, label: string) {
  await dialog.getByRole("button", { name: "More actions" }).click();
  await dialog.page().getByRole("menuitem", { name: label }).click();
}
