import type { Page } from "@playwright/test";

function dockButton(page: Page, name: string) {
  return page
    .getByRole("complementary", { name: "Bot chats" })
    .getByRole("button", { name, exact: true });
}

function newBotDialog(page: Page) {
  return page.getByRole("dialog", { name: "New bot", exact: true });
}

export async function newBot(page: Page) {
  await dockButton(page, "Open bot chats").click();
  await dockButton(page, "New bot").click();
  const dialog = newBotDialog(page);
  await dialog.waitFor();
  return dialog;
}

export async function botSettings(page: Page) {
  await newBotDialog(page).getByLabel("Bot settings", { exact: true }).click();
}

export async function botChoice(page: Page, label: "Runs on" | "Access", choice: string) {
  await newBotDialog(page).getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: choice, exact: true }).click();
}

type Template = "Engineer" | "Designer" | "Researcher" | "Writer" | "Reviewer" | "Custom";

export async function chooseTemplate(page: Page, template: Template) {
  const dialog = newBotDialog(page);
  await dialog.getByRole("button", { name: "Use this avatar" }).click();
  await dialog.getByRole("button", { name: template, exact: true }).click();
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
  await chooseTemplate(page, template);
  await dialog.getByRole("button", { name: "Create bot" }).click();
}

export async function openFullBot(page: Page, name: string) {
  await dockButton(page, "Open bot chats").click();
  await dockButton(page, name).click();
  await dockButton(page, "Open full chat").click();
}
