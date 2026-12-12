import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";
import { openSettingsPage } from "./support/settings-pages.ts";

test("an agent makes a webhook for its chat, and the person takes its secret once", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-agent-webhook-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Agent webhook", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("Make me a webhook for ChatGPT");
    await composer.press("Enter");
    // The agent says where to finish; it never had the secret to show.
    const log = page.getByRole("log");
    await expect(log).toContainText("Your webhook is ready.");
    await expect(log).not.toContainText("cwh_");

    await openSettingsPage(page, "Webhooks");
    await expect(page.getByText("ChatGPT inbound", { exact: true })).toBeVisible();
    await expect(page.getByText(/An agent made this webhook/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("agent-webhook.png") });
    await page.getByRole("button", { name: "Get secret for ChatGPT inbound", exact: true }).click();
    // Shown once, then the card is an ordinary one.
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Secret", { exact: true })).toHaveValue(/^cwh_/);
    await page.keyboard.press("Escape");
    await expect(page.getByText(/An agent made this webhook/)).toHaveCount(0);
    await expect(page.getByText(/Secret ending in/)).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
