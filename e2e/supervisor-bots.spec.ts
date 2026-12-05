import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { needsYouCount } from "./support/overview.ts";

// These specs work on Overview's Board, which a person's first visit opens on List.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("concors.overview-view") === null)
      localStorage.setItem("concors.overview-view", "board");
  });
});
import { chooseProvider } from "./support/agents.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

test("the Supervisor's avatar blinks, glances while it works, and keeps still with Reduce Motion", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const eyes = page.locator("[data-supervisor-header] [data-bot-eyes]");
  // Idle, it only blinks: once within three to six seconds, a 150ms close and open.
  await expect(eyes).not.toHaveAttribute("data-glance");
  await expect(eyes.locator("[data-blink]")).toHaveCount(1, { timeout: 8000 });
  await expect(eyes.locator("[data-blink] rect").first()).toHaveCSS("animation-name", "bot-blink");
  await expect(eyes.locator("[data-blink] rect").first()).toHaveCSS("animation-duration", "0.15s");
  // The avatars in the sidebar never move.
  await expect(
    page.getByRole("navigation", { name: "Primary" }).locator("[data-blink]"),
  ).toHaveCount(0);
  // While it works, its eyes also glance from side to side.
  await chooseProvider(page);
  const bot = page.getByTestId("supervisor-page");
  await bot.getByRole("textbox", { name: "Message Codex", exact: true }).fill("Please hold");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(eyes).toHaveAttribute("data-glance", "");
  await expect(eyes).toHaveCSS("animation-name", "bot-glance");
  // With Reduce Motion on, nothing moves.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(eyes).not.toHaveAttribute("data-glance");
  await expect(eyes.locator("[data-blink]")).toHaveCount(0);
  await page.waitForTimeout(6500);
  await expect(eyes.locator("[data-blink]")).toHaveCount(0);
  await bot.getByRole("button", { name: "Interrupt agent", exact: true }).click();
});

test("Overview counts what needs you, and its board's card opens the review", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  // It counts everything, so what other tests left waiting counts too.
  const count = needsYouCount(page);
  const before = await count();
  // The Supervisor's own approval, on its own turn, counts.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(count, { timeout: 20000 }).toBe(before + 1);
  const total = before + 1;
  // The Supervisor's button carries a dot in the Needs you colour while anything waits.
  await expect(page.locator("[data-supervisor-button-dot] > span")).toHaveClass(/bg-warning/);
  // The same number the board's Needs you column holds.
  await expect(page.locator('[data-board-column="Needs you"] [data-board-card]')).toHaveCount(
    total,
  );
  await expect(page.locator('[data-board-column="Needs you"] [data-group-needs-count]')).toHaveText(
    String(total),
  );
  // Its card opens the review on it.
  await page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    // The Supervisor's own item: its card is named for it.
    .filter({ has: page.getByRole("heading", { name: "Supervisor", exact: true }) })
    .getByRole("button", { name: /^Review / })
    // Its title, clear of the answers the card carries.
    .click({ position: { x: 6, y: 6 } });
  const card = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(card.getByRole("status")).toHaveText(new RegExp(`^Needs you \\d+ of ${total}$`));
  // Its title in plain words, no "Approve:" and no path. Its own item, so no chat line; behind
  // "Details", the file, the full path only in the tooltip.
  await expect(card.getByRole("heading")).toHaveText("Wants to write haiku.txt");
  await expect(card.getByRole("link")).toHaveCount(0);
  await card.getByRole("button", { name: "Details" }).click();
  const file = card.locator("[data-overview-review-details] p[title]");
  await expect(file).toHaveText("haiku.txt");
  await expect(file).toHaveAttribute("title", /^\/.*\/haiku\.txt$/);
  expect(await card.evaluate((el) => el.innerText)).not.toMatch(/\/(Users|tmp|var|private)\//);
  // The order: title, the request, then the answers.
  const tops = await card.evaluate((el) =>
    ["h3", "[data-overview-review-details]", "[data-overview-review-actions]"].map(
      (selector) => el.querySelector(selector)?.getBoundingClientRect().top ?? -1,
    ),
  );
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  await card.getByRole("button", { name: "Allow once" }).click();
  if (await card.count()) await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect.poll(count).toBe(before);
});

