import { expect, test } from "@playwright/test";
import { openMobileSettingsPage } from "../../../e2e/support/mobile-settings.ts";

// Capture the public mobile surfaces in both appearances. Native SwiftUI drawing and the software
// keyboard still require device acceptance; the same bridge has separate interaction coverage.
test.use({ deviceScaleFactor: 1 });
for (const colorScheme of ["light", "dark"] as const) {
  test(`visual audit of mobile pages and drawers in ${colorScheme}`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.addInitScript(() => {
      window.addEventListener("message", (event) => {
        const message = event.data?.concorsMobile;
        if (window.parent !== window && message?.type === "state")
          message.state.safeArea = { top: 59, bottom: 34, left: 0, right: 0 };
      });
    });
    await page.goto("/?view=workspaces");
    await expect(page.getByRole("button", { name: "Explore demo" })).toBeVisible();
    const capture = async (name: string) => {
      await page.screenshot({
        path: test.info().outputPath(`${colorScheme}-${name}.png`),
        animations: "disabled",
        // Metro's refresh badge is development chrome outside the product UI.
        style: ".__expo_fast_refresh { visibility: hidden !important; }",
      });
    };
    await page
      .getByRole("img", { name: "Concors", exact: true })
      .evaluate((image: HTMLImageElement) => image.decode());
    await capture("welcome");
    await page.getByRole("button", { name: "Explore demo" }).click();
    const ui = page.frameLocator('iframe[title="Concors project"]');
    const input = ui.getByRole("textbox", { name: "Message Codex" });
    await expect(input).toBeVisible();
    await capture("chat-approval");
    await ui.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect(ui.locator(".mobile-composer-primary button:not([inert] *)")).toHaveAttribute(
      "aria-label",
      "Start dictation",
    );
    await capture("chat-idle");
    await input.fill("Review this layout before sending.");
    await capture("composer-expanded");
    await ui.getByRole("button", { name: "Agent and model", exact: true }).click();
    await expect(ui.getByRole("dialog", { name: "Agent and model", exact: true })).toHaveAttribute(
      "data-mobile-drawer",
      "true",
    );
    await capture("model-picker");
    await page.keyboard.press("Escape");
    await input.fill("");
    await ui.getByRole("button", { name: "Browse your messages", exact: true }).click();
    await capture("message-history");
    await page.keyboard.press("Escape");
    // A phone's project and tabs are the sidebar's.
    await ui.locator("#mobile-sidebar-toggle").click();
    await ui.getByRole("button", { name: "Actions for Concors", exact: true }).first().click();
    await ui.getByRole("menuitem", { name: "New tab", exact: true }).click();
    await capture("new-tab");
    await page.keyboard.press("Escape");
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    await capture("files-capability");
    await ui.getByRole("button", { name: "Back to chat", exact: true }).click();
    await ui.locator("#mobile-sidebar-toggle").click();
    await ui.locator(".mobile-sidebar [data-sidebar-pane]").first().click();
    await expect(ui.getByLabel("Terminal output", { exact: true })).toBeVisible();
    await capture("terminal");
    await ui.locator("#mobile-sidebar-toggle").click();
    await capture("sidebar");
    await ui.getByRole("button", { name: "Search project", exact: true }).click();
    await capture("search");
    await page.keyboard.press("Escape");
    await ui.getByRole("combobox", { name: "Workspace", exact: true }).click();
    await capture("machines");
    await ui.getByRole("button", { name: "Resources", exact: true }).click();
    await expect(ui.getByRole("dialog", { name: "Resources", exact: true })).toContainText(
      "Test runner",
    );
    await capture("resources");
    await page.keyboard.press("Escape");
    await ui.locator("#mobile-sidebar-toggle").click();
    await ui.getByRole("button", { name: /^Account:/ }).click();
    await capture("account");
    await ui.getByRole("combobox", { name: "Organization", exact: true }).click();
    await capture("organizations");
    await page.keyboard.press("Escape");
    await ui.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = ui.getByRole("dialog", { name: "Settings", exact: true });
    await settings.getByRole("combobox", { name: "Settings section", exact: true }).click();
    await capture("settings-sections");
    await page.keyboard.press("Escape");
    for (const section of [
      "Account",
      "Appearance",
      "Shortcuts",
      "Notifications",
      "Machines",
      "Subscriptions",
      "MCP servers",
      "Plugins",
      "SSH keys",
      "About",
    ]) {
      await settings.getByRole("combobox", { name: "Settings section", exact: true }).click();
      await ui.getByRole("option", { name: section, exact: true }).click();
      await settings.locator(".mobile-settings-body").evaluate((el) => {
        el.scrollTop = 0;
      });
      if (section === "Subscriptions") {
        await expect(settings.getByText("Connecting…", { exact: true })).toHaveCount(0);
        await expect(settings).toContainText("Update its Concors service to manage subscriptions.");
      }
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        expect(
          await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          `${section} at ${width}px`,
        ).toBe(true);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await capture(`settings-${section.toLowerCase().replaceAll(" ", "-")}`);
      if (section === "Appearance") {
        await settings.getByRole("combobox", { name: "Theme", exact: true }).click();
        await capture("theme-picker");
        await page.keyboard.press("Escape");
      }
    }
    await page.keyboard.press("Escape");
    const openPage = async (name: string) => {
      await ui.locator("#mobile-sidebar-toggle").click();
      await ui
        .getByRole("dialog", { name: "Workspace sidebar" })
        .getByRole("button", { name, exact: true })
        .first()
        .click();
    };
    // Schedules is listed in Settings; Pull requests in the sidebar.
    await openMobileSettingsPage(ui, "Schedules");
    await expect(ui.getByText("Morning review")).toBeVisible();
    await capture("schedules");
    await ui.getByRole("button", { name: "New schedule", exact: true }).click();
    await expect(ui.getByRole("combobox", { name: "Provider", exact: true })).toBeEnabled();
    await capture("schedule-form");
    await ui.getByRole("combobox", { name: "Repeat", exact: true }).click();
    await capture("schedule-repeat");
    await page.keyboard.press("Escape");
    await openPage("Pull requests");
    await expect(ui.getByText("Keep the composer at the bottom of the screen")).toBeVisible();
    await capture("pull-requests");
    await ui.getByText("Keep the composer at the bottom of the screen").click();
    await capture("pull-request-detail");
    await page.goto("/support/report");
    await expect(page.getByText("Report content or a problem", { exact: true })).toBeVisible();
    await expect(page.getByText("support/report", { exact: true })).toHaveCount(0);
    await capture("support-report");
    await page.goto("/account/delete");
    await expect(page.getByText(/This preview has no signed-in Concors account/)).toBeVisible();
    await expect(page.getByText("account/delete", { exact: true })).toHaveCount(0);
    await capture("account-deletion-preview");
    expect(errors).toEqual([]);
  });
}
