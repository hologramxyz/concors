import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { deleteBot as removeBot } from "./support/supervisor-fixture.ts";

// How a bot's workspace chats read wherever they show: the bot's chat and its Overview, the
// Supervisor's chat and its Kanban, and the sidebar.

const url = "ws://127.0.0.1:7429/ws";
const stamp = () => String(Date.now()).slice(-5);

const page$ = (page: Page) => page.getByTestId("supervisor-page");
const bots = (page: Page) =>
  page.getByRole("navigation", { name: "Primary" }).getByRole("region", { name: "Bots" });

/** The visible chat's composer dock, at the foot of the page. */
const footer = (page: Page) =>
  page.locator('[data-testid="supervisor-page"] [data-pane-id]:not(.hidden) [data-chat-footer]');

async function footBottom(page: Page) {
  const box = await footer(page).boundingBox();
  return box ? Math.round(box.y + box.height) : -1;
}

async function newBot(page: Page, name: string) {
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function sendIn(page: Page, text: string) {
  await page$(page).getByRole("textbox", { name: "Message Codex", exact: true }).fill(text);
  await page$(page).getByRole("button", { name: "Send message", exact: true }).click();
}

async function openBot(page: Page, name: string) {
  await bots(page).getByRole("button", { name, exact: true }).click();
  await expect(page.locator("[data-bot-title] [data-bot-name]").first()).toHaveText(name);
}

async function openSupervisor(page: Page) {
  await bots(page).getByRole("button", { name: "Supervisor", exact: true }).click();
}

test("the message box stays at the foot of a bot's and the Supervisor's chat, empty or not", async ({
  page,
}) => {
  test.setTimeout(120000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page$(page)).toBeVisible();
  await chooseProvider(page$(page));
  const supervisorFoot = await footBottom(page);
  const name = `Foot ${stamp()}`;
  await newBot(page, name);
  await chooseProvider(page$(page));
  // Empty: the greeting and its quick actions at the top, the message box at the foot.
  const welcome = page.locator(
    '[data-testid="supervisor-page"] [data-pane-id]:not(.hidden) [data-chat-welcome]',
  );
  await expect(welcome).toBeVisible();
  await expect(welcome.getByRole("button").first()).toBeVisible();
  const empty = await footBottom(page);
  const viewport = page.viewportSize();
  const shell = await page$(page).boundingBox();
  expect(empty).toBe(shell && Math.round(shell.y + shell.height));
  expect(supervisorFoot).toBe(empty);
  const greeting = await welcome.boundingBox();
  expect(greeting && greeting.y).toBeLessThan((viewport?.height ?? 0) / 3);
  // Sending the first message moves nothing: the box was where it stays.
  const moves: number[] = [];
  const watch = setInterval(() => void footBottom(page).then((y) => moves.push(y)), 50);
  await sendIn(page, "Hello there");
  await expect(page$(page).getByRole("log")).toContainText("Hello from Codex", { timeout: 20000 });
  clearInterval(watch);
  await expect(welcome).toHaveCount(0);
  expect(await footBottom(page)).toBe(empty);
  expect(moves.filter((y) => y !== -1 && y !== empty)).toEqual([]);
  // The Supervisor's, at the same place.
  await openSupervisor(page);
  await expect(footer(page)).toBeVisible();
  expect(await footBottom(page)).toBe(empty);
  await openBot(page, name);
  await removeBot(
    url,
    (await bots(page).getByRole("button", { name, exact: true }).getAttribute("data-bot-id")) ?? "",
  );
});
