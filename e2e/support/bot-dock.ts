import { expect, type Page } from "@playwright/test";

function dockButton(page: Page, name: string) {
  return page
    .getByRole("complementary", { name: "Bot chats" })
    .getByRole("button", { name, exact: true });
}

/** The launcher: named for the bots its faces show ("Bots: pm, engineer and 3 more"). */
export function botLauncher(page: Page) {
  return page.getByRole("complementary", { name: "Bot chats" }).getByRole("button", {
    name: /^Bots(: |$)/,
  });
}

function newBotDialog(page: Page) {
  return page.locator("[data-new-bot]");
}

/**
 * The Bots list: the launcher opens it. In a narrow pane, where a chat stands in for the launcher,
 * it is that chat's All bots.
 */
export async function openBotList(page: Page) {
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await botLauncher(page).click();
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
  await openBotList(page);
  await dockButton(page, "New bot").click();
  const dialog = newBotDialog(page);
  await dialog.waitFor();
  return dialog;
}

export async function botSettings(page: Page) {
  await newBotDialog(page).getByLabel("Bot settings", { exact: true }).click();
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
    // Pressing "Connect your bots" again keeps the bot picked, and its row says it is the one.
    await dialog.getByRole("radio", { name: "Connect your bots" }).click();
    await expect(
      dialog
        .getByRole("group", { name: "Your bot" })
        .getByRole("button", { name: type, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByLabel("Bot settings", { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Connect " + type, exact: true }).click();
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
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
}

export async function createLocalBot(page: Page, template: Template) {
  const dialog = await newBot(page);
  await botSettings(page);
  const runtime = dialog.getByRole("combobox", { name: "Runs on", exact: true });
  if (!(await runtime.textContent())?.includes("Your computer")) {
    await botChoice(page, "Runs on", "Your computer");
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
