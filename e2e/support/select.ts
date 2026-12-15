import type { Locator } from "@playwright/test";

/**
 * Picks an option of the design system's select (components/ui/select.tsx): it opens a list rather
 * than being a native select, so the option is clicked in the list.
 */
export async function chooseOption(select: Locator, name: string) {
  await select.click();
  await select.page().getByRole("option", { name, exact: true }).click();
}
