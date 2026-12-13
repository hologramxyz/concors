import type { FrameLocator } from "@playwright/test";

/**
 * Opens a page the phone lists in Settings, such as Schedules: from the sidebar's account sheet,
 * then Settings, then its list of sections.
 */
export async function openMobileSettingsPage(ui: FrameLocator, name: string) {
  const sidebar = ui.getByRole("dialog", { name: "Workspace sidebar" });
  if (!(await sidebar.isVisible()))
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await ui.getByRole("button", { name: /^Account:/ }).click();
  await ui.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = ui.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("combobox", { name: "Settings section" }).click();
  await ui
    .getByRole("dialog", { name: "Settings section", exact: true })
    .getByRole("option", { name, exact: true })
    .click();
}
