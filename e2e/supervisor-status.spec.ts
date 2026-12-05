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

/** The pills above the popup's reply box. */
const pillsOf = (popup: Locator) => popup.getByRole("group", { name: "Quick actions" });

/**
 * The "Allow N" pill, N the safe approvals the status message lists that still wait (picked to
 * allow, in "need you"); returns N. The message itself has no button of its own.
 */
async function expectAllowPill(popup: Locator, status: Locator, waiting: (n: number) => boolean) {
  const needYou = status.locator('[data-status-group="need-you"]');
  const rows = needYou.locator("[data-status-session]");
  let safe = 0;
  for (let i = 0; i < (await rows.count()); i++) {
    const pick = (await rows.nth(i).locator("[data-supervisor-pick]").textContent()) ?? "";
    if (pick.startsWith("My pick: allow.") && waiting(i)) safe++;
  }
  expect(safe).toBeGreaterThan(0);
  await expect(pillsOf(popup).locator('[data-quick-pill="allow"]')).toHaveText(`Allow ${safe}`, {
    timeout: 20_000,
  });
  await expect(status.getByRole("button", { name: /^Allow/ })).toHaveCount(0);
  return safe;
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
    // No button of its own: "Allow N" is a pill above the reply box, N the safe approvals it lists.
    await expectAllowPill(popup, status, () => true);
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

test('the "Allow N" pill answers only the safe approvals the message listed, and leaves the rest', async ({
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
    // The later approval is not in the message, so not in the pill's count.
    const safe = await expectAllowPill(popup, status, () => true);
    await pillsOf(popup)
      .getByRole("button", { name: `Allow ${safe}`, exact: true })
      .click();
    // What it did ends the "need you" section, and the pill goes.
    await expect(needYou.locator("[data-allow-all-result]")).toHaveText(
      new RegExp(`^Allowed ${safe}\\.`),
    );
    await expect(pillsOf(popup).locator('[data-quick-pill="allow"]')).toHaveCount(0);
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

test("the pills: a decline pill declines only its item, they hide while typing, three at most, and a message pill sends its words", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { cleanup, daemon, popup, log, status, composer } = await withPush(page);
  try {
    const pills = pillsOf(popup);
    // Action pills first, then what the small model suggested; never more than three. The model's
    // "Allow the push" never shows: a risky request gets no allow pill.
    await expect(pills.getByRole("button")).toHaveText(
      ["Allow 1", "Decline git push", "What's going on?"],
      { timeout: 20_000 },
    );
    await expect(pills.getByRole("button", { name: /push/ })).toHaveText(["Decline git push"]);
    // Fully rounded small outline buttons, at the popup's 13px, left-aligned with the reply box
    // and as far above it as it is from the popup's edge.
    const pill = pills.getByRole("button").first();
    await expect(pill).toHaveAttribute("data-variant", "outline");
    await expect(pill).toHaveCSS("font-size", "13px");
    expect(
      await pill.evaluate((n) => parseFloat(getComputedStyle(n).borderRadius)),
    ).toBeGreaterThan(100);
    const form = popup.locator("form:has([data-agent-composer])");
    const box = async (target: Locator) => {
      const found = await target.boundingBox();
      if (!found) throw new Error("Not on screen");
      return found;
    };
    const [pillBox, formBox, popupBox] = [await box(pills), await box(form), await box(popup)];
    expect(Math.round(pillBox.x)).toBe(Math.round(formBox.x));
    expect(Math.round(formBox.y - (pillBox.y + pillBox.height))).toBe(
      Math.round(popupBox.y + popupBox.height - (formBox.y + formBox.height)),
    );

    // They hide while the reply box has text, and come back when it is empty.
    await composer.fill("abc");
    await expect(pills).toHaveCount(0);
    await composer.fill("");
    await expect(pills).toBeVisible();

    // The decline pill declines that one request, and nothing else.
    await pills.getByRole("button", { name: "Decline git push", exact: true }).click();
    await expect.poll(() => daemon.agent(cleanup.notes)?.pending.length).toBe(0);
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
    await expect(
      status.getByRole("article", { name: "Release editor wants to run git push origin main." }),
    ).toContainText("Declined");
    await expect(pills.getByRole("button", { name: /^Decline/ })).toHaveCount(0);

    // Reached with the keyboard after the reply box's controls; Enter sends a message pill's
    // words as the person's message.
    const message = pills.locator('[data-quick-pill="message"]').last();
    await expect(message).toBeVisible({ timeout: 20_000 });
    const words = (await message.textContent()) ?? "";
    const before = await log.locator("article").filter({ hasText: words }).count();
    // Tab goes from the box's own controls on to the pills, in their order.
    await popup.locator("form:has([data-agent-composer]) button:not([disabled])").last().focus();
    const focusedPill = () =>
      page.evaluate(() => document.activeElement?.getAttribute("data-quick-pill") ?? null);
    await page.keyboard.press("Tab");
    expect(await focusedPill()).toBe("allow");
    for (let i = 0; i < 3 && (await message.evaluate((n) => n !== document.activeElement)); i++)
      await page.keyboard.press("Tab");
    await expect(message).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(log.locator("article").filter({ hasText: words })).toHaveCount(before + 1, {
      timeout: 20_000,
    });
    // Nothing else was answered.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("the likely next message: ghost text that Tab fills, Enter sends, typing replaces and Escape dismisses", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { cleanup, daemon, popup, log, composer } = await withPush(page);
  try {
    // Muted, in the empty box, instead of "Reply…".
    await expect(composer).toHaveAttribute("placeholder", "Why decline the push?", {
      timeout: 20_000,
    });
    await composer.focus();
    // Typing replaces it.
    await page.keyboard.type("x");
    await expect(composer).toHaveValue("x");
    await page.keyboard.press("Backspace");
    await expect(composer).toHaveAttribute("placeholder", "Why decline the push?");
    // Tab fills it in, the caret at its end; Enter sends it.
    await page.keyboard.press("Tab");
    await expect(composer).toHaveValue("Why decline the push?");
    await expect(composer).toBeFocused();
    expect(await composer.evaluate((n: HTMLTextAreaElement) => n.selectionStart)).toBe(
      "Why decline the push?".length,
    );
    const sent = log.locator("article").filter({ hasText: "Why decline the push?" });
    const before = await sent.count();
    await page.keyboard.press("Enter");
    await expect(sent).toHaveCount(before + 1, { timeout: 20_000 });
    await expect(composer).toHaveValue("");
    // Once the Supervisor has answered, a new one; Escape dismisses it and the popup stays open.
    await expect.poll(() => daemon.agent(cleanup.supervisor)?.status ?? "idle").not.toBe("working");
    await expect(composer).toHaveAttribute("data-suggestion", /./, { timeout: 20_000 });
    await composer.focus();
    await page.keyboard.press("Escape");
    await expect(composer).not.toHaveAttribute("data-suggestion", /./);
    await expect(composer).toHaveAttribute("placeholder", "Reply…");
    await expect(popup).toBeVisible();
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("when the small model fails, only the action pills and the box's own prompt", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { cleanup, daemon, popup, composer } = await withPush(page);
  try {
    const pills = pillsOf(popup);
    await expect(pills.locator('[data-quick-pill="message"]')).not.toHaveCount(0, {
      timeout: 20_000,
    });
    // The person's latest message makes the stand-in model fail.
    await composer.fill("SUGGEST-FAIL please");
    await composer.press("Enter");
    await expect(composer).toHaveValue("");
    await expect(pills.locator('[data-quick-pill="message"]')).toHaveCount(0, { timeout: 20_000 });
    await expect(pills.getByRole("button")).toHaveText(["Allow 1", "Decline git push"]);
    await expect(composer).toHaveAttribute("placeholder", "Reply…", { timeout: 20_000 });
    await expect(composer).not.toHaveAttribute("data-suggestion", /./);
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    daemon.close();
    await cleanup();
  }
});
