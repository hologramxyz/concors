import type { Locator, Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";
import { overviewNav, supervisorNav } from "./support/overview.ts";

const url = "ws://127.0.0.1:7429/ws";

/** A connection of the spec's own, which leaves every answer to the page. */
async function connect() {
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "status message", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  await control.connect();
  await expect.poll(() => control.workspace).not.toBeNull();
  return {
    control,
    agent: (id: string) => control.agents.find((a) => a.id === id),
    send: async (sessionId: string, text: string) => {
      const sent = await control.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
    },
    close: () => {
      off();
      control.disconnect();
    },
  };
}

/** The popup's reply box, and the "Tab" key hint at the end of its suggestion. */
const replyOf = (popup: Locator) => popup.getByRole("textbox", { name: /Message/ });
const hintOf = (popup: Locator) => popup.locator("[data-suggestion-key]");

/** The one suggestion in the reply box: its words, muted, with the Tab hint; no pills anywhere. */
async function expectSuggestion(popup: Locator, text: string) {
  await expect(replyOf(popup)).toHaveAttribute("placeholder", text, { timeout: 20_000 });
  await expect(replyOf(popup)).toHaveAttribute("data-suggestion", text);
  await expect(hintOf(popup)).toHaveText("Tab");
  await expect(popup.getByRole("group", { name: "Quick actions" })).toHaveCount(0);
  await expect(popup.locator("[data-quick-pill]")).toHaveCount(0);
}

/** The Supervisor's page, opened from its sidebar row. */
async function openPopup(page: Page) {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "open"));
  await page.reload();
  const popup = page.locator("[data-supervisor-main]");
  await expect(popup).toBeVisible();
  return popup;
}

/** The latest answer in the popup's conversation with a card for `sessionId`'s chat waiting. */
const answerAbout = (page: Page, log: Locator, sessionId: string) =>
  log
    .locator("[data-status-message]")
    .filter({
      has: page.locator(
        `[data-chat-card="${sessionId}"]:is([data-chat-card-group="need-you"], [data-chat-card-group="your-call"])`,
      ),
    })
    .last();

/** An answer's prose, paragraph by paragraph. */
const paragraphsOf = (answer: Locator) => answer.locator("[data-answer-text] p").allTextContents();

