import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../../packages/daemon-client/src/index.ts";
import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { seedSupervisorWorkspaces } from "../../../e2e/support/supervisor-fixture.ts";

// Already failing on prototype-supervisor-bots (its button lost the count, and the drawer lists
// only the Supervisor's chats). Rewritten for the phone's Overview page once it lists every chat
// ("List and Board views on Overview").
test.fixme("the phone shows Overview in a drawer and mentions an agent with @", async ({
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
    if (await dismissAccount.isVisible()) await dismissAccount.click();
    await ui.getByRole("button", { name: "Overview, 1 need you" }).click();
    const drawer = ui.getByRole("dialog", { name: "Overview" });
    await expect(drawer).toHaveAttribute("data-mobile-drawer", "true");
    await expect(drawer.getByRole("region", { name: "Needs you" })).toContainText("pnpm test");
    // Done starts folded to its header, its dot standing for the finish nobody has opened.
    const done = drawer.getByRole("region", { name: "Done" });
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
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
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

test.fixme("the phone expands a long command and answers directly in Overview", async ({
  page,
}) => {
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
    const dismissAccount = ui.getByRole("button", { name: "Dismiss account connection" });
    if (await dismissAccount.isVisible()) await dismissAccount.click();
    // The phone's daemon keeps the earlier test's chats, so it counts theirs too.
    await ui.getByRole("button", { name: /^Overview, \d+ need you$/ }).click();
    const drawer = ui.getByRole("dialog", { name: "Overview", exact: true });
    const needsYou = drawer.getByRole("region", { name: "Needs you" });
    const longRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Release editor" });
    const shortRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Game QA" })
      .first();
    const long = longRow.locator("[data-overview-fold]");
    await expect(shortRow).toContainText("pnpm test");
    await long.click();
    const card = ui.getByRole("dialog", { name: "Review Needs you item" });
    await expect(card).toHaveCount(0);
    await expect(long).toHaveAttribute("aria-expanded", "true");
    await expect(long).toContainText("echo TIMEOUT");
    await longRow.getByRole("button", { name: "Decline" }).click();
    await expect(longRow).toHaveCount(0);
    await shortRow.getByRole("button", { name: "Open Game QA" }).click();
    await expect(drawer).toHaveCount(0);
    await expect(ui.getByTestId("supervisor-page")).toHaveCount(0);
    await expect(ui.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