test("every chat shows on Overview whoever started it, and a sub chat joins it as it starts", async ({
  page,
}) => {
  test.setTimeout(90000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  const sub = `Level QA ${String(Date.now()).slice(-5)}`;
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    // Only the person has used these chats: they are on the board all the same, in their
    // columns, and Game QA's approval is counted.
    const board = page.locator("[data-board]");
    await expect(board).toBeVisible();
    const column = (title: string) => board.locator(`[data-board-column="${title}"]`);
    await expect(
      column("Needs you").locator("[data-board-card]", { hasText: "Game QA" }),
    ).toHaveCount(1);
    await expect(
      column("Working").locator("[data-board-card]", { hasText: "HUD polish" }),
    ).toHaveCount(1);
    await expect(
      column("Ready for review").locator("[data-board-card]", { hasText: "Release editor" }),
    ).toHaveCount(1);
    await expect.poll(needsYouCount(page)).toBeGreaterThan(0);

    // A sub chat the Supervisor starts is on the board as soon as it has replied.
    const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
    await composer.fill(`Start a sub chat named ${sub}`);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(start.getByRole("log")).toContainText(`I started ${sub}.`, { timeout: 20000 });
    const subCard = board.locator("[data-board-card]", { hasText: sub });
    await expect(subCard).toHaveCount(1, { timeout: 20000 });
  } finally {
    await cleanup();
  }
});

test("a question card on the board answers from the Needs you review", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  // The Supervisor's own question, on its own turn.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please ask me a question");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  // In its own chat, its question block names it, not its agent.
  await expect(page.locator("[data-pending-input] h3")).toHaveText("Supervisor needs your input", {
    timeout: 20000,
  });
  const card = page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: "Which color?" });
  await expect(card).toHaveCount(1);
  // In its footer: its age at the left, then asking the Supervisor (its icon, named by its
  // tooltip, shown while the card is hovered or focused), then Answer, the size and outline style
  // of every answer on Overview, at the right edge.
  const answer = card.getByRole("button", { name: "Answer", exact: true });
  await expect(answer).toHaveAttribute("data-size", "xs");
  await expect(answer).toHaveAttribute("data-variant", "outline");
  const ask = card.getByRole("button", { name: "Ask Supervisor", exact: true });
  await expect(ask).toHaveCSS("opacity", "0");
  await card.hover({ position: { x: 4, y: 4 } });
  await expect(ask).toHaveCSS("opacity", "1");
  const [cardBox, answerBox, askBox] = [
    await card.boundingBox(),
    await answer.boundingBox(),
    await ask.boundingBox(),
  ];
  expect(answerBox && askBox && askBox.x + askBox.width < answerBox.x).toBe(true);
  expect(
    cardBox && answerBox && cardBox.x + cardBox.width - (answerBox.x + answerBox.width),
  ).toBeLessThan(16);
  // Asking about it opens the Supervisor's quick chat, closed or not, with its own conversation
  // named in the message by its avatar.
  const popup = page.getByRole("region", { name: "Supervisor", exact: true });
  await page.locator("[data-supervisor-button]").click();
  await expect(popup).toBeHidden();
  await ask.click();
  await expect(popup).toBeVisible();
  const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
  await expect(composer).toHaveValue(/^@\S/);
  await expect(start.locator("[data-mention-marks] svg[data-bot-mark]")).toBeVisible();
  // On an opaque cover, so the "@" under it never shows through the avatar.
  const cover = start.locator("[data-mention-marks] svg[data-bot-mark]").locator("../..");
  expect(
    await cover.evaluate((el) => {
      const [, , , alpha = "1"] = getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? [];
      return Number(alpha);
    }),
  ).toBe(1);
  await composer.fill("");
  await answer.click();
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(dialog.getByRole("heading")).toHaveText("Which color?");
  await dialog.getByRole("radio").first().click();
  await dialog.getByRole("button", { name: "Submit answer" }).click();
  await expect(card).toHaveCount(0);
  // The dialog moves on to anything else that waits (other specs share the daemon).
  if (await dialog.count()) await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // The answer reaches the chat.
  await expect(start.getByRole("log")).toContainText("Blue");
});

test("needs you is yellow everywhere, with readable counts, and red only for failures", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const count = needsYouCount(page);
  const before = await count();
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  // Overview's row and the board's Needs you column count it: yellow, with dark text that reads
  // in both themes.
  await expect.poll(count, { timeout: 20000 }).toBe(before + 1);
  const pill = page.locator("[data-overview-nav] [data-needs-you-count]");
  // The same pill on the Board's column (the List's header has it too).
  const badges = [
    pill,
    page.locator('[data-board-column="Needs you"] [data-group-needs-count] [data-needs-you-count]'),
  ];
  const contrast = (badge: (typeof badges)[number]) =>
    badge.evaluate((element) => {
      const rgb = (color: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        if (!context) return [0, 0, 0];
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const luminance = (color: string) => {
        const [r = 0, g = 0, b = 0] = rgb(color).map((value) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(element);
      const [a, b] = [luminance(style.color), luminance(style.backgroundColor)].sort(
        (x, y) => y - x,
      );
      return ((a ?? 0) + 0.05) / ((b ?? 0) + 0.05);
    });
  const root = page.locator("html");
  for (const dark of [false, true]) {
    await root.evaluate((html, dark) => html.classList.toggle("dark", dark), dark);
    for (const badge of badges) {
      await expect(badge).toHaveClass(/bg-warning/);
      await expect(badge).toHaveClass(/text-warning-foreground/);
      expect(await contrast(badge)).toBeGreaterThan(4.5);
    }
  }
  // Nothing that waits on the person is red on the board; only a failure is.
  await expect(page.locator("[data-board] .bg-destructive")).toHaveCount(0);
  const card = page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: "Write" });
  await card.getByRole("button", { name: "Allow once" }).first().click();
  // Answered, it leaves Needs you and the count.
  await expect(card).toHaveCount(0);
  await expect.poll(count).toBeLessThanOrEqual(before);
});

