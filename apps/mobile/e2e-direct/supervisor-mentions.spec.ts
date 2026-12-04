import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../../packages/daemon-client/src/index.ts";
import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { seedSupervisorWorkspaces } from "../../../e2e/support/supervisor-fixture.ts";

test("the phone opens on Overview's list and mentions an agent with @ in the Supervisor's sheet", async ({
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
    // Overview is the first screen: its list, every chat in it, and no Board on a phone.
    await expect(ui.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    const list = ui.locator("[data-overview-list]");
    await expect(list.getByRole("region", { name: "Needs you" })).toContainText("Game QA");
    await expect(list.getByRole("region", { name: "Working" })).toContainText("HUD polish");
    const ready = list.getByRole("region", { name: "Ready for review" });
    await expect(ready).toContainText("Hello from Codex");
    await expect(ui.getByRole("tablist", { name: "Overview view" })).toHaveCount(0);
    await expect(ui.getByRole("button", { name: /^Workspaces shown:/ })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("mobile-overview.png"),
      animations: "disabled",
    });
    // The Supervisor's sheet, from its button, mentions a chat with @.
    await ui.locator("[data-supervisor-button]").click();
    const composer = ui.getByRole("textbox", { name: "Message Codex", exact: true });
    await composer.fill("Ask @ga");
    await expect(ui.getByRole("listbox", { name: "Mention" })).toContainText("Game QA");
    await page.screenshot({
      path: test.info().outputPath("mobile-mentions.png"),
      animations: "disabled",
    });
    await ui.getByRole("option", { name: /Game QA/ }).click();
    await expect(composer).toHaveValue("Ask @Game QA ");
    await composer.fill("");
  } finally {
    await cleanup();
  }
});

test("the phone shows waiting items in plain words and answers directly in Overview", async ({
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
    // Release editor asks to run a long command; Game QA asks to run "pnpm test".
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
    // Overview is the first screen.
    const overview = ui.locator("[data-overview-list]");
    const needsYou = overview.getByRole("region", { name: "Needs you" });
    const longRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Release editor" });
    const shortRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Game QA" })
      .first();
    // Each says what it needs in a plain sentence, never the command itself.
    await expect(shortRow.locator("[data-overview-sentence]")).toBeVisible();
    await expect(shortRow).not.toContainText("pnpm test");
    await expect(longRow.locator("[data-overview-sentence]")).toBeVisible();
    await expect(longRow).not.toContainText("echo TIMEOUT");
    await expect(longRow.locator("pre, code")).toHaveCount(0);
    await longRow.getByRole("button", { name: "Decline" }).click();
    await expect(longRow).toHaveCount(0);
    // Anywhere on the row clear of its own controls; its answers sit across the middle.
    await shortRow
      .getByRole("button", { name: "Open Game QA" })
      .click({ position: { x: 6, y: 6 } });
    await expect(overview).toHaveCount(0);
    await expect(ui.getByTestId("supervisor-page")).toHaveCount(0);
    await expect(ui.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
