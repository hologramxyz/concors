import type { Page } from "@playwright/test";

/** Overview's sidebar row, first in the list. */
export const overviewNav = (page: Page) =>
  page.getByRole("navigation", { name: "Primary" }).locator("[data-overview-nav]");

/**
 * What Overview's sidebar row counts as needing the person, 0 when it shows no count. Specs share
 * one daemon, so callers compare it with what it was before.
 */
export const needsYouCount = (page: Page) => async () => {
  const pill = overviewNav(page).locator("[data-needs-you-count]");
  return (await pill.count()) ? Number(await pill.textContent()) : 0;
};
