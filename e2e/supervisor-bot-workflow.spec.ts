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

/** What a session shows in one place: its state word and its actions, "Ask …" aside. */
async function sessionIn(place: Locator) {
  await expect(place).toBeVisible({ timeout: 20000 });
  const word = (await place.locator("[data-session-word]").first().textContent())?.trim() ?? "";
  const actions = (await place.locator("[data-session-actions] button").allTextContents())
    .map((text) => text.trim())
    .filter((text) => text && !text.startsWith("Ask "));
  return { word, actions };
}

const overviewRow = (page: Page, id: string) =>
  page.locator(`li[data-session-row][data-session-id="${id}"]`);
const chatRow = (page: Page, id: string) =>
  page$(page).getByRole("log").locator(`div[data-session-row][data-session-id="${id}"]`);
const boardCard = (page: Page, id: string) =>
  page.locator(`li[data-session-card][data-session-id="${id}"]`);

/** Done starts folded in the Overview: opened when the row is there, so it can be read. */
async function showInOverview(page: Page, row: Locator) {
  const done = page.getByRole("region", { name: "Done" }).getByRole("button", { name: "Done" });
  await expect(async () => {
    if (
      !(await row.isVisible()) &&
      (await done.count()) &&
      (await done.getAttribute("aria-expanded")) === "false"
    )
      await done.click();
    await expect(row).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
}

/** The session as the bot's Overview, the Supervisor's chat and its Kanban show it: all alike. */
async function everywhere(page: Page, bot: string, id: string, word: string, actions: string[]) {
  await openBot(page, bot);
  await openOverview(page);
  await showInOverview(page, overviewRow(page, id));
  await expect(overviewRow(page, id).locator("[data-session-word]")).toHaveText(word, {
    timeout: 20000,
  });
  const overview = await sessionIn(overviewRow(page, id));
  await openSupervisor(page);
  await view(page, "Chat");
  await expect(chatRow(page, id).locator("[data-session-word]")).toHaveText(word, {
    timeout: 20000,
  });
  const chat = await sessionIn(chatRow(page, id));
  await view(page, "Kanban");
  await expect(boardCard(page, id).locator("[data-session-word]")).toHaveText(word, {
    timeout: 20000,
  });
  const card = await sessionIn(boardCard(page, id));
  await view(page, "Chat");
  expect({ overview, chat, card }).toEqual({
    overview: { word, actions },
    chat: { word, actions },
    card: { word, actions },
  });
}

test("a bot's session reads the same in its Overview, the Supervisor's chat and the Kanban", async ({
  page,
}) => {
  test.setTimeout(240000);
  const name = `Same ${stamp()}`;
  const seeded = await seedSupervisorWorkspaces(url, { delegate: false, bot: name });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await expect(page$(page)).toBeVisible();
    await sendToChat(url, seeded.tests, "Please approve the test command", "needs_input");
    await sendToChat(url, seeded.ui, "Pick a question color", "needs_input");
    await sendToChat(url, seeded.notes, "Please fail this check", "failed");

    await everywhere(page, name, seeded.tests, "Needs your approval", [
      "Allow once",
      "Decline",
      "Open chat",
    ]);
    await everywhere(page, name, seeded.ui, "Needs your answer", ["Answer", "Open chat"]);
    await everywhere(page, name, seeded.notes, "Failed", ["Try again", "Open chat"]);

    // Sidebar: a failure's dot is red, a waiting chat's yellow.
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const dot = (id: string) => sidebar.locator(`[data-agent-id="${id}"] [data-row-state] > span`);
    await expect(dot(seeded.notes)).toHaveClass(/bg-destructive/);
    await expect(dot(seeded.tests)).toHaveClass(/bg-warning/);
    await expect(dot(seeded.tests)).not.toHaveClass(/bg-destructive/);

    // A failure keeps its mark and Try again once it has been opened.
    await sidebar.locator(`[data-agent-id="${seeded.notes}"]`).click();
    await expect(dot(seeded.notes)).toHaveCount(0, { timeout: 20000 });
    await everywhere(page, name, seeded.notes, "Failed", ["Try again", "Open chat"]);

    // An answered question shows the answer given, not what was asked.
    await openSupervisor(page);
    await view(page, "Kanban");
    await boardCard(page, seeded.ui).getByRole("button", { name: "Answer", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review Needs you item" });
    await review.getByText("Blue", { exact: true }).click();
    await review.getByRole("button", { name: /^Submit/ }).click();
    await expect(review).toHaveCount(0);
    await view(page, "Chat");
    await everywhere(page, name, seeded.ui, "Finished", ["Open chat"]);
    await expect(boardCard(page, seeded.ui)).toHaveCount(0);
    await view(page, "Kanban");
    await expect(boardCard(page, seeded.ui).locator("[data-session-line]")).toHaveText("Blue");
    await expect(boardCard(page, seeded.ui)).not.toContainText("Which color?");
    await view(page, "Chat");

    // An approval allowed from a row finishes.
    await chatRow(page, seeded.tests).getByRole("button", { name: "Allow once" }).click();
    await everywhere(page, name, seeded.tests, "Finished", ["Open chat"]);

    // A stopped chat reads Stopped everywhere, and never as finished.
    await sendToChat(url, seeded.tests, "hold for feedback", "working");
    await openBot(page, name);
    await openOverview(page);
    await expect(overviewRow(page, seeded.tests).locator("[data-session-word]")).toHaveText(
      "Working",
      { timeout: 20000 },
    );
    await overviewRow(page, seeded.tests)
      .getByRole("button", { name: "Stop", exact: true })
      .click();
    await everywhere(page, name, seeded.tests, "Stopped", ["Open chat"]);
    await openSupervisor(page);
    await view(page, "Kanban");
    await expect(
      page.locator(`[data-board-column="Done"] li[data-session-id="${seeded.tests}"]`),
    ).toBeVisible();
    await expect(boardCard(page, seeded.tests)).not.toContainText("Finished");
    await view(page, "Chat");
  } finally {
    await seeded();
    await removeBot(url, seeded.botId);
  }
});

test("a bot's work shows as live session rows in its reply group, a new row for later work", async ({
  page,
}) => {
  test.setTimeout(120000);
  const seeded = await seedSupervisorWorkspaces(url, { delegate: false, bot: `Lead ${stamp()}` });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await chooseProvider(page$(page));
    await openBot(page, seeded.botName);
    await chooseProvider(page$(page));
    const log = page$(page).getByRole("log");
    const delegate =
      "Check the game and the release notes. Tell me when anything needs my approval.";
    await sendIn(page, delegate);
    await expect(log).toContainText("I sent work to", { timeout: 20000 });
    const group = page$(page).locator("[data-bot-group]").last();
    const work = group.locator("[data-session-work]");
    const row = (id: string) => work.locator(`[data-session-id="${id}"]`);
    // One row per chat in the group the bot sent the work from, each as it is now.
    await expect(row(seeded.tests)).toHaveAttribute("data-session-row", "approval", {
      timeout: 20000,
    });
    await expect(row(seeded.ui)).toHaveAttribute("data-session-row", "working");
    await expect(row(seeded.notes)).toHaveAttribute("data-session-row", "done", { timeout: 20000 });
    await expect(work.locator("[data-session-row]")).toHaveCount(3);
    // In place of the chats' own notices.
    await expect(log.locator("[data-pending-input], [data-finished-quote]")).toHaveCount(0);
    await expect(log.getByRole("article", { name: /Release editor/ })).toHaveCount(0);
    // Stacked tight, two lines each at most when the actions fit.
    const boxes = await work
      .locator("[data-session-row]")
      .evaluateAll((rows) =>
        rows.map((r) => r.getBoundingClientRect()).map((b) => ({ top: b.top, bottom: b.bottom })),
      );
    for (let i = 1; i < boxes.length; i++)
      expect((boxes[i]?.top ?? 0) - (boxes[i - 1]?.bottom ?? 0)).toBeLessThan(4);
    for (const box of boxes) expect(box.bottom - box.top).toBeLessThan(64);
    // Updated in place: allowed, it finishes in the same row.
    await row(seeded.tests).getByRole("button", { name: "Allow once" }).click();
    await expect(row(seeded.tests)).toHaveAttribute("data-session-row", "done", {
      timeout: 20000,
    });
    await expect(row(seeded.tests).locator("[data-session-line]")).toHaveText(
      "The fixture test suite finished. All checks passed.",
    );
    await expect(work.locator("[data-session-row]")).toHaveCount(3);
    // The chat's name opens the chat.
    await row(seeded.notes).getByRole("link", { name: "Release editor" }).click();
    await expect(page.getByTestId("supervisor-page")).toBeHidden();
    await openBot(page, seeded.botName);

    // Later work in the same chats: new rows in the later group; the earlier ones keep theirs.
    await sendToChat(url, seeded.notes, "Please fail this check", "failed");
    await sendIn(page, delegate);
    await expect(page$(page).locator("[data-session-work]")).toHaveCount(2, { timeout: 20000 });
    const earlier = page$(page).locator("[data-session-work]").first();
    await expect(earlier.locator(`[data-session-id="${seeded.tests}"]`)).toHaveAttribute(
      "data-session-row",
      "done",
    );
    const later = page$(page).locator("[data-session-work]").last();
    await expect(later.locator(`[data-session-id="${seeded.tests}"]`)).toHaveAttribute(
      "data-session-row",
      "approval",
      { timeout: 20000 },
    );
    await expect(
      earlier
        .locator(`[data-session-id="${seeded.tests}"] [data-session-actions]`)
        .getByRole("button"),
    ).toHaveText(["Open chat"]);

    // Narrow: rows wrap, nothing overlaps or scrolls sideways.
    const toggle = page.locator("#supervisor-overview-toggle");
    if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
    await page.setViewportSize({ width: 720, height: 850 });
    const sideways = await log.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    const actions = later.locator(`[data-session-id="${seeded.tests}"] [data-session-actions]`);
    const line = later.locator(`[data-session-id="${seeded.tests}"] [data-session-state]`);
    await expect
      .poll(async () => {
        const [a, l] = [await actions.first().boundingBox(), await line.boundingBox()];
        return !!a && !!l && (a.y >= l.y + l.height - 1 || a.x >= l.x + l.width);
      })
      .toBe(true);
  } finally {
    await seeded();
    await removeBot(url, seeded.botId);
  }
});

test("each bot has the Supervisor's Kanban, of its own work, remembered per bot", async ({
  page,
}) => {
  test.setTimeout(120000);
  const seeded = await seedSupervisorWorkspaces(url, { delegate: false, bot: `Board ${stamp()}` });
  const other = `Quiet ${stamp()}`;
  try {
    await sendToChat(url, seeded.tests, "Please approve the test command", "needs_input");
    await sendToChat(url, seeded.ui, "hold for the HUD review", "working");
    await sendToChat(url, seeded.notes, "Hello there", "done");
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await chooseProvider(page$(page));
    await newBot(page, other);
    await openBot(page, seeded.botName);
    // The same switch, beside the Overview button, which stays.
    const toggle = page.locator("#supervisor-overview-toggle");
    await expect(page.locator("[data-supervisor-switch]")).toBeVisible();
    await expect(toggle).toBeVisible();
    await view(page, "Kanban");
    const board = page.locator("[data-board]");
    await expect(board).toBeVisible();
    // Its header stays, and so does the Overview panel.
    await expect(page.locator("[data-bot-title] [data-bot-name]").first()).toHaveText(
      seeded.botName,
    );
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("complementary", { name: "Overview" })).toBeVisible();
    // Only its own chats, in the shared card, which needs no owner on its own page.
    const column = (title: string) => board.locator(`[data-board-column="${title}"]`);
    await expect(column("Needs you").locator(`[data-session-id="${seeded.tests}"]`)).toBeVisible({
      timeout: 20000,
    });
    await expect(column("In progress").locator(`[data-session-id="${seeded.ui}"]`)).toBeVisible();
    await expect(column("Done").locator(`[data-session-id="${seeded.notes}"]`)).toBeVisible();
    await expect(board.locator("[data-session-card]")).toHaveCount(3);
    await expect(board.locator("[data-session-card] [data-bot-character]")).toHaveCount(0);
    await expect(
      column("Needs you").getByRole("button", { name: `Ask ${seeded.botName}` }),
    ).toBeVisible();
    // Another bot with nothing: three empty columns, in the chat until switched.
    await openBot(page, other);
    await expect(board).toHaveCount(0);
    await view(page, "Kanban");
    await expect(board.locator("[data-board-column]")).toHaveCount(3);
    await expect(board.locator("[data-board-card]")).toHaveCount(0);
    // Each bot's view is its own, as last switched there.
    await view(page, "Chat");
    await openBot(page, seeded.botName);
    await expect(board).toBeVisible();
    await openSupervisor(page);
    await expect(
      page.locator("[data-supervisor-switch]").getByRole("tab", { name: "Chat", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    // The Supervisor's Kanban is unchanged: every bot's work, each card naming its bot.
    await view(page, "Kanban");
    await expect(
      board.locator(`[data-session-id="${seeded.tests}"] [data-bot-character]`),
    ).toHaveCount(1);
    await view(page, "Chat");
  } finally {
    await seeded();
    await removeBot(url, seeded.botId);
    const id = await bots(page)
      .getByRole("button", { name: other, exact: true })
      .getAttribute("data-bot-id", { timeout: 2000 })
      .catch(() => null);
    if (id) await removeBot(url, id);
  }
});

test("an owned workspace chat names its owner beside its title, and opens its page", async ({
  page,
}) => {
  test.setTimeout(120000);
  const owned = await seedSupervisorWorkspaces(url, { delegate: false, bot: `Owner ${stamp()}` });
  const team = await seedSupervisorWorkspaces(url);
  const plain = await seedSupervisorWorkspaces(url, { delegate: false });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await chooseProvider(page$(page));
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const openChat = async (id: string) => {
      await sidebar.locator(`[data-agent-id="${id}"]`).first().click();
      await expect(page.locator("[data-workspace-tab-row]")).toBeVisible();
    };
    const owner = page.locator("[data-chat-owner-title]");
    // A bot's chat: its still character, at least 16px, and its name.
    await openChat(owned.tests);
    await expect(owner).toHaveAttribute("data-chat-owner-title", owned.botName);
    // Beside the chat's title in its header, not across the bar.
    const title = owner.locator("xpath=preceding-sibling::span[1]");
    await expect(title).toHaveText(/\S/);
    const [titleBox, ownerBox] = [await title.boundingBox(), await owner.boundingBox()];
    expect(titleBox && ownerBox && ownerBox.x - (titleBox.x + titleBox.width)).toBeLessThan(12);
    await expect(owner).toContainText(owned.botName);
    const mark = owner.locator("[data-bot-character]");
    await expect(mark).toHaveAttribute("data-motion", "still");
    expect((await mark.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(16);
    // The sidebar's owner mark says whose it is, as its tooltip and to assistive tech.
    const sideMark = sidebar.locator(`[data-agent-id="${owned.tests}"] [data-chat-owner]`).first();
    await expect(sideMark.getByRole("img")).toHaveAccessibleName(owned.botName);
    await sideMark.hover();
    await expect(page.getByRole("tooltip")).toHaveText(owned.botName);
    // Its name opens the bot's page.
    await owner.click();
    await expect(page.locator("[data-bot-title] [data-bot-name]").first()).toHaveText(
      owned.botName,
    );
    // The original Supervisor's chats name it.
    await openChat(team.tests);
    await expect(owner).toHaveAttribute("data-chat-owner-title", "Supervisor");
    await owner.click();
    await expect(page$(page)).toBeVisible();
    await expect(page.locator("[data-bot-title] [data-bot-name]")).toHaveCount(0);
    // A chat no bot owns shows nothing new.
    await openChat(plain.tests);
    await expect(owner).toHaveCount(0);
  } finally {
    await owned();
    await team();
    await plain();
    await removeBot(url, owned.botId);
  }
});

test("a new bot starts with a body and colour no other bot has", async ({ page }) => {
  test.setTimeout(120000);
  const made: string[] = [];
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await chooseProvider(page$(page));
    const dialog = page.getByRole("dialog", { name: "New bot" });
    const chosen = async (group: string) =>
      dialog
        .getByRole("radiogroup", { name: group })
        .locator("input:checked")
        .getAttribute("aria-label");
    const looks: string[] = [];
    for (const n of [1, 2, 3, 4]) {
      await page.getByRole("button", { name: "New bot", exact: true }).click();
      await expect(dialog).toBeVisible();
      // Flat, with the first face; the first body and colour in the registry no one has.
      expect(await chosen("Material")).toBe("Flat");
      expect(await chosen("Face")).toBe("Face 01");
      looks.push(`${await chosen("Body")} ${await chosen("Color")}`);
      if (n === 4) break;
      const name = `Fresh ${n} ${stamp()}`;
      await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
      await dialog.getByRole("button", { name: "Create", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      made.push(
        (await bots(page).getByRole("button", { name, exact: true }).getAttribute("data-bot-id")) ??
          "",
      );
    }
    // The Supervisor is Yellow, so the Supervisor body's next colours, in order.
    expect(looks).toEqual([
      "Supervisor Stone",
      "Supervisor Olive",
      "Supervisor Terracotta",
      "Supervisor Blue",
    ]);
    await page.keyboard.press("Escape");
    // Editing a bot is unchanged: it opens on that bot's own look.
    await bots(page)
      .getByRole("button", { name: /^Fresh 2 / })
      .click();
    await page
      .locator("[data-bot-title]")
      .getByRole("button", { name: /settings$/ })
      .click();
    const settings = page.getByRole("dialog", { name: /^Fresh 2 / });
    await expect(
      settings.getByRole("radiogroup", { name: "Color" }).locator("input:checked"),
    ).toHaveAttribute("aria-label", "Olive");
    await page.keyboard.press("Escape");
  } finally {
    for (const id of made) if (id) await removeBot(url, id);
  }
});
