import { expect, type FrameLocator } from "@playwright/test";

export { expect, test } from "@playwright/test";

/** A screen wide enough to keep its header's tab strip, which a phone has not. */
export const WITH_STRIP = { width: 744, height: 1133 };

export async function openSidebar(ui: FrameLocator) {
  const shell = ui.locator(".mobile-shell");
  if ((await shell.getAttribute("data-sidebar-open")) === "true") return;
  // Native chrome draws this button itself and hides the page's, which still answers a click.
  await ui.locator("#mobile-sidebar-toggle").dispatchEvent("click");
  await expect(shell).toHaveAttribute("data-sidebar-open", "true");
}

/** Opens the New tab sheet as a phone does: from its project's menu in the sidebar. */
export async function openNewTab(ui: FrameLocator) {
  await openSidebar(ui);
  await ui
    .locator('.mobile-sidebar [data-workspace-row]:has(> button[aria-current="page"])')
    .getByRole("button", { name: /^Actions for / })
    .click();
  await ui.getByRole("menuitem", { name: "New tab", exact: true }).click();
}

/** Goes to a tab of one pane as a phone does: by its row in the sidebar. */
export async function openTab(ui: FrameLocator, tabId: string) {
  await openSidebar(ui);
  await ui.locator(`.mobile-sidebar [data-sidebar-tab-id="${tabId}"]`).click();
}
