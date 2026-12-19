import { mkdtemp, rm } from "node:fs/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, signedIn, test } from "../signed-in.ts";
import { chooseProvider } from "../support/agents.ts";
import { seedProject } from "../support/projects.ts";

/**
 * The design system fixes round: the screens it changed (an empty and a drafted composer, the
 * model picker, Settings, a dialog, fields) and the screens on the polish watch list (text sizes
 * and lost edges), light and dark, in screens/design-system-fixes/app/. Run with
 * DS_CAPTURE=fixes.record.ts and playwright.config.ts. A step that fails is noted in
 * test-results/design-system/fixes-failures-<theme>.json and the take goes on. DS_SHOTS (relative
 * to the repo) changes the folder; DS_ONLY, a comma-separated list of shot names, saves only those
 * (every step still runs, since later ones build on earlier ones).
 */
const shots = join(
  import.meta.dirname,
  "../..",
  process.env["DS_SHOTS"] ?? "screens/design-system-fixes/app",
);
const only = process.env["DS_ONLY"]?.split(",").filter(Boolean);
const checks = join(import.meta.dirname, "../../test-results/design-system");

test("design system fixes capture", async ({ page }, info) => {
  const theme = info.project.name;
  mkdirSync(shots, { recursive: true });
  const failures: string[] = [];
  const shot = async (name: string, step: () => Promise<unknown>) => {
    try {
      await step();
      await page.waitForTimeout(500);
      if (!only || only.includes(name))
        await page.screenshot({ path: join(shots, `${name}-${theme}.png`) });
    } catch (error) {
      failures.push(`${name}: ${String(error).split("\n")[0]}`);
      await page.keyboard.press("Escape").catch(() => undefined);
    }
  };
  const away = () => page.mouse.move(1430, 890);
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  const directory = await mkdtemp(join(tmpdir(), "concors-design-system-fixes-"));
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
    const send = page.getByRole("button", { name: "Send message", exact: true });

    await shot("01-chat-empty-composer", async () => {
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await expect(composer).toBeEnabled();
      await expect(send).toBeDisabled();
      await away();
    });
    await shot("02-chat-draft", async () => {
      await composer.fill("Run the tests again and tell me what failed");
      await expect(send).toBeEnabled();
      await away();
    });
    await shot("02-chat-keyboard-focus", async () => {
      // Tab back into the composer from the control after it: keyboard focus draws the full ring.
      await page.locator(".agent-composer-form button:visible").first().focus();
      await page.keyboard.press("Shift+Tab");
      await expect(composer).toBeFocused();
      await expect(composer).toHaveAttribute("data-keyboard-focus");
      await away();
    });
    await shot("03-model-picker", async () => {
      await page.getByRole("button", { name: "Agent and model", exact: true }).first().click();
      await expect(page.getByRole("listbox").first()).toBeVisible();
    });
    await page.keyboard.press("Escape");
    await shot("04-search-field", async () => {
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog")).toBeVisible();
    });
    await page.keyboard.press("Escape");

    // A rich turn: tool steps, command output and a sub-agent, for the lost-edges watch list.
    await shot("12-chat-steps", async () => {
      await composer.fill("rich hold");
      await send.click();
      await expect(page.getByLabel("Sub-agent activity")).toContainText("Check the test coverage");
      await page.waitForTimeout(1500);
      await away();
    });
    await shot("13-sub-agent-split", async () => {
      await page
        .getByLabel("Sub-agent activity")
        .getByRole("button", { name: "Open agent details", exact: true })
        .click();
      await expect(page.getByRole("complementary", { name: "Sub-agent details" })).toBeVisible();
      await away();
    });
    await page
      .getByRole("button", { name: "Interrupt agent", exact: true })
      .click()
      .catch(() => undefined);

    const confirm = page.getByRole("dialog", { name: /^Delete “/ });
    await shot("05-dialog", async () => {
      const row = page
        .locator("[data-sidebar-row]")
        .filter({ has: page.locator("button[data-agent-id]") })
        .first();
      await row.hover();
      await row.getByRole("button", { name: /^Actions for / }).click();
      await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
      await expect(confirm).toBeVisible();
    });
    await confirm
      .getByRole("button", { name: "Cancel", exact: true })
      .click()
      .catch(() => page.keyboard.press("Escape"));

    await shot("14-schedules", async () => {
      await sidebar.getByRole("button", { name: "Schedules", exact: true }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Schedules" })).toBeVisible();
      await away();
    });
    await shot("15-schedule-form", async () => {
      await page.getByRole("button", { name: "New schedule", exact: true }).first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await away();
    });
    await page.keyboard.press("Escape");
    await shot("16-webhooks", async () => {
      await sidebar.getByRole("button", { name: "Webhooks", exact: true }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Webhooks" })).toBeVisible();
      await away();
    });
    await shot("17-resources", async () => {
      await sidebar.getByRole("button", { name: "Switch machine" }).click();
      await page.getByRole("menuitem", { name: "Resources", exact: true }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Resources" })).toBeVisible();
      await away();
    });
    await shot("18-pull-requests", async () => {
      await sidebar.getByRole("button", { name: "Pull requests", exact: true }).first().click();
      await expect(page.getByRole("heading", { level: 2, name: "Pull requests" })).toBeVisible();
      await away();
    });
    await shot("07-sidebar", async () => {
      await sidebar.getByText("Star Catcher").first().hover();
    });
    await shot("08-menu", async () => {
      await page.getByRole("button", { name: /^Account:/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.waitForTimeout(300);
    });
    await page.keyboard.press("Escape");
    await shot("06-settings", async () => {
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
    writeFileSync(join(checks, `fixes-failures-${theme}.json`), JSON.stringify(failures, null, 2));
    await rm(directory, { recursive: true, force: true });
  }
});
