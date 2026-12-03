import { expect, test, type Page } from "@playwright/test";
import { DIRECT_MESSAGES_FLAG } from "../src/demo/direct-messages";
import { SHARED_WITH_ME_FLAG } from "../src/demo/server";

/**
 * Direct messages on a phone: the sidebar section with unread counts, a group with a live session
 * card and one that is private, and tagging a bot, which answers. The demo person is in a team
 * only with `?demo-direct-messages` (src/demo/direct-messages.ts); without it, nothing shows.
 */
const workspace = (page: Page) => page.frameLocator('iframe[title="Concors workspace"]');
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-dm-shots";

async function open(page: Page, flags: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?view=workspaces${flags}`);
  await page.getByRole("button", { name: "Explore demo" }).click();
  const ui = workspace(page);
  await expect(ui.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
  return ui;
}

test("someone with no team sees no direct messages on the phone", async ({ page }) => {
  const ui = await open(page, "");
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await expect(ui.getByRole("region", { name: "Workspaces" })).toBeVisible();
  await expect(ui.getByRole("region", { name: "Direct messages" })).toHaveCount(0);
});

for (const mode of ["dark", "light"] as const)
  test(`direct messages on a phone, ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    const ui = await open(page, `&${DIRECT_MESSAGES_FLAG}`);
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const section = ui.getByRole("region", { name: "Direct messages" });
    await expect(section.getByRole("button", { name: "Simone, 1 unread" })).toBeVisible();
    await expect(section.getByRole("button", { name: /^Launch crew/ })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/phone-1-sidebar-${mode}.png`, animations: "disabled" });

    await section.getByRole("button", { name: /^Launch crew/ }).click();
    await expect(ui.getByRole("heading", { name: "Launch crew" })).toBeVisible();
    const log = ui.getByRole("log", { name: "Conversation" });
    await expect(log.getByRole("button", { name: /Pricing page fix, Working/ })).toBeVisible();
    await expect(log.locator('[data-session-card="private"]')).toContainText("Private chat");
    await expect(log.locator('[data-dm-message="bot"]')).toContainText("Holding it.");
    await page.screenshot({
      path: `${SHOTS}/phone-2-conversation-${mode}.png`,
      animations: "disabled",
    });

    const composer = ui.getByRole("textbox", { name: "Message Launch crew" });
    await composer.fill("@Gro");
    await ui.getByRole("option", { name: /Growthooor/ }).click();
    await composer.pressSequentially("is the post ready?");
    await page.screenshot({ path: `${SHOTS}/phone-3-tag-${mode}.png`, animations: "disabled" });
    await composer.press("Enter");
    await expect(
      log.getByRole("status").filter({ hasText: "Growthooor is answering" }),
    ).toBeVisible();
    await expect(log.locator('[data-dm-message="bot"]').last()).toContainText("On it.", {
      timeout: 15_000,
    });
    await page.screenshot({ path: `${SHOTS}/phone-4-answer-${mode}.png`, animations: "disabled" });

    // New message, as a phone sheet.
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "New message" }).click();
    const dialog = ui.getByRole("dialog", { name: "New message" });
    await expect(dialog.getByRole("region", { name: "People" })).toContainText("Dashk");
    await dialog.getByRole("button", { name: "Dashk" }).click();
    await page.screenshot({
      path: `${SHOTS}/phone-5-new-message-${mode}.png`,
      animations: "disabled",
    });
  });

for (const mode of ["dark", "light"] as const)
  test(`direct messages beside Shared with you on a phone, ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    const ui = await open(page, `&${DIRECT_MESSAGES_FLAG}&${SHARED_WITH_ME_FLAG}`);
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const messages = ui.getByRole("region", { name: "Direct messages" });
    const shared = ui.getByRole("region", { name: "Shared with you" });
    const workspaces = ui.getByRole("region", { name: "Workspaces" });
    await expect(messages.getByRole("button", { name: "Simone, 1 unread" })).toBeVisible();
    await expect(shared).toBeVisible();
    // As the mocks have it: Direct messages, then Workspaces, then Shared with you.
    const top = async (region: typeof shared) => (await region.boundingBox())?.y ?? 0;
    expect(await top(messages)).toBeLessThan(await top(workspaces));
    expect(await top(workspaces)).toBeLessThan(await top(shared));
    await shared.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${SHOTS}/combined/phone-sidebar-${mode}.png`,
      animations: "disabled",
    });
  });

const PANEL_SHOTS = process.env["CONCORS_DM_PANEL_SHOTS"] ?? `${SHOTS}/dm-panel`;

for (const mode of ["dark", "light"] as const)
  test(`a card's chat opens full screen and Back returns to the conversation, ${mode}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    const ui = await open(page, `&${DIRECT_MESSAGES_FLAG}`);
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui
      .getByRole("region", { name: "Direct messages" })
      .getByRole("button", { name: /^Launch crew/ })
      .click();
    const log = ui.getByRole("log", { name: "Conversation" });
    const card = log.getByRole("button", { name: /Pricing page fix, Working/ });
    await expect(card).toBeVisible();
    // Somewhere other than the bottom, so Back can be seen to keep the place.
    await log.evaluate((element) => {
      element.scrollTop = Math.max(0, (element.scrollHeight - element.clientHeight) / 2);
    });
    const before = await log.evaluate((element) => element.scrollTop);
    await page.screenshot({
      path: `${PANEL_SHOTS}/phone-1-dm-${mode}.png`,
      animations: "disabled",
    });

    await card.click();
    await expect(ui.getByRole("heading", { name: "Pricing page fix" })).toBeVisible();
    await expect(ui.getByRole("log", { name: "Chat timeline" })).toBeVisible();
    await expect(ui.getByRole("textbox", { name: /^Message / })).toBeVisible();
    await expect(log).toHaveCount(0);
    const back = ui.getByRole("button", { name: "Back to conversation" });
    await expect(back).toBeVisible();
    await page.screenshot({
      path: `${PANEL_SHOTS}/phone-2-chat-${mode}.png`,
      animations: "disabled",
    });

    await back.click();
    await expect(ui.getByRole("heading", { name: "Launch crew" })).toBeVisible();
    await expect(log).toBeVisible();
    expect(await log.evaluate((element) => element.scrollTop)).toBe(before);
    await expect(ui.getByRole("button", { name: "Open sidebar", exact: true })).toBeVisible();
    await page.screenshot({
      path: `${PANEL_SHOTS}/phone-3-back-${mode}.png`,
      animations: "disabled",
    });
  });
