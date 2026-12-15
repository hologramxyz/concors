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
}) => {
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
    await desktop.getByRole("button", { name: "Switch machine" }).click();
    await desktop.getByRole("menuitem", { name: /Second machine Online/i }).click();
    await seedProject(desktop, "Phone review", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    await signedIn(phone);
    await managedHost(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors workspace"]');
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "Tasks", exact: true }).click();
    await expect(ui.getByRole("button", { name: "List", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await ui.locator("[data-session-card] button").filter({ hasText: "Phone review" }).click();
    const dialog = ui.getByRole("dialog");
    await expect(dialog).toContainText("Which color?");
    await dialog.getByRole("button", { name: "Open chat", exact: true }).click();
    const composer = dialog.locator("[data-agent-composer]");
    await expect(composer).toBeVisible();
    // Fullscreen image styles used to make light-mode text white and the composer shrink.
    expect(
      await dialog.evaluate(
        (d) => getComputedStyle(d).color === getComputedStyle(d.ownerDocument.body).color,
      ),
    ).toBe(true);
    expect((await composer.boundingBox())?.width).toBeGreaterThan(180);
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});
