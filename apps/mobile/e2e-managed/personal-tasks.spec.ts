import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

test("review a desktop agent’s question and continue its chat on a phone", async ({
  page: desktop,
  browser,
}, info) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-tasks-"));
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
  });
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone review", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    await signedIn(phone, undefined, undefined, { teamPilot: true });
    await managedHost(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "Tasks", exact: true }).click();
    await ui.getByRole("button", { name: "Display options", exact: true }).click();
    const list = ui.getByRole("button", { name: "List", exact: true });
    await expect(list).toHaveAttribute("aria-pressed", "true");
    await phone.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await phone.screenshot({ path: info.outputPath("phone.png") });
    await ui.locator("[data-session-card] button").filter({ hasText: "Phone review" }).click();
    const task = ui.getByRole("dialog");
    await expect(task.getByLabel("Message this session")).toBeVisible();
    await task.getByRole("link").click();
    await expect(task).toHaveCount(0);
    await expect(ui.locator("[data-team-page]")).toHaveCount(0);
    await expect(ui.locator("[data-pending-input]:visible")).toContainText("Which color?");
    await phone.screenshot({ path: info.outputPath("phone-question.png") });
    // Reload without the explicit workspace link. A pilot account with a live
    // bookmark should resume this chat instead of landing on the task board.
    await phone.goto("http://localhost:8088/?view=teams");
    await expect(ui.getByRole("button", { name: "Open sidebar", exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(ui.locator("[data-pending-input]:visible")).toContainText("Which color?");
    await expect(ui.locator("[data-team-page]")).toHaveCount(0);
    // The chat's question card sends a single question's pick at once.
    await ui.getByRole("radio", { name: "Blue Use blue" }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toHaveCount(0);
    const composer = ui.locator("[data-agent-composer]:visible");
    await expect(composer).toBeVisible();
    expect((await composer.boundingBox())?.width).toBeGreaterThan(180);
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});
