import { expect, type Page } from "@playwright/test";

function dockButton(page: Page, name: string) {
  return page
    .getByRole("complementary", { name: "Bot chats" })
    .getByRole("button", { name, exact: true });
}

/**
 * The launcher: named for the bots its faces show ("Bots: pm, engineer and 3 more"), or "New bot"
 * on the desktop until the person has one.
 */
export function botLauncher(page: Page) {
  return page.getByRole("complementary", { name: "Bot chats" }).locator("[data-bot-launcher]");
}

function newBotDialog(page: Page) {
  return page.locator("[data-new-bot]");
}

/**
 * The Bots list: the launcher opens it. In a narrow pane, where a chat stands in for the launcher,
 * it is that chat's All bots.
 */
export async function openBotList(page: Page, opened = false) {
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  if (!opened) await botLauncher(page).click();
  const list = dock.getByRole("searchbox", { name: "Search bots" }).or(dockButton(page, "New bot"));
  const all = dockButton(page, "All bots");
  await list.or(all).first().waitFor();
  if (!(await list.first().isVisible())) await all.click();
  return dock;
}

/** A bot's floating chat, picked from the list (or already open beside it). */
export async function openBotChat(page: Page, name: string) {
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await botLauncher(page).click();
  const row = dockButton(page, name);
  const chat = dock.getByRole("region", { name, exact: true });
  // A minimized chat's region is there but hidden: wait for whichever is shown.
  await row.or(chat).filter({ visible: true }).first().waitFor();
  if (await row.isVisible()) await row.click();
  return dock;
}

export async function newBot(page: Page) {
  const dialog = newBotDialog(page);
  await botLauncher(page).click();
  // With no bot yet the desktop launcher opens Add a bot itself; otherwise the list offers it.
  const close = dockButton(page, "Close bot chats");
  await dialog.or(close).first().waitFor();
  if (!(await dialog.isVisible())) {
    await openBotList(page, true);
    await dockButton(page, "New bot").click();
  }
  await dialog.waitFor();
  return dialog;
}

/** "Who is it for" on the first screen: a team bot moves to Concors Cloud by itself. */
export async function botAudience(page: Page, who: "Only me" | "My team") {
  await newBotDialog(page)
    .getByRole("radiogroup", { name: "Who is it for" })
    .getByRole("radio", { name: who, exact: true })
    .click();
}

export async function botSettings(page: Page) {
  await newBotDialog(page).locator("[data-bot-settings-line]").click();
}

/** Template, or a bot that runs on its own service: the choice at the top of New bot. */
export async function botType(page: Page, type: "Template" | "Devin" | "Grok Bot") {
  const dialog = newBotDialog(page);
  const back = dialog.getByRole("button", { name: "Back", exact: true });
  if (await back.isVisible()) await back.click();
  await dialog
    .getByRole("radiogroup", { name: "Bot type" })
    .getByRole("radio", { name: type === "Template" ? "Create on Concors" : "Connect your bots" })
    .click();
  if (type !== "Template") {
    await dialog
      .getByRole("group", { name: "Your bot" })
      .getByRole("button", { name: type, exact: true })
      .click();
    await expect(
      dialog.getByRole("heading", { name: "Connect " + type, exact: true }),
    ).toBeVisible();
    await expect(dialog.locator("[data-bot-settings-line]")).toHaveCount(0);
  }
}

export async function botChoice(
  page: Page,
  label: "Runs on" | "Access" | "Connection",
  choice: string,
) {
  await newBotDialog(page).getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: choice, exact: true }).click();
}

type Template = "Engineer" | "Designer" | "Researcher" | "Writer" | "Reviewer" | "Custom";

export async function chooseTemplate(page: Page, template: Template) {
  const dialog = newBotDialog(page);
  await dialog.getByRole("button", { name: template, exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Create bot", exact: true })).toBeEnabled();
}

export async function createLocalBot(page: Page, template: Template) {
  const dialog = await newBot(page);
  await botSettings(page);
  const runtime = dialog.getByRole("combobox", { name: "Runs on", exact: true });
  if (!(await runtime.textContent())?.includes("This computer")) {
    await botChoice(page, "Runs on", "This computer");
  }
  await dialog.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await chooseTemplate(page, template);
  await dialog.getByRole("button", { name: "Create bot" }).click();
}

export async function openFullBot(page: Page, name: string) {
  await openBotChat(page, name);
  await dockButton(page, "Expand").click();
}
