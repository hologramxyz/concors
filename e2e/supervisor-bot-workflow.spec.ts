import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import {
  deleteBot as removeBot,
  seedSupervisorWorkspaces,
  sendToChat,
} from "./support/supervisor-fixture.ts";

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

async function openOverview(page: Page) {
  const toggle = page.locator("#supervisor-overview-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

async function view(page: Page, name: "Chat" | "Kanban") {
  const tab = page.locator("[data-supervisor-switch]").getByRole("tab", { name, exact: true });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
}

/** A card on the Supervisor's Kanban, in a column, with this text. */
const card = (page: Page, column: string, text: string): Locator =>
  page.locator(`[data-board-column="${column}"] [data-board-card]`, { hasText: text });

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

test("a renamed bot's name updates on its waiting items without a reload", async ({ page }) => {
  test.setTimeout(120000);
  const before = `Namer ${stamp()}`;
  const after = `Renamed ${stamp()}`;
  const seeded = await seedSupervisorWorkspaces(url, { delegate: false, bot: before });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await expect(page$(page)).toBeVisible();
    await sendToChat(url, seeded.tests, "Please approve the test command", "needs_input");
    await openBot(page, before);
    await openOverview(page);
    const item = page.locator("[data-overview-needs-row]", { hasText: "Game QA" });
    await expect(item).toContainText(`Ask ${before}`, { timeout: 20000 });

    // Renamed from its avatar, as the person would.
    await page
      .locator("[data-bot-title]")
      .getByRole("button", { name: `${before} settings` })
      .click();
    const settings = page.getByRole("dialog", { name: before });
    await settings.getByRole("textbox", { name: "Name", exact: true }).fill(after);
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(settings).toHaveCount(0);

    // The Overview item and its review.
    await expect(item).toContainText(`Ask ${after}`);
    await expect(item).not.toContainText(before);
    // The row itself opens its review; its own buttons sit above it.
    await item.click({ position: { x: 8, y: 8 } });
    const review = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(review.locator("[data-overview-review-owner]")).toHaveText(after);
    await expect(review).toContainText(`Ask ${after}`);
    // The written explanation under them is the daemon's, kept as it was written.
    await page.keyboard.press("Escape");

    // The Kanban card.
    await openSupervisor(page);
    await view(page, "Kanban");
    const waiting = card(page, "Needs you", "Game QA");
    await expect(waiting).toContainText(after);
    await expect(waiting).not.toContainText(before);
    await view(page, "Chat");
  } finally {
    await seeded();
    await removeBot(url, seeded.botId);
  }
});
