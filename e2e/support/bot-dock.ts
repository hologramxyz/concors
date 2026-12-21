import type { Page } from "@playwright/test";

function dockButton(page: Page, name: string) {
  return page
    .getByRole("complementary", { name: "Bot chats" })
    .getByRole("button", { name, exact: true });
}

export async function newBot(page: Page) {
  await dockButton(page, "Open bot chats").click();
  await dockButton(page, "New bot").click();
}

export async function openFullBot(page: Page, name: string) {
  await dockButton(page, "Open bot chats").click();
  await dockButton(page, name).click();
  await dockButton(page, "Open full chat").click();
}