test("a failed step in the Supervisor's chat says what happened in plain words, its output behind the chevron", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-failed-command");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const step = page.locator('article[data-tool-status="failed"]');
  await expect(step).toBeVisible({ timeout: 20000 });
  await expect(step.locator("[data-step-failure]")).toHaveText("Something went wrong");
  // Never the raw output on the row: no error text, no JSON.
  await expect(step).not.toContainText("Error: expected");
  await expect(step).not.toContainText("{");
  // The raw detail stays behind the row's chevron.
  await step.getByRole("button").first().click();
  await expect(step).toContainText("Error: expected 'Ran a command' to be 'Ran pnpm test'");
  await expect(step.locator("[data-step-failure]")).toHaveCount(0);
});

test("an empty reply shows neither in the chat nor in the sidebar", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-empty-reply");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  // The empty reply itself is not shown in the chat, nor its copy button.
  await expect(
    start.getByRole("log").getByText("primitive-empty-reply", { exact: true }),
  ).toBeVisible({
    timeout: 20000,
  });
  await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(start.getByRole("log")).not.toContainText(/no response requested/i);
  await expect(page.getByRole("navigation", { name: "Primary" })).not.toContainText(
    /no response requested/i,
  );
});

test("the chat timeline fades out above the composer and ends with its last message whole", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const box = start.getByRole("textbox", { name: "Message Codex", exact: true });
  for (const text of [
    "First",
    "Second",
    "Third",
    "Fourth",
    "Fifth",
    "Sixth",
    "Seventh",
    "Eighth",
  ].map((word) => `${word} note`)) {
    await box.fill(text);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(start.getByRole("log").getByText(text, { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
      timeout: 20000,
    });
  }
  const log = start.getByRole("log", { name: "Chat timeline" });
  const fade = start.locator("[data-chat-bottom-fade]");
  // The page's colour over the timeline's last 24px, down to where the timeline ends.
  await expect(fade).toHaveCSS("background-image", /linear-gradient/);
  const [fadeBox, logBox] = [await fade.boundingBox(), await log.boundingBox()];
  expect(fadeBox && Math.abs(fadeBox.height - 24)).toBeLessThan(1);
  expect(
    fadeBox && logBox && Math.abs(fadeBox.y + fadeBox.height - (logBox.y + logBox.height)),
  ).toBeLessThan(1);
  // At the end, the last message sits whole above the fade.
  await expect(start.locator("[data-chat-latest]")).toHaveCount(0);
  const last = log.locator("[data-message-id]").last();
  await expect
    .poll(async () => {
      const [lastBox, edge] = [await last.boundingBox(), await fade.boundingBox()];
      return lastBox && edge ? lastBox.y + lastBox.height - edge.y : 999;
    })
    .toBeLessThanOrEqual(0.5);
  // Scrolled up, Latest floats over the fade and takes no room from the timeline.
  await log.hover();
  await page.mouse.wheel(0, -600);
  const latest = start.locator("[data-chat-latest]");
  await expect(latest.getByRole("button", { name: "Latest" })).toBeVisible();
  const [latestBox, after, edge] = [
    await latest.getByRole("button").boundingBox(),
    await log.boundingBox(),
    await fade.boundingBox(),
  ];
  expect(after && logBox && Math.abs(after.height - logBox.height)).toBeLessThan(1);
  expect(latestBox && edge && latestBox.y + latestBox.height > edge.y).toBe(true);
  // Text behind it is blurred, as behind the Supervisor's name card.
  await expect(latest.getByRole("button", { name: "Latest" })).toHaveCSS(
    "backdrop-filter",
    /blur\(/,
  );
  expect(latestBox && after && latestBox.y + latestBox.height <= after.y + after.height + 0.5).toBe(
    true,
  );
});

test("a dismissed question reads as dismissed, not as a failure", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-dismissed-question");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const row = start
    .getByRole("log")
    .getByRole("article", { name: "Tool call" })
    .filter({ hasText: "Which heading style?" })
    .last();
  await expect(row).toBeVisible({ timeout: 20000 });
  await expect(row.getByText("Dismissed", { exact: true })).toHaveClass(/text-muted-foreground/);
  await expect(row.locator(".text-destructive")).toHaveCount(0);
  await expect(row).not.toContainText("Failed");
  await expect(row.locator("[data-step-failure]")).toHaveCount(0);
});

