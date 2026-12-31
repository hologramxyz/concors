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
      // Nothing here can open an offline machine, so Advanced must not tell the person to.
      await stale.getByText("Advanced", { exact: true }).click();
      const hint = stale.getByText(
        "Live connection details show once this machine is back online.",
      );
      await hint.or(stale.getByText(/Switch to this machine/)).scrollIntoViewIfNeeded();
      if (shots) await phone.screenshot({ path: join(shots, `advanced-phone-${colorScheme}.png`) });
      await expect.soft(hint).toBeVisible();
      await expect.soft(stale.getByText(/Switch to this machine/)).toHaveCount(0);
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
      await stale.getByText("Advanced", { exact: true }).click();
      const hint = stale.getByText(
        "Live connection details show once this machine is back online.",
      );
      await hint.or(stale.getByText(/Switch to this machine/)).scrollIntoViewIfNeeded();
      if (shots)
        await desktop.screenshot({ path: join(shots, `advanced-desktop-${colorScheme}.png`) });
      await expect.soft(hint).toBeVisible();
      await expect.soft(stale.getByText(/Switch to this machine/)).toHaveCount(0);
      // Cancelling beside an Offline badge must not say the machine keeps running.
      await stale.getByRole("button", { name: "Cancel Offline machine", exact: true }).click();
      const dialog = desktop.getByRole("dialog", { name: "Cancel Offline machine?" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS("opacity", "1");
      if (shots)
        await desktop.screenshot({ path: join(shots, `cancel-desktop-${colorScheme}.png`) });
      await expect.soft(dialog.getByText(/The machine is kept until/)).toBeVisible();
      await expect.soft(dialog.getByText(/keeps running/)).toHaveCount(0);
      await dialog.getByRole("button", { name: "Keep it", exact: true }).click();
      await desktop
        .locator("#cloud-machine-second-machine")
        .getByRole("button", { name: "Cancel Second machine", exact: true })
        .click();
      const running = desktop.getByRole("dialog", { name: "Cancel Second machine?" });
      await expect(running.getByText(/The machine keeps running until/)).toBeVisible();
      await running.getByRole("button", { name: "Keep it", exact: true }).click();
    } finally {
      await wide.close();
    }
  }
});
