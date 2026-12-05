import type { Locator, Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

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

/** Drawn as Overview's List group headers: medium, in the foreground colour, 13px. */
async function expectHeaderStyle(heading: Locator) {
  await expect(heading).toHaveCSS("font-size", "13px");
  await expect(heading).toHaveCSS("font-weight", "500");
  const [color, foreground] = await heading.evaluate((node) => {
    const probe = document.createElement("span");
    probe.className = "text-foreground";
    node.append(probe);
    const colors = [getComputedStyle(node).color, getComputedStyle(probe).color];
    probe.remove();
    return colors;
  });
  expect(color).toBe(foreground);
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

/** Overview with the Supervisor's popup open over it. */
async function openPopup(page: Page) {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "open"));
  await page.reload();
  const popup = page.locator("[data-supervisor-popup]");
  await expect(popup).toBeVisible();
  return popup;
}

test("opening the Supervisor posts one status message with its picks, and answers nothing", async ({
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
    // The message this open posted: the one that lists this spec's push.
    const status = log
      .locator("[data-status-message]")
      .filter({
        has: page.locator(
          `[data-status-group="your-call"] [data-status-session="${cleanup.notes}"]`,
        ),
      })
      .last();
    await expect(status).toBeVisible({ timeout: 20_000 });
    // Headings with their counts, as Overview's List group headers, then numbered one-sentence
    // items.
    const needYou = status.locator('[data-status-group="need-you"]');
    const yourCall = status.locator('[data-status-group="your-call"]');
    await expect(needYou.getByRole("heading")).toHaveText(/^\d+ needs? you$/);
    await expect(yourCall.getByRole("heading")).toHaveText(/^\d+ needs? your call$/);
    await expectHeaderStyle(needYou.getByRole("heading"));
    await expectHeaderStyle(yourCall.getByRole("heading"));
    // "need you"'s count is the yellow pill the List gives Needs you.
    await expect(needYou.getByRole("heading").locator("[data-needs-you-count]")).toBeVisible();
    await expect(yourCall.getByRole("heading").locator("[data-needs-you-count]")).toHaveCount(0);
    const qa = needYou.getByRole("article", { name: "Game QA wants to run pnpm test." });
    await expect(qa.locator("[data-status-number]")).toHaveText(/^\d+\.$/);
    await expect(qa.locator("[data-status-text]")).toHaveText("Wants to run pnpm test.");
    // The pick and its reason are one muted line.
    await expect(qa.locator("[data-supervisor-pick]")).toHaveText(
      "My pick: allow. It only runs a check in its workspace.",
    );
    await expect(qa.locator("[data-status-why]")).toHaveCount(0);
    // The risky one says why and what to do, and is never picked to allow.
    const push = yourCall.getByRole("article", {
      name: "Release editor wants to run git push origin main.",
    });
    await expect(push.locator("[data-supervisor-pick]")).toHaveText(
      "My pick: decline. It changes git history or the remote, so check the branch before you answer.",
    );
    await expect(push.locator("[data-status-why]")).toHaveCount(0);
    // No button of its own and no pills: one suggestion in the reply box, in plain words.
    await expect(status.getByRole("button", { name: /^Allow/ })).toHaveCount(0);
    await expectSuggestion(popup, "Allow the safe request");
    // Only 12px and 13px type, as every Supervisor update (the List's yellow count pill aside).
    const sizes = await status.evaluate((root) => {
      const found = new Set<string>();
      for (const node of [root, ...root.querySelectorAll("*")])
        if (
          !node.closest("[data-needs-you-count]") &&
          [...node.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim())
        )
          found.add(getComputedStyle(node).fontSize);
      return [...found];
    });
    expect(sizes.every((size) => ["12px", "13px"].includes(size))).toBe(true);
    await page.screenshot({ path: test.info().outputPath("status-message.png") });

    // An item opens as an open Overview row: what it asks shown at once, its answers in outline
    // with the pick's subtle emphasis.
    await qa.locator("[data-status-text]").click();
    const body = qa.locator("[data-status-body]");
    await expect(body.locator("pre")).toHaveText("pnpm test");
    await expect(body.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    await expect(body.getByRole("button", { name: "Decline", exact: true })).toHaveAttribute(
      "data-variant",
      "outline",
    );
    // The waiting item in the timeline shows the same pick.
    const waiting = log.getByRole("article", { name: /Game QA needs your approval/ }).last();
    await expect(waiting.locator("[data-supervisor-pick]")).toHaveText("My pick: allow");

    // Nothing was answered for the person.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);

    // Closed and opened again with nothing new, and a few seconds later: no second message.
    const messages = await log.locator("[data-status-message]").count();
    const button = page.locator("[data-supervisor-button]");
    await button.click();
    await expect(popup).toBeHidden();
    await button.click();
    await expect(popup).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(log.locator("[data-status-message]")).toHaveCount(messages);
    // Asking what is going on posts it again, at once.
    const composer = popup.getByRole("textbox", { name: /Message|Reply/ }).first();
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

test("the pick shows in the open List row and the Needs you dialog", async ({ page }) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.tests, "Please approve the test command");
    await expect.poll(() => daemon.agent(cleanup.tests)?.status).toBe("needs_input");
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = page
      .locator("[data-overview-list]")
      .getByRole("region", { name: "Needs you" });
    const row = needsYou.locator("[data-overview-needs-row]").filter({
      has: page.getByRole("button", { name: "Review Game QA" }),
    });
    await row.getByRole("button", { name: "Review Game QA" }).click({ position: { x: 8, y: 6 } });
    await expect(row.locator("[data-supervisor-pick]")).toHaveText("My pick: allow", {
      timeout: 20_000,
    });
    await expect(row.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-picked",
      "true",
    );
    // The Board's card opens the dialog, which says it too.
    await page
      .getByRole("tablist", { name: "Overview view" })
      .getByRole("tab", { name: "Board" })
      .click();
    const column = page.locator('[data-board-column="Needs you"]');
    await column
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Game QA" })
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog.locator("[data-supervisor-pick]")).toHaveText("My pick: allow");
    await expect(dialog.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-picked",
      "true",
    );
    // Nothing answered it.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test('"Allow the safe request", sent unchanged, answers only the safe approvals the message listed, and leaves the rest', async ({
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
    // The message this open posted: the one that lists this spec's push.
    const status = log
      .locator("[data-status-message]")
      .filter({
        has: page.locator(
          `[data-status-group="your-call"] [data-status-session="${cleanup.notes}"]`,
        ),
      })
      .last();
    const qa = status.getByRole("article", { name: "Game QA wants to run pnpm test." });
    await expect(qa).toBeVisible({ timeout: 20_000 });
    // HUD polish asks for approval only after the message: it is not in it.
    await daemon.control.requestAgent(
      { kind: "interrupt", sessionId: cleanup.ui, turnId: daemon.agent(cleanup.ui)?.turnId ?? "" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).not.toBe("working");
    await daemon.send(cleanup.ui, "Please approve the lint");
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(1);

    const needYou = status.locator('[data-status-group="need-you"]');
    // The later approval is not in the message, so not in the suggestion's count.
    await expectSuggestion(popup, "Allow the safe request");
    const reply = replyOf(popup);
    await reply.focus();
    await page.keyboard.press("Tab");
    await expect(reply).toHaveValue("Allow the safe request");
    await page.keyboard.press("Enter");
    // Sent as the person's words; what it did ends the "need you" section.
    await expect(
      log.locator("article").filter({ hasText: "Allow the safe request" }),
    ).not.toHaveCount(0);
    await expect(needYou.locator("[data-allow-all-result]")).toHaveText(/^Allowed 1\./);
    await expect(qa.getByText("Allowed", { exact: true })).toBeVisible();
    await expect.poll(() => daemon.agent(cleanup.tests)?.pending.length).toBe(0);
    // The risky push and the later approval still wait on the person.
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.ui)?.pending).toHaveLength(1);
    // And the push is recorded as left for them, with why: one compact row, the waiting mark,
    // "Workspace / Chat", then the request and why, muted. No pick, nothing to open.
    const left = log.locator("[data-left-for-you]").last();
    await expect(left.getByRole("heading")).toHaveText("Left for you");
    await expectHeaderStyle(left.getByRole("heading"));
    const row = left.getByRole("article", {
      name: "Release editor wants to run git push origin main.",
    });
    await expect(row.locator("[data-left-line]")).toHaveText(
      "git push origin main. It changes git history or the remote, so check the branch before you answer.",
    );
    await expect(
      row.locator("[data-supervisor-pick], [data-status-body], button[aria-expanded]"),
    ).toHaveCount(0);
    await expect(row.locator("[data-left-line]")).toHaveCSS("font-size", "12px");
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
  const status = log
    .locator("[data-status-message]")
    .filter({
      has: page.locator(`[data-status-group="your-call"] [data-status-session="${cleanup.notes}"]`),
    })
    .last();
  await expect(status).toBeVisible({ timeout: 20_000 });
  const composer = popup.getByRole("textbox", { name: /Message/ });
  return { cleanup, daemon, popup, log, status, composer };
}

test("the suggestion: Tab hint, typing replaces, Escape dismisses; edited text approves nothing; Decline… declines only its item", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { cleanup, daemon, popup, log, status, composer } = await withPush(page);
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
    await expect(composer).toHaveAttribute("placeholder", "Reply…");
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
    await expect(
      status.getByRole("article", { name: "Release editor wants to run git push origin main." }),
    ).toContainText("Declined");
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
    await expect(composer).toHaveAttribute("placeholder", "Reply…", { timeout: 20_000 });
    await expect(composer).not.toHaveAttribute("data-suggestion", /./);
    await expect(hintOf(popup)).toHaveCount(0);
  } finally {
    daemon.close();
    await cleanup();
  }
});
