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

/** The latest answer in the popup's conversation with a Needs you line for `sessionId`'s chat. */
const answerAbout = (page: Page, log: Locator, sessionId: string) =>
  log
    .locator("[data-status-message]")
    .filter({ has: page.locator(`[data-needs-you-line="${sessionId}"]`) })
    .last();

/** A Needs you message's line for a chat: the one button that opens the dialog on its item. */
const lineOf = (answer: Locator, sessionId: string) =>
  answer.locator(`[data-needs-you-line="${sessionId}"]`).getByRole("button");

/** An answer's prose, paragraph by paragraph. */
const paragraphsOf = (answer: Locator) => answer.locator("[data-answer-text] p").allTextContents();

test("opening the Supervisor answers with one Needs you message whose lines open the dialog, answers nothing, and keeps raw rows in the fold", async ({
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
    // One Needs you message: "Needs you" and its count, then a line per waiting item, its
    // provider's mark and a short sentence starting with its chat; two workspaces are listed, so
    // each line names its own first, muted. No pick, no judgement, never a command.
    const block = answer.locator("[data-needs-you-message]");
    await expect(block.locator("h3")).toHaveText("Needs you2");
    await expect(block.locator("h3 [data-needs-you-count]")).toHaveText("2");
    const lines = block.locator("[data-needs-you-line]");
    await expect(lines).toHaveText([
      /^Star Catcher.*\/Game QA wants to run its tests$/,
      /^Release Notes.*\/Release editor wants to push to main$/,
    ]);
    for (const muted of await block.locator("[data-needs-you-workspace]").all())
      await expect(muted).toHaveClass(/text-muted-foreground/);
    await expect(lines.locator("svg").first()).toBeVisible();
    await expect(block).not.toContainText(/My pick|safe|your call|pnpm|git push/i);
    await expect(answer.locator("[data-supervisor-pick]")).toHaveCount(0);
    // No cards and no words besides: what finished and what runs are said elsewhere.
    await expect(answer.locator("[data-chat-card]")).toHaveCount(0);
    expect(await paragraphsOf(answer)).toEqual([]);
    // Only the body size on the lines.
    const sizes = await lines.first().evaluate((root) => {
      const found = new Set<string>();
      for (const node of [root, ...root.querySelectorAll("*")])
        if ([...node.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim()))
          found.add(getComputedStyle(node).fontSize);
      return [...found];
    });
    expect(sizes).toEqual(["14px"]);
    // No answers of its own: one suggestion in the reply box, in plain words.
    await expect(answer.getByRole("button", { name: /^Allow/ })).toHaveCount(0);
    await expectSuggestion(popup, "Allow the safe request");

    // A line is one button: hovered, the List row's tint; pressed, the Needs you dialog on its
    // item, which gives focus back to it as it closes.
    const qa = lineOf(answer, cleanup.tests);
    const ground = await qa.evaluate((el) => getComputedStyle(el).backgroundColor);
    await qa.hover();
    await expect
      .poll(() => qa.evaluate((el) => getComputedStyle(el).backgroundColor))
      .not.toBe(ground);
    await expect(qa.locator("a")).toHaveCount(0);
    await qa.click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Game QA");
    await expect(dialog.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(qa).toBeFocused();

    // No raw rows in the flow: the per-chat updates sit in an "earlier results" fold, or, one
    // alone, as a line drawn as in a fold; a waiting row has no answers of its own either way.
    const folds = log.getByRole("article", { name: "Earlier results" });
    await expect(folds.locator("[data-folded-waiting]").filter({ visible: true })).toHaveCount(0);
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
    // Asking what needs them while the round is open: still the one message, and the Supervisor
    // lists nothing again: one short sentence with the count, pointing to the message above.
    const composer = replyOf(popup);
    await composer.fill("What needs me?");
    await composer.press("Enter");
    const said = log.getByText("2 things need you, listed in the Needs you message above.", {
      exact: true,
    });
    await expect(said).toBeVisible({ timeout: 20_000 });
    await expect(said.locator("xpath=ancestor::article[1]")).not.toContainText(/Game QA|\n- /);
    await expect(
      log.locator("li", { hasText: "wants to run its tests. Safe to allow." }),
    ).toHaveCount(0);
    await page.waitForTimeout(1000);
    await expect(log.locator("[data-status-message]")).toHaveCount(messages);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("while open, new items join the open Needs you message, and answering from its line crosses it out", async ({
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
    // Game QA's round is open. Two chats ask, one right after the other: both join its message.
    await daemon.send(cleanup.notes, "Please approve the push");
    await daemon.control.requestAgent(
      { kind: "interrupt", sessionId: cleanup.ui, turnId: daemon.agent(cleanup.ui)?.turnId ?? "" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).not.toBe("working");
    await daemon.send(cleanup.ui, "Please approve the lint");
    await expect.poll(() => daemon.agent(cleanup.notes)?.pending.length).toBe(1);
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(1);
    const answer = log.locator("[data-status-message]").last();
    await expect(answer.locator(`[data-needs-you-line="${cleanup.notes}"]`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(answer.locator(`[data-needs-you-line="${cleanup.ui}"]`)).toBeVisible();
    await expect(answer.locator("[data-needs-you-line]")).toHaveCount(3);
    await expect(answer.locator("h3")).toHaveText("Needs you3");
    // No second message, now or while nothing changes: no timer.
    await page.waitForTimeout(4000);
    await expect(log.locator("[data-status-message]")).toHaveCount(before);

    // Answering from its line: the dialog on that item, whose "Allow once" answers it alone.
    await lineOf(answer, cleanup.ui).click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog).toContainText("HUD polish");
    await dialog.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(0);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
    // Its line is muted with only the request crossed out, not its chat's name; the count one
    // less; it now opens its chat.
    const lint = answer.locator(`[data-needs-you-line="${cleanup.ui}"]`).first();
    await expect(lint).toHaveAttribute("data-needs-you-outcome", "allowed", { timeout: 1000 });
    await expect(lint.locator(".line-through")).toHaveCount(1);
    await expect(lint.locator("[data-needs-you-request]")).toHaveCSS(
      "text-decoration-line",
      "line-through",
    );
    await expect(lint.getByText("HUD polish", { exact: true })).not.toHaveCSS(
      "text-decoration-line",
      "line-through",
    );
    await expect(
      lint.locator(".text-muted-foreground", { hasText: "HUD polish" }).first(),
    ).toBeVisible();
    const open = answer.locator("[data-needs-you-line]:not([data-needs-you-outcome])");
    await expect(answer.locator("h3")).toHaveText(`Needs you${await open.count()}`);
    await expect(lint.getByRole("button")).not.toHaveAttribute("aria-haspopup");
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
    // Its card says where the chat stands; the pick stays in the Needs you dialog.
    await expect(result.locator("[data-chat-card-state]")).toHaveText("Needs you");
    await expect(result.locator("[data-supervisor-pick]")).toHaveCount(0);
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

test("a Needs you message follows its round: answered lines cross out within a second, all answered reads Done, and only then a new message starts", async ({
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
    const message = answerAbout(page, log, cleanup.notes);
    await expect(message).toBeVisible({ timeout: 20_000 });
    const messages = await log.locator("[data-status-message]").count();
    const respond = async (sessionId: string, decision: "accept" | "decline") => {
      const pending = daemon.agent(sessionId)?.pending[0];
      await daemon.control.requestAgent(
        { kind: "respond", sessionId, pendingId: pending?.id ?? "", decision },
        crypto.randomUUID(),
      );
    };
    // One answered elsewhere: its line crosses out within a second, and still opens its chat.
    await respond(cleanup.tests, "accept");
    const qa = message.locator(`[data-needs-you-line="${cleanup.tests}"]`);
    await expect(qa).toHaveAttribute("data-needs-you-outcome", "allowed", { timeout: 1000 });
    await expect(qa.locator("[data-needs-you-request]")).toHaveClass(/line-through/);
    await expect(qa.locator(".line-through")).toHaveCount(1);
    await expect(qa.getByRole("button")).toHaveAccessibleName(/, allowed$/);
    await expect(message.locator("h3")).toHaveText("Needs you1");
    // The pill follows what is still open.
    await popup.locator("[data-needs-you-label]").click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog).toContainText("Release editor");
    await expect(dialog.getByRole("status")).toHaveText("Needs you 1 of 1");
    await page.keyboard.press("Escape");
    // All answered (the push dismissed): "Done" in the success colour, with no count.
    await respond(cleanup.notes, "decline");
    await expect(message.locator(`[data-needs-you-line="${cleanup.notes}"]`)).toHaveAttribute(
      "data-needs-you-outcome",
      "declined",
      { timeout: 1000 },
    );
    await expect(message.locator("h3")).toHaveText("Done");
    await expect(message.locator("h3 span")).toHaveClass(/text-success/);
    await expect(message.locator("[data-needs-you-count]")).toHaveCount(0);
    await expect(popup.locator("[data-needs-you-label]")).toHaveCount(0);
    await expect(log.locator("[data-status-message]")).toHaveCount(messages);
    // Something new waits: a new round, a new message; the done one stays as it is.
    await daemon.control.requestAgent(
      { kind: "interrupt", sessionId: cleanup.ui, turnId: daemon.agent(cleanup.ui)?.turnId ?? "" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).not.toBe("working");
    await daemon.send(cleanup.ui, "Please approve the lint");
    await expect(log.locator("[data-status-message]")).toHaveCount(messages + 1, {
      timeout: 20_000,
    });
    const next = log.locator("[data-status-message]").last();
    await expect(next.locator("[data-needs-you-line]")).toHaveCount(1);
    await expect(next.locator("h3")).toHaveText("Needs you1");
    await expect(message.locator("h3")).toHaveText("Done");
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("Needs you lines name the workspace before the chat, muted, when the items come from more than one", async ({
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
    for (const [sessionId, chat] of [
      [cleanup.notes, "Release editor"],
      [cleanup.tests, "Game QA"],
    ] as const) {
      const line = lineOf(answer, sessionId);
      const workspace = await workspaceOf(sessionId);
      expect(workspace).not.toBe("");
      await expect(line).toContainText(`${workspace}/${chat} `);
      const muted = line.locator("[data-needs-you-workspace]");
      await expect(muted).toHaveText(workspace);
      await expect(muted).toHaveClass(/text-muted-foreground/);
    }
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

test("a 90-character chat name: its mention chip stays inside, two mentions share a line, the List row keeps its sentence, its Needs you line stays inside", async ({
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
    // The Supervisor's Needs you line: the long name wraps as its words do, never wider than the
    // page; both items are in one workspace, so no line names it.
    await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "open"));
    await page.reload();
    const longLine = log.locator(`[data-needs-you-line="${cleanup.tests}"]`).last();
    await expect(longLine).toBeVisible({ timeout: 20_000 });
    await expect(longLine).toContainText(`${long} wants to run its tests`);
    const fit = await longLine.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return {
        overflow: el.scrollWidth > el.clientWidth + 0.5,
        page:
          (el.closest("[data-supervisor-main]")?.getBoundingClientRect().right ?? 0) >= box.right,
      };
    });
    expect(fit).toMatchObject({ overflow: false, page: true });
    await expect(log.locator("[data-needs-you-workspace]")).toHaveCount(0);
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
    // Nothing waits: no "Needs you" pill under the Supervisor.
    await expect(popup.locator("[data-needs-you-label]")).toHaveCount(0);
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

test("the Needs you dialog steps through items in the order of the list it was opened from", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    // A permission, a plan and a question wait, in two workspaces.
    for (const [sessionId, text] of [
      [cleanup.tests, "Please approve the test command"],
      [cleanup.notes, "primitive-plan"],
      [cleanup.ui, "I have a question"],
    ] as const) {
      await daemon.send(sessionId, text);
      await expect.poll(() => daemon.agent(sessionId)?.status).toBe("needs_input");
    }
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const position = dialog.getByRole("status");
    // The Supervisor's Needs you message: line N of 3 opens "N of 3", on that line's chat.
    const message = log.locator("[data-needs-you-message]").last();
    const lines = message.locator("[data-needs-you-line]");
    await expect(lines).toHaveCount(3, { timeout: 20_000 });
    for (let index = 0; index < 3; index += 1) {
      const line = lines.nth(index);
      const chat = (await line.locator(".font-medium").textContent()) ?? "";
      await line.getByRole("button").click();
      await expect(position).toHaveText(`Needs you ${index + 1} of 3`);
      await expect(dialog).toContainText(chat);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    // Next from line 1 goes to line 2's chat.
    const second = (await lines.nth(1).locator(".font-medium").textContent()) ?? "";
    await lines.first().getByRole("button").click();
    await dialog.getByRole("button", { name: "Next item" }).click();
    await expect(position).toHaveText("Needs you 2 of 3");
    await expect(dialog).toContainText(second);
    await page.keyboard.press("Escape");
    // The pill under the avatar opens it on the message's first line.
    const first = (await lines.first().locator(".font-medium").textContent()) ?? "";
    await popup.locator("[data-needs-you-label]").click();
    await expect(position).toHaveText("Needs you 1 of 3");
    await expect(dialog).toContainText(first);
    await page.keyboard.press("Escape");
    // Overview's List: row N of its Needs you group opens "N of 3", on that row's chat.
    await overviewNav(page).click();
    const rows = page
      .locator("[data-overview-list]")
      .getByRole("region", { name: "Needs you" })
      .locator("[data-overview-needs-row]");
    await expect(rows).toHaveCount(3);
    for (let index = 0; index < 3; index += 1) {
      const review = rows.nth(index).locator("[data-overview-review]");
      const name = ((await review.getAttribute("aria-label")) ?? "").replace(/^Review /, "");
      await review.click({ position: { x: 8, y: 6 } });
      await expect(position).toHaveText(`Needs you ${index + 1} of 3`);
      await expect(dialog).toContainText(name);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("a watched chat that finishes needing nothing gets one plain sentence, in the flow", async ({
  page,
}) => {
  test.setTimeout(150_000);
  // Supervisor sends the fixture's chats their work, so it watches them.
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    await expect(answerAbout(page, log, cleanup.tests)).toBeVisible({ timeout: 20_000 });
    // Release editor's own work ends first, said on its own.
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("done");
    const sentence = log.locator("[data-supervisor-finished]");
    await expect(sentence).toHaveText(["Release editor finished with no changes."], {
      timeout: 20_000,
    });
    // Game QA's test run is allowed elsewhere; it finishes and needs nothing more.
    const pending = daemon.agent(cleanup.tests)?.pending[0];
    await daemon.control.requestAgent(
      {
        kind: "respond",
        sessionId: cleanup.tests,
        pendingId: pending?.id ?? "",
        decision: "accept",
      },
      crypto.randomUUID(),
    );
    // Its outcome, from its last message, in one sentence of the Supervisor's own: no card, no
    // list, no pick, and not folded.
    await expect(sentence).toHaveText(
      ["Release editor finished with no changes.", "Game QA finished: the tests pass."],
      {
        timeout: 20_000,
      },
    );
    await expect(sentence.locator("[data-chat-card], li, [data-supervisor-pick]")).toHaveCount(0);
    await expect(sentence.last().locator("p")).toHaveClass(/chat-markdown/);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("in the Needs you dialog, a question with no choices offers the Supervisor's suggestion to fill in with Tab, and Something else opens a box", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.notes, "primitive-open-question");
    await daemon.send(cleanup.ui, "I have a question");
    for (const id of [cleanup.notes, cleanup.ui])
      await expect.poll(() => daemon.agent(id)?.status).toBe("needs_input");
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const message = log.locator("[data-needs-you-message]").last();
    await expect(message.locator("[data-needs-you-line]")).toHaveCount(2, { timeout: 20_000 });
    // No choices: the answer box starts empty, the suggestion its placeholder with the Tab key
    // beside it, as the main composer offers its own; nothing to confirm until it has words.
    await lineOf(message, cleanup.notes).click();
    const box = dialog.getByRole("textbox", { name: "What should the release be called?" });
    const tab = dialog.locator("[data-suggestion-key]");
    const confirm = dialog.getByRole("button", { name: "Confirm" });
    await expect(box).toHaveAttribute("placeholder", "Winter update", { timeout: 20_000 });
    await expect(box).toHaveValue("");
    await expect(tab).toHaveText("Tab");
    await expect(box).toHaveAccessibleDescription("Tab");
    // Right after the suggestion's last word, on its line, a small gap between.
    const at = await tab.evaluate((key) => {
      const text = key.parentElement?.firstChild;
      if (!(text instanceof Text)) return null;
      const range = document.createRange();
      range.setStart(text, text.length - 1);
      range.setEnd(text, text.length);
      const word = range.getBoundingClientRect();
      const own = key.getBoundingClientRect();
      return {
        gap: own.left - word.right,
        middle: (own.top + own.bottom) / 2 - (word.top + word.bottom) / 2,
      };
    });
    expect(at?.gap).toBeGreaterThan(4);
    expect(at?.gap).toBeLessThan(12);
    expect(Math.abs(at?.middle ?? 99)).toBeLessThan(3);
    await expect(confirm).toBeDisabled();
    // Typing anything else replaces it; clearing the box brings it back.
    await box.fill("Spring");
    await expect(tab).toHaveCount(0);
    await expect(confirm).toBeEnabled();
    await box.fill("");
    await expect(tab).toBeVisible();
    await expect(confirm).toBeDisabled();
    // Shift+Tab moves focus away and fills nothing.
    await box.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(box).not.toBeFocused();
    await expect(box).toHaveValue("");
    // Tab in the empty box fills it in as text, the caret at its end.
    await box.focus();
    await page.keyboard.press("Tab");
    await expect(box).toHaveValue("Winter update");
    await expect(box).toBeFocused();
    expect(await box.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(
      "Winter update".length,
    );
    await expect(tab).toHaveCount(0);
    // With words in it, Tab moves focus as ever.
    await page.keyboard.type(", part two");
    await expect(box).toHaveValue("Winter update, part two");
    await page.keyboard.press("Tab");
    await expect(box).not.toBeFocused();
    await expect(box).toHaveValue("Winter update, part two");
    // The "Ask Supervisor about this" composer stays as it is.
    await expect(dialog.getByRole("textbox", { name: /^Ask .* about this$/ })).toBeVisible();
    // The primary button sends it as the answer.
    await confirm.click();
    await expect.poll(() => daemon.agent(cleanup.notes)?.pending.length).toBe(0);
    const answered = await daemon.control.requestAgent(
      { kind: "read", sessionId: cleanup.notes },
      crypto.randomUUID(),
    );
    expect(JSON.stringify(answered)).toContain("Winter update, part two");
    // With choices: the pick preselected; "Something else" opens the box under them.
    await expect(dialog).toContainText("Which color?");
    await expect(dialog.getByRole("radio", { name: /Blue/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await dialog.getByRole("radio", { name: "Something else" }).click();
    const other = dialog.getByRole("textbox", { name: "Other answer: Which color?" });
    await expect(other).toBeFocused();
    // No suggestion for it: a plain empty box, no Tab key.
    await expect(other).toHaveValue("");
    await expect(dialog.locator("[data-suggestion-key]")).toHaveCount(0);
    await other.fill("Green");
    await other.press("Enter");
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(0);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("the Needs you popup has no Dismiss or snooze: only the item's answers, at the right; an item leaves once answered", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.tests, "Please approve the test command");
    await daemon.send(cleanup.ui, "I have a question");
    for (const id of [cleanup.tests, cleanup.ui])
      await expect.poll(() => daemon.agent(id)?.status).toBe("needs_input");
    await page.addInitScript(() => localStorage.setItem("concors.supervisor-open", "closed"));
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = page
      .locator("[data-overview-list]")
      .getByRole("region", { name: "Needs you" });
    const rows = page.locator("[data-overview-list] [data-overview-needs-row]");
    const count = page.locator("[data-supervisor-nav] [data-needs-you-count]");
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const actions = dialog.locator("[data-overview-review-actions]");
    await expect(rows).toHaveCount(2, { timeout: 20_000 });
    // Its bottom row holds the item's answers alone, the last at the row's right padding.
    const atRight = () =>
      actions.evaluate((row) => {
        const last = [...row.querySelectorAll("button")].at(-1)?.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return (
          last &&
          // Never -0, which a scaled box can round to.
          (Math.round(box.right - parseFloat(getComputedStyle(row).paddingRight) - last.right) || 0)
        );
      });
    await needsYou
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    await expect(actions.getByRole("button")).toHaveText(["Decline", "Allow once"]);
    expect(await atRight()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await needsYou
      .getByRole("button", { name: "Review HUD polish" })
      .click({ position: { x: 8, y: 6 } });
    await expect(dialog).toContainText("Which color?");
    for (const name of ["Dismiss", "Snooze"])
      await expect(dialog.getByRole("button", { name, exact: true })).toHaveCount(0);
    await expect(actions.locator("[aria-haspopup]")).toHaveCount(0);
    expect(await atRight()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // Nothing puts an item away but its answer.
    await page.reload();
    await expect(rows).toHaveCount(2, { timeout: 20_000 });
    await needsYou
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    await actions.getByRole("button", { name: "Allow once" }).click();
    await expect(rows).toHaveCount(1);
    await expect(count).toHaveText("1");
    await expect.poll(() => daemon.agent(cleanup.tests)?.pending.length).toBe(0);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("while the Supervisor works, one plain line under its last message says what it is doing, then goes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  try {
    const popup = await openPopup(page);
    const composer = replyOf(popup);
    await composer.fill("primitive-supervisor-steps");
    await composer.press("Enter");
    const line = popup.locator("[data-live-line] [role=status]");
    // Step by step, in plain words: never a tool's or a model's name.
    const seen: string[] = [];
    await expect
      .poll(
        async () => {
          const text = (await line.textContent().catch(() => null))?.trim();
          if (text && seen.at(-1) !== text) seen.push(text);
          return seen.includes("Checking Game QA");
        },
        { timeout: 20_000, intervals: [100] },
      )
      .toBe(true);
    expect(seen).toContain("Reading the Overview");
    expect(seen.join(" ")).not.toMatch(/concors|control|codex|claude|mcp/i);
    // Its turn ends: the line goes.
    await expect(popup.getByText("Game QA is waiting on its tests.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(popup.locator("[data-live-line]")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("the Needs you popup grows out of the pill under the avatar on the Supervisor's page, opens centred in the main area elsewhere, and keeps its place", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.tests, "Please approve the test command");
    await daemon.send(cleanup.notes, "primitive-open-question");
    for (const id of [cleanup.tests, cleanup.notes])
      await expect.poll(() => daemon.agent(id)?.status).toBe("needs_input");
    const popup = await openPopup(page);
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const shell = page.locator("[data-needs-you-dialog]");
    const pill = popup.locator("[data-needs-you-label]");
    const row = popup.locator("[data-supervisor-header] [data-toast-clear]");
    const area = page.locator(".workspace-surface");
    const middle = (box: { x: number; width: number } | null) => (box ? box.x + box.width / 2 : 0);
    // Opened from the pill: just under the avatar, name and pill, on their centre line, grown out
    // of the pill (the motion's origin on the pill's middle).
    await expect(pill).toBeVisible({ timeout: 20_000 });
    await pill.click();
    await expect(dialog).toBeVisible();
    await expect(shell).toHaveAttribute("data-needs-you-dialog", "pill");
    expect(await shell.evaluate((el) => getComputedStyle(el).animationName)).toBe("needs-you-grow");
    await expect(shell).toHaveCSS("opacity", "1");
    const [box, under] = [await shell.boundingBox(), await row.boundingBox()];
    if (!box || !under) throw new Error("Missing the popup or the Supervisor's row");
    expect(box.y - (under.y + under.height)).toBeGreaterThan(0);
    expect(box.y - (under.y + under.height)).toBeLessThan(16);
    expect(Math.abs(middle(box) - middle(under))).toBeLessThan(1);
    const [pillBox, origin] = [
      await pill.boundingBox(),
      await shell.evaluate((el) => getComputedStyle(el).transformOrigin),
    ];
    const [ox, oy] = origin.split(" ").map(parseFloat);
    expect(Math.abs(box.x + (ox ?? 0) - middle(pillBox))).toBeLessThan(2);
    expect(
      Math.abs(box.y + (oy ?? 0) - ((pillBox?.y ?? 0) + (pillBox?.height ?? 0) / 2)),
    ).toBeLessThan(2);
    // Stepping to the next item keeps it in place; only its content changes.
    await dialog.getByRole("button", { name: "Next item" }).click();
    await expect(dialog.getByRole("status")).toHaveText(/^Needs you 2 of/);
    expect((await shell.boundingBox())?.y).toBe(box.y);
    expect(middle(await shell.boundingBox())).toBe(middle(box));
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // From Overview's List and Board: centred in the main area, across and down (not the window,
    // so the sidebar does not move it), fading and zooming a little in as a dialog does; stepping
    // keeps its top edge where it opened.
    const level = (box: { y: number; height: number } | null) => (box ? box.y + box.height / 2 : 0);
    await overviewNav(page).click();
    const review = page
      .locator("[data-overview-needs-row]")
      .first()
      .getByRole("button", { name: /^Review / });
    for (const view of ["List", "Board"] as const) {
      await page.getByRole("tab", { name: view, exact: true }).click();
      await page
        .locator(view === "List" ? "[data-overview-needs-row]" : "[data-board-card]")
        .first()
        .getByRole("button", { name: /^Review / })
        .click({ position: { x: 8, y: 6 } });
      await expect(dialog).toBeVisible();
      await expect(shell).toHaveAttribute("data-needs-you-dialog", "centre");
      expect(await shell.evaluate((el) => getComputedStyle(el).animationName)).toBe(
        "needs-you-zoom-in",
      );
      await expect(shell).toHaveCSS("opacity", "1");
      await shell.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const [opened, frame] = [await shell.boundingBox(), await area.boundingBox()];
      expect(Math.abs(middle(opened) - middle(frame))).toBeLessThan(1);
      expect(Math.abs(level(opened) - level(frame))).toBeLessThan(2);
      await dialog.getByRole("button", { name: "Next item" }).click();
      await expect(dialog.getByRole("status")).toHaveText(/^Needs you 2 of/);
      expect((await shell.boundingBox())?.y).toBe(opened?.y);
      expect(middle(await shell.boundingBox())).toBe(middle(opened));
      await page.keyboard.press("Escape");
      await expect(shell).toHaveCount(0);
    }
    await page.getByRole("tab", { name: "List", exact: true }).click();
    // In a short window it stays inside the main area, its body scrolling, its answers and the
    // Ask composer in view.
    const size = page.viewportSize();
    await page.setViewportSize({ width: size?.width ?? 1280, height: 360 });
    await review.click({ position: { x: 8, y: 6 } });
    await expect(shell).toHaveAttribute("data-needs-you-dialog", "centre");
    await shell.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const [short, frame] = [await shell.boundingBox(), await area.boundingBox()];
    expect(short?.y ?? 0).toBeGreaterThanOrEqual(frame?.y ?? 0);
    expect((short?.y ?? 0) + (short?.height ?? 0)).toBeLessThanOrEqual(
      (frame?.y ?? 0) + (frame?.height ?? 0),
    );
    await expect(dialog.locator("[data-overview-review-actions] button").first()).toBeInViewport({
      ratio: 1,
    });
    await expect(dialog.getByRole("textbox", { name: /^Ask / })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(shell).toHaveCount(0);
    if (size) await page.setViewportSize(size);
    // Reduced motion: a fade only.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await review.click({ position: { x: 8, y: 6 } });
    await expect(dialog).toBeVisible();
    expect(await shell.evaluate((el) => getComputedStyle(el).animationName)).toBe(
      "needs-you-fade-in",
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("the Supervisor's text boxes keep their look when clicked or typed in, and show a 1px edge only when Tab reaches them", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.notes, "primitive-open-question");
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");
    const popup = await openPopup(page);
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    // The keyboard-focus colour, as the page computes it.
    const ring = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.borderColor = "var(--ring)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).borderColor;
      probe.remove();
      return colour;
    });
    const look = (box: Locator) =>
      box.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          border: style.borderTopColor,
          width: style.borderTopWidth,
          shadow: style.boxShadow,
          outline: style.outlineStyle,
        };
      });
    // The popup's answer box: clicked, then typed in, it looks as it did; Tab gives it a 1px edge
    // in the keyboard-focus colour and nothing thicker.
    await lineOf(popup.locator("[data-needs-you-message]").last(), cleanup.notes).click();
    const box = dialog.getByRole("textbox", { name: "What should the release be called?" });
    await expect(box).toBeVisible({ timeout: 20_000 });
    const rest = await look(box);
    await box.click();
    await expect(box).toBeFocused();
    expect(await look(box)).toEqual(rest);
    await page.keyboard.type("Spring");
    expect(await look(box)).toEqual(rest);
    await box.fill("");
    // Away with Shift+Tab, then back with Tab (its "Confirm" waits for words, so it takes no focus).
    await page.keyboard.press("Shift+Tab");
    await expect(box).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute("data-tab-focus", "");
    expect(await look(box)).toEqual({ ...rest, border: ring });
    expect(rest.width).toBe("1px");
    // The "Ask Supervisor about this" composer: a click changes nothing.
    const ask = dialog.getByRole("textbox", { name: /^Ask .* about this$/ });
    const surface = dialog.locator("[data-needs-you-reply] > div");
    const quiet = await look(surface);
    await ask.click();
    await expect(ask).toBeFocused();
    expect(await look(surface)).toEqual(quiet);
    // Reached with Tab (as marked then), its ring takes the keyboard-focus colour, still 1px.
    await ask.evaluate((el) => el.setAttribute("data-tab-focus", ""));
    expect(await surface.evaluate((el) => getComputedStyle(el).boxShadow)).toContain(ring);
    await ask.evaluate((el) => el.removeAttribute("data-tab-focus"));
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // The Supervisor page's composer: a click and typing change nothing.
    const composer = popup.getByRole("textbox", { name: /Message/ });
    const form = popup.locator(".agent-composer-form");
    const before = await look(form);
    await composer.click();
    await page.keyboard.type("Hello");
    expect(await look(form)).toEqual(before);
    // Reached with Tab (as marked then), its 1px border takes the keyboard-focus colour.
    await composer.evaluate((el) => el.setAttribute("data-tab-focus", ""));
    expect(await look(form)).toEqual({ ...before, border: ring });
  } finally {
    daemon.close();
    await cleanup();
  }
});