test("opening the Supervisor answers in plain words with chat cards, answers nothing, and keeps raw rows in the fold", async ({
  page,
}) => {
  test.setTimeout(150_000);
  // Supervisor sends the fixture's chats their work, so it watches them; the fixture has looked.
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    // New since the last look: a push to the remote, which the rules make the person's call.
    await daemon.send(cleanup.notes, "Please approve the push");
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");

    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const answer = answerAbout(page, log, cleanup.notes);
    await expect(answer).toBeVisible({ timeout: 20_000 });
    // Prose: what needs the person and why, then what is still running; at most three sentences a
    // topic, never a command, never a risky request called safe, and never a pick: each card says
    // its own.
    const paragraphs = await paragraphsOf(answer);
    expect(paragraphs[0]).toBe(
      "Game QA wants to run its tests, safe to allow. Release editor wants to push to main, which needs your call: it changes git history or the remote, so check the branch before you answer.",
    );
    await expect(answer.locator("[data-answer-text]")).not.toContainText("My pick");
    expect(paragraphs.at(-1)).toMatch(/HUD polish is still working\.$/);
    for (const paragraph of paragraphs)
      expect(paragraph.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(3);
    const prose = paragraphs.join(" ");
    expect(prose).not.toMatch(/pnpm|git push|`/);
    expect(
      prose
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => sentence.includes("Release editor"))
        .some((sentence) => /\bsafe\b/.test(sentence)),
    ).toBe(false);
    // One compact card per chat it mentions: name, where it stands, Overview's mark.
    const cards = answer.locator("[data-chat-card]");
    await expect(cards).toHaveCount(3);
    const qa = answer.locator(`[data-chat-card="${cleanup.tests}"]`);
    await expect(qa.getByRole("button").first()).toContainText("Game QA");
    // Its pick on its second line, once the Supervisor has one; until then, where it stands.
    await expect(qa.locator("[data-chat-card-state]")).toHaveText(/^(?:Needs you|My pick: allow)$/);
    await expect(
      answer.locator(`[data-chat-card="${cleanup.ui}"] [data-chat-card-state]`),
    ).toHaveText("Working");
    // Only 12px and 13px type in the cards.
    const sizes = await cards.first().evaluate((root) => {
      const found = new Set<string>();
      for (const node of [root, ...root.querySelectorAll("*")])
        if ([...node.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim()))
          found.add(getComputedStyle(node).fontSize);
      return [...found];
    });
    expect(sizes.every((size) => ["12px", "13px"].includes(size))).toBe(true);
    // No answers of its own: one suggestion in the reply box, in plain words.
    await expect(answer.getByRole("button", { name: /^Allow/ })).toHaveCount(0);
    await expectSuggestion(popup, "Allow the safe request");

    // A card that waits on the person opens in place as an open Overview row: the command behind
    // "Show command", its answers in outline with the pick's subtle emphasis; pressed again, it
    // shuts.
    const toggle = qa.getByRole("button", { name: /Game QA/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const body = qa.locator("[data-status-body]");
    await expect(body.locator("pre")).toHaveCount(0);
    await body.getByRole("button", { name: "Show command" }).click();
    await expect(body.locator("pre")).toHaveText("pnpm test");
    await expect(body.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(body).toBeHidden();

    // No raw rows in the flow: the per-chat updates sit in the "earlier results" fold, and the
    // waiting rows in it have no answers of their own.
    const folds = log.getByRole("article", { name: "Earlier results" });
    await expect(folds.last().getByRole("button").first()).toHaveText(/^\d+ earlier results?/);
    await expect(log.locator("[data-folded-waiting]").filter({ visible: true })).toHaveCount(0);
    const waitingRow = log.getByRole("article", { name: "Game QA needs your approval" });
    await expect(async () => {
      await log
        .locator('article[aria-label="Earlier results"] > button[aria-expanded="false"]')
        .evaluateAll((toggles) => toggles.forEach((toggle) => (toggle as HTMLElement).click()));
      await expect(waitingRow.last()).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(waitingRow.last().locator("[data-folded-waiting]")).toBeVisible();
    await expect(folds.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    await expect(
      log.getByRole("button", { name: "Allow once" }).filter({ visible: true }),
    ).toHaveCount(0);

    // Nothing was answered for the person.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);

    // Left and opened again with nothing new, and a few seconds later: no second answer.
    const messages = await log.locator("[data-status-message]").count();
    await overviewNav(page).click();
    await expect(popup).toBeHidden();
    await supervisorNav(page).click();
    await expect(popup).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(log.locator("[data-status-message]")).toHaveCount(messages);
    // Asking what is going on answers again, at once.
    const composer = replyOf(popup);
    await composer.fill("What's going on?");
    await composer.press("Enter");
    await expect(log.locator("[data-status-message]")).toHaveCount(messages + 1, {
      timeout: 20_000,
    });
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("while open, a batch of changes makes one answer, and answering from a card works", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    await page.waitForTimeout(3000);
    const before = await log.locator("[data-status-message]").count();
    // Two chats ask, one right after the other, while the popup is open: one answer for both.
    await daemon.send(cleanup.notes, "Please approve the push");
    await daemon.control.requestAgent(
      { kind: "interrupt", sessionId: cleanup.ui, turnId: daemon.agent(cleanup.ui)?.turnId ?? "" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).not.toBe("working");
    await daemon.send(cleanup.ui, "Please approve the lint");
    await expect.poll(() => daemon.agent(cleanup.notes)?.pending.length).toBe(1);
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(1);
    await expect(log.locator("[data-status-message]")).toHaveCount(before + 1, {
      timeout: 20_000,
    });
    const answer = log.locator("[data-status-message]").last();
    await expect(answer.locator(`[data-chat-card="${cleanup.notes}"]`)).toBeVisible();
    await expect(answer.locator(`[data-chat-card="${cleanup.ui}"]`)).toBeVisible();
    // Nothing more while nothing changes: no timer.
    await page.waitForTimeout(4000);
    await expect(log.locator("[data-status-message]")).toHaveCount(before + 1);

    // Answering from a card: its "Allow once" answers that request alone.
    const lint = answer.locator(`[data-chat-card="${cleanup.ui}"]`);
    await lint.getByRole("button", { name: /HUD polish/ }).click();
    await lint.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(0);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("the pick shows in the Needs you dialog, from a List row or a Board card", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.tests, "Please approve the test command");
    await expect.poll(() => daemon.agent(cleanup.tests)?.status).toBe("needs_input");
    await page.addInitScript(() => localStorage.setItem("concors.supervisor-open", "closed"));
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = page
      .locator("[data-overview-list]")
      .getByRole("region", { name: "Needs you" });
    const row = needsYou.locator("[data-overview-needs-row]").filter({
      has: page.getByRole("button", { name: "Review Game QA" }),
    });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await row.getByRole("button", { name: "Review Game QA" }).click({ position: { x: 8, y: 6 } });
    await expect(dialog.locator("[data-supervisor-pick]")).toHaveText("My pick: allow", {
      timeout: 20_000,
    });
    // The dialog says the pick in words; its buttons stay as they always are there, "Decline" then
    // "Allow once", the primary one.
    await expect(
      dialog.getByRole("button", { name: "Allow once", exact: true }),
    ).not.toHaveAttribute("data-picked");
    await expect(dialog.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-variant",
      "default",
    );
    // Every answer in one outline style, with nothing picked: where "My pick" is not said.
    const uniform = async (where: Locator) => {
      for (const name of ["Allow once", "Decline"]) {
        const answer = where.getByRole("button", { name, exact: true });
        await expect(answer).toHaveAttribute("data-variant", "outline");
        await expect(answer).not.toHaveAttribute("data-picked");
      }
    };
    // On the row itself, the answers are alike.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await uniform(row);
    // The Board's card is alike too; it opens the dialog, which says the pick.
    await page
      .getByRole("tablist", { name: "Overview view" })
      .getByRole("tab", { name: "Board" })
      .click();
    const column = page.locator('[data-board-column="Needs you"]');
    const card = column.locator("[data-overview-needs-row]").filter({ hasText: "Game QA" });
    await uniform(card);
    await card.getByRole("button", { name: "Review Game QA" }).click({ position: { x: 8, y: 6 } });
    await expect(dialog.locator("[data-supervisor-pick]")).toHaveText("My pick: allow");
    // Nothing answered it.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test('"Allow the 2 safe requests", sent unchanged, answers only the safe approvals the answer listed, then says what is left', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    await daemon.send(cleanup.notes, "Please approve the push");
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    await expect(answerAbout(page, log, cleanup.notes)).toBeVisible({ timeout: 20_000 });
    // HUD polish asks too, after the first answer: while the popup is open, one more answer
    // lists it, and the suggestion counts both safe requests.
    await daemon.control.requestAgent(
      { kind: "interrupt", sessionId: cleanup.ui, turnId: daemon.agent(cleanup.ui)?.turnId ?? "" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).not.toBe("working");
    await daemon.send(cleanup.ui, "Please approve the lint");
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(1);
    await expect(answerAbout(page, log, cleanup.ui)).toBeVisible({ timeout: 20_000 });
    await expectSuggestion(popup, "Allow the 2 safe requests");
    const reply = replyOf(popup);
    await reply.focus();
    await page.keyboard.press("Tab");
    await expect(reply).toHaveValue("Allow the 2 safe requests");
    await page.keyboard.press("Enter");
    // Sent as the person's words, and the two safe requests alone are allowed.
    await expect(
      log.locator("article").filter({ hasText: "Allow the 2 safe requests" }),
    ).not.toHaveCount(0);
    await expect.poll(() => daemon.agent(cleanup.tests)?.pending.length).toBe(0);
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(0);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);
    // One short Supervisor sentence, and a card for what still waits; no audit block.
    const result = log.locator("[data-supervisor-result]").last();
    await expect(result.locator("[data-answer-text]")).toHaveText(
      "Allowed 2. The push to main is still waiting for you.",
    );
    await expect(result.locator("[data-chat-card]")).toHaveCount(1);
    await expect(result.locator(`[data-chat-card="${cleanup.notes}"]`)).toBeVisible();
    await expect(log.locator("[data-left-for-you]")).toHaveCount(0);
  } finally {
    daemon.close();
    await cleanup();
  }
});

/** The fixture's chats, a push waiting on the person, and the popup's status message about it. */
async function withPush(page: Page) {
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  await daemon.send(cleanup.notes, "Please approve the push");
  await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");
  const popup = await openPopup(page);
  const log = popup.getByRole("log", { name: "Chat timeline" });
  const status = answerAbout(page, log, cleanup.notes);
  await expect(status).toBeVisible({ timeout: 20_000 });
  const composer = popup.getByRole("textbox", { name: /Message/ });
  return { cleanup, daemon, popup, log, status, composer };
}

test("the suggestion: Tab hint, typing replaces, Escape dismisses; edited text approves nothing; Decline… declines only its item", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { cleanup, daemon, popup, log, composer } = await withPush(page);
  try {
    // Safe requests first, in plain words, with the key that fills it in.
    await expectSuggestion(popup, "Allow the safe request");
    // Typing replaces it, and its hint goes; emptied, both come back.
    await composer.focus();
    await page.keyboard.type("x");
    await expect(composer).toHaveValue("x");
    await expect(hintOf(popup)).toHaveCount(0);
    await page.keyboard.press("Backspace");
    await expectSuggestion(popup, "Allow the safe request");
    // Tab fills it in, the caret at its end, and the hint goes.
    await page.keyboard.press("Tab");
    await expect(composer).toHaveValue("Allow the safe request");
    await expect(hintOf(popup)).toHaveCount(0);
    expect(await composer.evaluate((n: HTMLTextAreaElement) => n.selectionStart)).toBe(
      "Allow the safe request".length,
    );
    // Edited, it is only a message: nothing is approved.
    await page.keyboard.type(" later");
    const before = await log
      .locator("article")
      .filter({ hasText: "Allow the safe request later" })
      .count();
    await page.keyboard.press("Enter");
    await expect(
      log.locator("article").filter({ hasText: "Allow the safe request later" }),
    ).toHaveCount(before + 1, { timeout: 20_000 });
    await expect
      .poll(() => daemon.agent(cleanup.supervisor)?.status ?? "idle", { timeout: 20_000 })
      .not.toBe("working");
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);
    // Escape dismisses it and the popup stays open.
    await expectSuggestion(popup, "Allow the safe request");
    await composer.focus();
    await page.keyboard.press("Escape");
    await expect(composer).not.toHaveAttribute("data-suggestion", /./);
    await expect(composer).toHaveAttribute("placeholder", "Message Supervisor");
    await expect(hintOf(popup)).toHaveCount(0);
    await expect(popup).toBeVisible();

    // With the safe request answered in its chat, the risky one it would decline, in plain words.
    const qa = daemon.agent(cleanup.tests)?.pending[0];
    await daemon.control.requestAgent(
      { kind: "respond", sessionId: cleanup.tests, pendingId: qa?.id ?? "", decision: "accept" },
      crypto.randomUUID(),
    );
    await expectSuggestion(popup, "Decline the push to main");
    await composer.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect.poll(() => daemon.agent(cleanup.notes)?.pending.length).toBe(0);
    await expect(
      log.locator("article").filter({ hasText: "Decline the push to main" }),
    ).not.toHaveCount(0);
    await expect(log.locator("[data-supervisor-result] [data-answer-text]").last()).toHaveText(
      "Declined the push to main.",
    );
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("with nothing to answer, the small model's next message: Tab fills it and Enter sends it; if the model fails, the box's own prompt", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    // Nothing waits: the fixture's approval is answered before the popup opens.
    await expect.poll(() => daemon.agent(cleanup.tests)?.pending.length).toBe(1);
    const qa = daemon.agent(cleanup.tests)?.pending[0];
    await daemon.control.requestAgent(
      { kind: "respond", sessionId: cleanup.tests, pendingId: qa?.id ?? "", decision: "accept" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.tests)?.pending.length).toBe(0);
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const composer = replyOf(popup);
    // Never "What's going on?" right after a summary.
    await expectSuggestion(popup, "Show what finished");
    await composer.focus();
    await page.keyboard.press("Tab");
    await expect(composer).toHaveValue("Show what finished");
    const sent = log.locator("article").filter({ hasText: "Show what finished" });
    const before = await sent.count();
    await page.keyboard.press("Enter");
    await expect(sent).toHaveCount(before + 1, { timeout: 20_000 });
    await expect(composer).toHaveValue("");
    // The model step fails for the person's latest message: the box's own prompt, no hint.
    await expect
      .poll(() => daemon.agent(cleanup.supervisor)?.status ?? "idle", { timeout: 20_000 })
      .not.toBe("working");
    await composer.fill("SUGGEST-FAIL please");
    await composer.press("Enter");
    await expect(composer).toHaveValue("");
    await expect
      .poll(() => daemon.agent(cleanup.supervisor)?.status ?? "idle", { timeout: 20_000 })
      .not.toBe("working");
    await expect(composer).toHaveAttribute("placeholder", "Message Supervisor", {
      timeout: 20_000,
    });
    await expect(composer).not.toHaveAttribute("data-suggestion", /./);
    await expect(hintOf(popup)).toHaveCount(0);
  } finally {
    daemon.close();
    await cleanup();
  }
});

/** Stops the Supervisor's turn if it is still running. */
async function popupStop(page: Page) {
  const stop = page
    .locator("[data-supervisor-main]")
    .getByRole("button", { name: "Interrupt agent", exact: true });
  if ((await stop.count()) && (await stop.isEnabled())) await stop.click().catch(() => undefined);
  await expect(stop)
    .toHaveCount(0, { timeout: 15_000 })
    .catch(() => undefined);
}

test("while the Supervisor works, one button where send sits: stop with an empty box, send once it has text, never both", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces(url);
  try {
    const popup = await openPopup(page);
    const reply = replyOf(popup);
    const stop = popup.getByRole("button", { name: "Interrupt agent", exact: true });
    const send = popup.getByRole("button", { name: /^(Send|Steer|Queue) message$/ });
    // Idle: send alone.
    await expect(send).toHaveCount(1);
    await expect(stop).toHaveCount(0);
    // The test provider keeps a turn that says "hold" running.
    await reply.fill("hold on");
    await reply.press("Enter");
    // Working with an empty box: stop alone, the same size and in the same place as send, and the
    // box asks plainly, as it does when idle.
    await expect(stop).toBeEnabled({ timeout: 15_000 });
    await expect(send).toHaveCount(0);
    await expect(reply).toHaveAttribute("placeholder", "Message Supervisor");
    const place = await stop.boundingBox();
    // With text: send alone, which steers the running turn.
    await reply.fill("also check the notes");
    await expect(send).toHaveCount(1);
    await expect(stop).toHaveCount(0);
    expect(await send.boundingBox()).toEqual(place);
    await expect(send).toHaveAccessibleName("Steer message");
    // Emptied again: stop is back.
    await reply.fill("");
    await expect(stop).toHaveCount(1);
    await expect(send).toHaveCount(0);
    await stop.click();
    await expect(send).toHaveCount(1, { timeout: 15_000 });
    await expect(stop).toHaveCount(0);
  } finally {
    // Never leave the Supervisor working for the next spec.
    await popupStop(page);
    await cleanup();
  }
});

test("only the newest answer keeps its chat cards: an older one keeps its words, its open card closes", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const first = answerAbout(page, log, cleanup.tests);
    await expect(first).toBeVisible({ timeout: 20_000 });
    const firstId = await first.evaluate((el) =>
      el.closest("[data-message-id]")?.getAttribute("data-message-id"),
    );
    const older = log.locator(`[data-message-id="${firstId}"]`);
    const words = await older.locator("[data-answer-text]").textContent();
    // An open card on it.
    const qa = older.locator(`[data-chat-card="${cleanup.tests}"]`);
    await qa.getByRole("button", { name: /Game QA/ }).click();
    await expect(qa).toHaveAttribute("data-chat-card-open", "true");
    // Something changes: a newer answer.
    await daemon.send(cleanup.notes, "Please approve the push");
    await expect(answerAbout(page, log, cleanup.notes)).toBeVisible({ timeout: 20_000 });
    const newest = log.locator("[data-status-message]").last();
    await expect(newest.locator("[data-chat-card]").first()).toBeVisible();
    // The older answer keeps its words and drops its cards, the open one with them.
    await expect(older.locator("[data-answer-text]")).toHaveText(words ?? "");
    await expect(older.locator("[data-chat-card]")).toHaveCount(0);
    // Every card in the conversation is the newest answer's.
    expect(await log.locator("[data-chat-card]").count()).toBe(
      await newest.locator("[data-chat-card]").count(),
    );
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("cards with the same chat name say which workspace each is in, after the name and muted", async ({
  page,
}) => {
  test.setTimeout(150_000);
  // Two chats named "Release editor", one in each workspace.
  const cleanup = await seedSupervisorWorkspaces(url, { renamed: { ui: "Release editor" } });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.notes, "Please approve the push");
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const answer = answerAbout(page, log, cleanup.notes);
    await expect(answer).toBeVisible({ timeout: 20_000 });
    const workspaceOf = async (sessionId: string) => {
      const project = daemon.agent(sessionId)?.projectId;
      return daemon.control.workspace?.projects.find((p) => p.id === project)?.name ?? "";
    };
    for (const sessionId of [cleanup.notes, cleanup.ui]) {
      const card = answer.locator(`[data-chat-card="${sessionId}"]`);
      const workspace = await workspaceOf(sessionId);
      expect(workspace).not.toBe("");
      await expect(card.locator("[data-chat-card-name]")).toHaveText(`Release editor${workspace}`);
      const muted = card.locator("[data-chat-card-workspace]");
      await expect(muted).toHaveText(workspace);
      await expect(muted).toHaveClass(/text-muted-foreground/);
      await expect(card).not.toContainText(" / ");
      await expect(card).toHaveAttribute("aria-label", `Release editor, ${workspace}`);
    }
    // A name no other card has stays alone.
    await expect(
      answer.locator(`[data-chat-card="${cleanup.tests}"] [data-chat-card-name]`),
    ).toHaveText("Game QA");
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("an empty Supervisor's welcome sits in the middle above its composer, which stays at the foot", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const popup = await openPopup(page);
  const welcome = popup.locator("[data-bot-welcome]");
  const composer = popup.getByRole("textbox", { name: /Message/ });
  await composer.waitFor();
  // A fresh conversation, as /clear leaves it, when an earlier spec left messages.
  if (!(await welcome.isVisible())) {
    await composer.fill("/clear");
    await composer.press("Enter");
  }
  await expect(welcome).toBeVisible({ timeout: 20_000 });
  // Measured in its column, which holds its chat and composer.
  const at = await popup.locator(":scope > div.mx-auto").evaluate((root) => {
    const box = (el: Element | null | undefined) => el?.getBoundingClientRect() ?? new DOMRect();
    const heading = root.querySelector(".start-heading");
    const block = heading?.firstElementChild;
    const form =
      root.querySelector("[data-chat-footer] form, [data-chat-footer] [data-new-chat-starting]") ??
      root.querySelector("[data-chat-footer]");
    return {
      popup: box(root),
      heading: box(heading),
      block: box(block),
      composer: box(form),
      dock: box(root.querySelector("[data-chat-footer]")),
      // What comes next under it: a notice above the composer, or the composer itself.
      next: box(heading?.nextElementSibling),
    };
  });
  // The composer at the popup's foot, as far from it as from its sides: no band under it.
  expect(
    Math.abs(at.popup.bottom - at.composer.bottom - (at.composer.left - at.popup.left)),
  ).toBeLessThanOrEqual(1);
  // The welcome and its starts fill the room above the composer (and any notice over it), in its
  // middle.
  expect(Math.abs(at.heading.bottom - at.next.top)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(at.block.top - at.heading.top - (at.heading.bottom - at.block.bottom)),
  ).toBeLessThanOrEqual(1);
});

test("a 90-character chat name: its mention chip stays inside, two mentions share a line, the List row keeps its sentence, cards stay inside", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const long =
    "Run the whole end to end suite on staging and tell me which checkout tests went red today.";
  expect(long).toHaveLength(90);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false, names: { tests: long } });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.tests, "Please approve the test command");
    await daemon.send(cleanup.ui, "I have a question");
    await expect.poll(() => daemon.agent(cleanup.tests)?.status).toBe("needs_input");
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).toBe("needs_input");
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "closed"));
    await page.reload();
    const needsYou = page
      .locator("[data-overview-list]")
      .getByRole("region", { name: "Needs you" });
    const row = (name: string) =>
      needsYou
        .locator("[data-overview-needs-row]")
        .filter({ has: page.getByRole("button", { name: `Review ${name}`, exact: true }) });
    // The List row: the name capped, its full words in its tooltip, the sentence keeping at least
    // about twelve characters.
    const longRow = row(long);
    await expect(longRow).toBeVisible({ timeout: 20_000 });
    const line = await longRow.evaluate((li) => {
      const sentence = li.querySelector("[data-overview-sentence]");
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;visibility:hidden;width:12ch";
      sentence?.append(probe);
      const twelve = probe.getBoundingClientRect().width;
      probe.remove();
      const h3 = li.querySelector("h3");
      return {
        twelve,
        sentence: sentence?.getBoundingClientRect().width ?? 0,
        name: h3?.getBoundingClientRect().width ?? 0,
        title: h3?.getAttribute("title") ?? "",
        group: h3?.parentElement?.getBoundingClientRect().width ?? 0,
      };
    });
    expect(line.sentence).toBeGreaterThanOrEqual(line.twelve - 1);
    expect(line.name).toBeLessThanOrEqual(Math.max(line.twelve, line.group * 0.4) + 1);
    expect(line.title).toContain(long);
    // Two mentions from two rows: on one line, as text, with the draft between asks.
    const popup = page.locator("[data-supervisor-main]");
    const reply = replyOf(popup);
    await longRow.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(reply).toHaveValue(`@${long} `);
    await overviewNav(page).click();
    await row("HUD polish").getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(reply).toHaveValue(`@${long} @HUD polish `);
    // In the reply box the mentions wrap as its words do: nothing wider than the box.
    expect(await reply.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await reply.press("Enter");
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const bubble = log
      .locator("article")
      .filter({ has: page.locator(`[data-mention="${long}"]`) })
      .last();
    await expect(bubble).toBeVisible({ timeout: 20_000 });
    const chips = await bubble.evaluate((article) => {
      const box = article.getBoundingClientRect();
      return [...article.querySelectorAll<HTMLElement>("[data-mention]")].map((chip) => {
        const r = chip.getBoundingClientRect();
        const name = chip.lastElementChild as HTMLElement | null;
        return {
          label: chip.dataset.mention,
          title: chip.title,
          top: Math.round(r.top),
          inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5,
          cut: !!name && name.scrollWidth > name.clientWidth,
          left: r.left,
          right: r.right,
          width: r.width,
          // The room left on the first chip's line, for the second.
          room: (chip.parentElement?.getBoundingClientRect().right ?? 0) - r.right,
        };
      });
    });
    expect(chips.map((chip) => chip.label)).toEqual([long, "HUD polish"]);
    // The long one ends in an ellipsis, its whole name in its tooltip; both on one line, inside.
    expect(chips[0]).toMatchObject({ title: long, cut: true, inside: true });
    expect(chips[1]).toMatchObject({ cut: false, inside: true });
    // As text: one space between them, no line break; the second goes under the first only when
    // there is no room for it after it, as a word would.
    await expect(bubble.locator("p")).toHaveText(`@${long} @HUD polish`);
    if (chips[0]?.top !== chips[1]?.top)
      expect((chips[0]?.room ?? 0) < (chips[1]?.width ?? 0)).toBe(true);
    // The Supervisor's cards: the long name on one line, never wider than its card.
    await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "open"));
    await page.reload();
    const card = log.locator(`[data-chat-card="${cleanup.tests}"]`).last();
    await expect(card).toBeVisible({ timeout: 20_000 });
    const fit = await card.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const name = el.querySelector<HTMLElement>("[data-chat-card-name]");
      const r = name?.getBoundingClientRect();
      return {
        inside: !!r && r.right <= box.right + 0.5,
        oneLine: !!name && !!r && r.height < parseFloat(getComputedStyle(name).lineHeight) * 1.5,
        cut: !!name && [...name.children].some((c) => c.scrollWidth > c.clientWidth),
        popup:
          (el.closest("[data-supervisor-main]")?.getBoundingClientRect().right ?? 0) >= box.right,
      };
    });
    // The page is wide enough that the name may fit whole.
    expect(fit).toMatchObject({ inside: true, oneLine: true, popup: true });
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("with no chats at all, Overview shows its four groups at 0, and the Supervisor suggests nothing", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const daemon = await connect();
  try {
    // Every spec closes its workspaces again, and Overview lists only open workspaces' chats; one
    // left open by a failed run leaves nothing to check.
    const open = new Set(daemon.control.workspace?.projects.map((project) => project.id));
    const chats = daemon.control.agents.filter(
      (agent) => !agent.supervisor && open.has(agent.projectId),
    );
    test.skip(chats.length > 0, "Chats from another spec are still on the shared daemon.");
    const popup = await openPopup(page);
    await overviewNav(page).click();
    // Every group keeps its header at 0 with no rows, as the Board keeps its columns, and says
    // it is empty.
    const list = page.locator("[data-overview-list]");
    for (const group of ["Needs you", "Working", "Ready for review", "Done"]) {
      const region = list.getByRole("region", { name: group });
      await expect(region).toBeVisible();
      await expect(region.locator("h2")).toContainText("0");
      // No rows: only the line saying the group is empty, the first saying there are no chats.
      await expect(region.getByRole("listitem")).toHaveCount(1);
      await expect(region.locator("[data-group-empty]")).toHaveText(
        group === "Needs you" ? "No chats yet" : /^No|^Nothing/,
      );
    }
    await expect(page.locator("[data-overview-list]")).not.toContainText(/sessions/i);
    await supervisorNav(page).click();
    const reply = replyOf(popup);
    await reply.waitFor();
    const welcome = popup.locator("[data-bot-welcome]");
    if (!(await welcome.isVisible())) {
      await reply.fill("/clear");
      await reply.press("Enter");
    }
    await expect(welcome).toBeVisible({ timeout: 20_000 });
    // Long enough for the small model's next message to have come and gone.
    await page.waitForTimeout(3000);
    await expect(reply).toHaveAttribute("placeholder", "Message Supervisor");
    await expect(reply).not.toHaveAttribute("data-suggestion");
    await expect(hintOf(popup)).toHaveCount(0);
  } finally {
    daemon.close();
  }
});
