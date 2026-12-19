import { mkdtemp, rm } from "node:fs/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, signedIn, test } from "../signed-in.ts";
import { chooseProvider } from "../support/agents.ts";
import { seedProject } from "../support/projects.ts";

/**
 * The app check for the design system: the key screens of the browser build, light and dark, with
 * nothing but the tokens and shared components changed. Each step that fails is noted in
 * test-results/design-system/failures-<theme>.json and the take goes on, so one broken step never hides the rest.
 */
const shots = join(import.meta.dirname, "../../screens/design-system/app");
const checks = join(import.meta.dirname, "../../test-results/design-system");

test("design system app check", async ({ page }, info) => {
  const theme = info.project.name;
  mkdirSync(shots, { recursive: true });
  const failures: string[] = [];
  const shot = async (name: string, step: () => Promise<unknown>) => {
    try {
      await step();
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(shots, `${name}-${theme}.png`) });
    } catch (error) {
      failures.push(`${name}: ${String(error).split("\n")[0]}`);
      await page.keyboard.press("Escape").catch(() => undefined);
    }
  };
  const away = (target: Page = page) => target.mouse.move(1430, 890);
  const directory = await mkdtemp(join(tmpdir(), "concors-design-system-"));
  try {
    await page.addInitScript(() => {
      localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
      localStorage.setItem(
        "concors.notifications.v2",
        JSON.stringify({ sound: false, desktop: false }),
      );
    });
    await signedIn(page, "Dekid");
    await page.goto("/");
    await seedProject(page, "Star Catcher", directory);
    const composer = page.getByRole("textbox", { name: "Message Codex" });

    await shot("01-empty-state", async () => {
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await expect(composer).toBeEnabled();
      await away();
    });
    await shot("02-chat-running", async () => {
      await composer.fill("hold this stream");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(page.getByRole("log")).toContainText("Hello from");
      await away();
    });
    await shot("03-chat-finished", async () => {
      await page.getByRole("button", { name: "Interrupt agent", exact: true }).click();
      await composer.fill("hello again");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(page.getByText(/^Worked for /).last()).toBeVisible({ timeout: 30_000 });
      await away();
    });
    await shot("04-model-picker", async () => {
      await page.getByRole("button", { name: "Agent and model", exact: true }).first().click();
      await expect(page.getByRole("listbox").first()).toBeVisible();
    });
    await page.keyboard.press("Escape");
    await shot("05-sidebar", async () => {
      const nav = page.getByRole("navigation").first();
      await nav.getByText("Star Catcher").first().hover();
    });
    await shot("06-menu", async () => {
      await page.getByRole("button", { name: /^Account:/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    });
    await page.keyboard.press("Escape");
    await shot("07-search", async () => {
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.type("hello");
    });
    await page.keyboard.press("Escape");
    const confirm = page.getByRole("dialog", { name: /^Delete “/ });
    await shot("08-dialog", async () => {
      const row = page
        .locator("[data-sidebar-row]")
        .filter({ has: page.locator("button[data-agent-id]") })
        .first();
      await row.hover();
      await row.getByRole("button", { name: /^Actions for / }).click();
      await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
      await expect(confirm).toBeVisible();
    });
    await shot("09-toast", async () => {
      await confirm.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: "Chat deleted" })).toBeVisible();
      await away();
    });
    await shot("10-settings", async () => {
      await page.getByRole("button", { name: /^Account:/ }).click();
      await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
      await expect(page.getByRole("button", { name: "Back to app", exact: true })).toBeVisible();
      await page
        .getByRole("button", { name: /Appearance/ })
        .first()
        .click()
        .catch(() => undefined);
      await away();
    });
  } finally {
    mkdirSync(checks, { recursive: true });
    writeFileSync(join(checks, `failures-${theme}.json`), JSON.stringify(failures, null, 2));
    await rm(directory, { recursive: true, force: true });
  }
});
