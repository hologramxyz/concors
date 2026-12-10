import type { Page } from "@playwright/test";

/** Overview's sidebar row, first in the list. */
export const overviewNav = (page: Page) =>
  page.getByRole("navigation", { name: "Primary" }).locator("[data-overview-nav]");

/**
 * What the Supervisor's sidebar row counts as needing the person, in its "Needs you N" label; 0
 * when it shows none. Specs share one daemon, so callers compare it with what it was before.
 */
export const needsYouCount = (page: Page) => async () => {
  const label = page
    .getByRole("navigation", { name: "Primary" })
    .locator("[data-supervisor-nav] [data-needs-you-label]");
  return (await label.count()) ? Number((await label.textContent())?.replace(/\D+/g, "")) : 0;
};

/** The Supervisor's sidebar row, under Overview's: it opens the Supervisor's page. */
export const supervisorNav = (page: Page) =>
  page
    .getByRole("navigation", { name: "Primary" })
    .locator("[data-supervisor-nav] > button")
    .first();
