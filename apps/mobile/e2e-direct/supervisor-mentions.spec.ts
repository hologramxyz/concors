import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../../packages/daemon-client/src/index.ts";
import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { seedSupervisorWorkspaces } from "../../../e2e/support/supervisor-fixture.ts";

test("the phone opens on Overview and mentions an agent with @ in the Supervisor's chat", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const cleanup = await seedSupervisorWorkspaces(mobileDesktopSocket, {
    delegate: false,
    work: true,
  });
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors workspace"]');
    const dismissAccount = ui.getByRole("button", { name: "Dismiss account connection" });
    const overview = ui.getByTestId("overview-page");
    await expect(overview).toBeVisible();
    if (await dismissAccount.isVisible()) await dismissAccount.click();
    await expect(overview.getByRole("region", { name: "Needs you" })).toContainText("pnpm test");
    // Done starts folded to its header, its dot standing for the finish nobody has opened.
    const done = overview.getByRole("region", { name: "Done" });
    const doneToggle = done.getByRole("button", { name: "Done", exact: true });
    await expect(doneToggle).toHaveAttribute("aria-expanded", "false");
    await expect(done.locator("[data-header-unseen]")).toBeVisible();
    await doneToggle.click();
    await expect(done.locator("[data-header-unseen]")).toHaveCount(0);
    await expect(done.getByText("Hello from Codex").first()).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("mobile-overview.png"),
      animations: "disabled",
    });
    await ui
      .getByRole("banner")
      .getByRole("button", { name: "Ask Supervisor", exact: true })
      .click();
    const composer = ui.getByRole("textbox", { name: "Message Codex", exact: true });
    await composer.fill("Ask @ga");
    await expect(ui.getByRole("listbox", { name: "Mention" })).toContainText("Game QA");
    await page.screenshot({
      path: test.info().outputPath("mobile-mentions.png"),
      animations: "disabled",
    });
    await ui.getByRole("option", { name: /Game QA/ }).click();
    await expect(composer).toHaveValue("Ask @Game QA ");
  } finally {
    await cleanup();
  }
});

test("the phone shows a long command in full and answers it on its card", async ({ page }) => {
  test.setTimeout(180_000);
  const cleanup = await seedSupervisorWorkspaces(mobileDesktopSocket, {
    delegate: false,
    work: true,
  });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "test", name: "phone approval rows", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // Release editor asks to run a command too long for one line; Game QA's "pnpm test" fits.
    const sent = await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "Please approve the long command" },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status)
      .toBe("needs_input");
    await page.goto("/");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors workspace"]');
    const overview = ui.getByTestId("overview-page");
    await expect(overview).toBeVisible();
    const dismissAccount = ui.getByRole("button", { name: "Dismiss account connection" });
    if (await dismissAccount.isVisible()) await dismissAccount.click();
    const needsYou = overview.getByRole("region", { name: "Needs you" });
    const longRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Release editor" });
    const shortRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Game QA" })
      .first();
    await expect(shortRow).toContainText("pnpm test");
    // The whole command, wrapped on the narrow screen, right above its answers.
    const command = longRow.locator("[data-overview-command]");
    await expect(command).toContainText("echo TIMEOUT");
    expect(await command.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(ui.getByRole("dialog", { name: "Review Needs you item" })).toHaveCount(0);
    await longRow.getByRole("button", { name: "Decline" }).click();
    await expect(longRow).toHaveCount(0);
    await shortRow.getByRole("button", { name: "Open Game QA" }).click();
    await expect(overview).toHaveCount(0);
    await expect(ui.getByTestId("supervisor-page")).toHaveCount(0);
    await expect(ui.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
