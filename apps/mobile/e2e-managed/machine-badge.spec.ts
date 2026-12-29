import { join } from "node:path";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

// CONCORS_BADGE_SHOTS=<dir> keeps a screenshot of each list.
const shots = process.env["CONCORS_BADGE_SHOTS"];

test("a machine that has stopped reporting in is Offline in Settings, on phone and desktop", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(300_000);
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      colorScheme,
    });
    try {
      const phone = await context.newPage();
      await signedIn(phone);
      await managedHost(phone, true);
      await phone.goto("http://localhost:8088/?view=workspaces");
      const ui = phone.frameLocator('iframe[title="Concors project"]');
      await ui
        .getByRole("button", { name: "Open sidebar", exact: true })
        .click({ timeout: 60_000 });
      await ui.getByRole("button", { name: "Account: E2E User", exact: true }).click();
      await ui
        .getByRole("dialog", { name: "Account", exact: true })
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      await ui.getByRole("combobox", { name: "Settings section" }).click();
      await ui.getByRole("option", { name: "Machines", exact: true }).click();
      const stale = ui.locator("#cloud-machine-offline");
      await expect(stale.getByText("Offline", { exact: true })).toBeVisible();
      await expect(stale.getByText("Running", { exact: true })).toHaveCount(0);
      await expect(
        ui.locator("#cloud-machine-second-machine").getByText("Running", { exact: true }),
      ).toBeVisible();
      if (shots) {
        await stale.scrollIntoViewIfNeeded();
        await phone.screenshot({ path: join(shots, `phone-${colorScheme}.png`) });
      }
    } finally {
      await context.close();
    }

    const wide = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme,
      ...(baseURL ? { baseURL } : {}),
    });
    try {
      const desktop = await wide.newPage();
      await signedIn(desktop);
      await managedHost(desktop, true);
      await desktop.goto("/");
      await desktop.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
      await desktop.getByRole("menuitem", { name: "Manage machines", exact: true }).click();
      const stale = desktop.locator("#cloud-machine-offline");
      await expect(stale.getByText("Offline", { exact: true })).toBeVisible();
      await expect(stale.getByText("Running", { exact: true })).toHaveCount(0);
      await expect(
        desktop.locator("#cloud-machine-second-machine").getByText("Running", { exact: true }),
      ).toBeVisible();
      if (shots) {
        await stale.scrollIntoViewIfNeeded();
        await desktop.screenshot({ path: join(shots, `desktop-${colorScheme}.png`) });
      }
    } finally {
      await wide.close();
    }
  }
});