/** Sends a message in the open chat and waits for its turn to end or stop on a request. */
async function sendIn(page: Page, text: string) {
  const start = page.getByTestId("supervisor-page");
  await start.getByRole("textbox", { name: "Message Codex", exact: true }).fill(text);
  await start.getByRole("button", { name: "Send message", exact: true }).click();
}

/** Asks the Supervisor to start a workspace chat in Star Catcher that waits on an approval. */
async function approvalFrom(page: Page, chat: string) {
  await sendIn(
    page,
    `Start a workspace chat named ${chat} in Star Catcher for: Please approve the haiku write`,
  );
  const log = page.getByTestId("supervisor-page").getByRole("log", { name: "Chat timeline" });
  // The Supervisor's update rows sit in its "earlier results" folds, without answers of their own.
  const approval = log.getByRole("article", { name: `${chat} needs your approval`, exact: true });
  await expect(async () => {
    await log
      .locator('article[aria-label="Earlier results"] > button[aria-expanded="false"]')
      .evaluateAll((toggles) => toggles.forEach((toggle) => (toggle as HTMLElement).click()));
    await expect(approval).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
  await expect(approval.getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
  return approval;
}

/** The chat's card in the Board's Needs you column, where its answers are. */
const boardCard = (page: Page, chat: string) =>
  page.locator('[data-board-column="Needs you"] [data-board-card]').filter({ hasText: chat });

test("an answered request shrinks to one line saying how, wherever it was answered", async ({
  page,
}) => {
  test.setTimeout(150000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const stamp = String(Date.now()).slice(-5);
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const log = start.getByRole("log", { name: "Chat timeline" });
    const shrunk = async (chat: string, word: string) => {
      const line = log.locator("article[data-answered]").filter({ hasText: chat });
      await expect(async () => {
        for (const toggle of await log
          .getByRole("article", { name: /answered|Earlier results/ })
          .getByRole("button", { expanded: false })
          .all())
          await toggle.click();
        await expect(line).toHaveCount(1, { timeout: 1000 });
      }).toPass({ timeout: 20000 });
      // One muted line: the chat, what it asked, and how it was answered.
      await expect(line).toHaveAttribute("data-answered", word);
      await expect(line).toContainText("haiku.txt");
    };
    // From its card on the Board.
    const first = `Row ${stamp}`;
    await approvalFrom(page, first);
    await boardCard(page, first).getByRole("button", { name: "Allow once" }).click();
    await shrunk(first, "Allowed once");
    // From the Needs you dialog, opened from its card.
    const second = `Dialog ${stamp}`;
    await approvalFrom(page, second);
    await page
      .locator('[data-board-column="Needs you"] [data-board-card]')
      .filter({ hasText: second })
      .getByRole("button", { name: /^Review / })
      .click({ position: { x: 6, y: 6 } });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog.getByRole("link", { name: second })).toBeVisible();
    await dialog.getByRole("button", { name: "Decline", exact: true }).click();
    if (await dialog.count()) await page.keyboard.press("Escape");
    await shrunk(second, "Declined");
    // Declined from the board.
    const third = `Board ${stamp}`;
    await approvalFrom(page, third);
    await boardCard(page, third).getByRole("button", { name: "Decline", exact: true }).click();
    await shrunk(third, "Declined");
  } finally {
    await cleanup();
  }
});

test("the Supervisor asked for workspace work starts a named chat there, and its approvals come from it", async ({
  page,
}) => {
  test.setTimeout(120000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const chat = `Write haiku ${String(Date.now()).slice(-4)}`;
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    // As its instructions say, the Supervisor starts a chat named after the task in the workspace
    // and passes the request on; the work, and its approval, happen in that chat.
    const approval = await approvalFrom(page, chat);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const row = sidebar.locator("[data-agent-id]", { hasText: chat });
    await expect(row).toBeVisible({ timeout: 20000 });
    // Under its workspace: the nearest workspace row above it is Star Catcher's.
    const workspace = await row.evaluate((element) => {
      const rows = [...document.querySelectorAll("[data-workspace-row]")];
      const above = rows.filter(
        (r) => r.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return above.at(-1)?.querySelector("[data-workspace-id]")?.getAttribute("aria-label");
    });
    expect(workspace).toMatch(/^Star Catcher/);
    // Its row in the Supervisor's chat names the workspace, as any chat's row does.
    await expect(approval).toContainText("Star Catcher");
    await boardCard(page, chat).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(approval).toHaveCount(0);
    await expect(
      start.getByRole("log").locator('[data-answered="Declined"]', { hasText: chat }).last(),
    ).toBeVisible();
  } finally {
    await cleanup();
  }
});
