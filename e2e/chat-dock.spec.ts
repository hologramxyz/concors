import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

const box = async (target: Locator) => {
  const found = await target.boundingBox();
  if (!found) throw new Error("not on screen");
  return found;
};

async function shots(page: Page, name: string) {
  if (!process.env["CONCORS_SCREENS"]) return;
  await page.screenshot({ path: `screens/chat-dock-${name}-light.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: `screens/chat-dock-${name}-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });
}

test("what a working chat is doing sits in one block above the composer", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-dock-"));
  try {
    await page.setViewportSize({ width: 1360, height: 850 });
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Checkout", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("rich hold");
    await composer.press("Enter");

    const dock = page.locator("[data-chat-dock]");
    await expect(dock).toHaveCount(1);
    // Sub-agents, tasks and the live line share the block; none is drawn a second time outside it.
    await expect(dock.getByRole("region", { name: "Sub-agents" })).toBeVisible();
    await expect(dock.getByLabel("Agent tasks")).toBeVisible();
    await expect(dock.locator("[data-live-line]")).toBeVisible();
    await expect(page.getByRole("region", { name: "Sub-agents" })).toHaveCount(1);
    await expect(page.locator("[data-live-line]")).toHaveCount(1);
    await expect(page.locator("[data-chat-footer]").locator("[data-chat-dock]")).toHaveCount(1);
    // The block is as wide as the composer under it.
    const [above, below] = await Promise.all([
      box(dock),
      box(page.locator(".agent-composer-form")),
    ]);
    expect(Math.abs(above.x - below.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(above.width - below.width)).toBeLessThanOrEqual(1);

    await composer.fill("queued follow-up");
    await composer.press("ControlOrMeta+Enter");
    await expect(page.getByText("Queued", { exact: true })).toBeVisible();
    await shots(page, "working");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a question keeps the turn's status above it", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-dock-"));
  try {
    await page.setViewportSize({ width: 1360, height: 850 });
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Checkout", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("approve command");
    await composer.press("Enter");

    const asked = page.getByRole("region", { name: "Allow Codex to run this command?" });
    await expect(asked).toBeVisible();
    await expect(asked).toContainText("echo test");
    await expect(asked.getByTitle(directory)).toHaveCount(0);
    await expect(asked.getByText("This computer")).toHaveCount(0);
    await expect(asked.getByRole("button")).toHaveText(["Cancel turn", "Decline", "Allow once"]);
    const dock = page.locator("[data-chat-dock]");
    await expect(dock).toHaveCount(1);
    await expect(dock.locator("[data-live-line]")).toHaveText("Waiting for your approval");
    const [status, question, input] = await Promise.all([box(dock), box(asked), box(composer)]);
    expect(status.y + status.height).toBeLessThanOrEqual(question.y);
    expect(question.y + question.height).toBeLessThanOrEqual(input.y);
    await shots(page, "needs-you");

    // A message queued meanwhile joins the status above the question, not between it and the composer.
    await composer.fill("queued follow-up");
    await composer.press("ControlOrMeta+Enter");
    const queued = page.locator("[data-composer-queue]");
    await expect(queued).toContainText("queued follow-up");
    const [row, still, form] = await Promise.all([
      box(queued),
      box(asked),
      box(page.locator(".agent-composer-form")),
    ]);
    expect(row.y + row.height).toBeLessThanOrEqual(still.y);
    expect(still.y + still.height).toBeLessThanOrEqual(form.y);
    expect(form.y - (still.y + still.height)).toBeLessThanOrEqual(16);
    await shots(page, "needs-you-queued");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
