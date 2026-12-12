import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";
import { overviewNav, showRaw } from "./support/overview.ts";

/**
 * A hidden bot owns the fixture's chats, so the daemon writes their explanations (it writes none
 * for a chat no Supervisor owns) and names the bot in them.
 */
const botName = () => `Ov ${crypto.randomUUID().slice(0, 6)}`;

// The Supervisor's quick chat starts closed here: open, it sits over the List's right edge.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("overview-spec")) {
      sessionStorage.setItem("overview-spec", "1");
      localStorage.setItem("concors.supervisor-open", "closed");
    }
  });
});

/** Overview's List, where these specs look. */
const list = (page: Page) => page.locator("[data-overview-list]");

/**
 * Overview's Board, where a Needs you card opens the review dialog (a List row expands in place
 * instead): its Needs you column.
 */
const boardNeeds = async (page: Page) => {
  await page
    .getByRole("tablist", { name: "Overview view" })
    .getByRole("tab", { name: "Board" })
    .click();
  const column = page.locator('[data-board-column="Needs you"]');
  await expect(column).toBeVisible();
  return column;
};

/**
 * A Board column header's mark: whether Working's spinner shows and turns, where its label starts,
 * and Needs you's dot colour.
 */
const headerMarks = (page: Page) =>
  page.locator("[data-board]").evaluate((board) => {
    const header = (group: string) =>
      board.querySelector(`[data-board-column="${group}"] section > h2`);
    const spinner = header("Working")?.querySelector(":scope > span[aria-hidden] svg");
    const dot = header("Needs you")?.querySelector("span[aria-hidden] > span");
    return {
      spinner: Boolean(spinner),
      spinning: spinner ? getComputedStyle(spinner).animationName !== "none" : null,
      label: header("Working")?.querySelector("span:not([aria-hidden])")?.getBoundingClientRect().x,
      dotMuted: dot?.hasAttribute("data-muted") ?? null,
      dotClass: dot?.className ?? "",
    };
  });

test("Overview loads activity before showing its empty state", async ({ page }) => {
  const release = Promise.withResolvers<undefined>();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type === "supervisor.request" && request.operation.kind === "status") {
        void release.promise.then(() => server.send(raw));
      } else {
        server.send(raw);
      }
    });
  });
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const overview = list(page);
  const loading = overview.getByRole("status").filter({ hasText: "Loading Overview…" });
  await expect(loading.locator("svg")).toBeVisible();
  // No groups at 0 while it loads: they would say there is nothing.
  await expect(overview.getByRole("region", { name: "Done" })).toHaveCount(0);
  release.resolve(undefined);
  await expect(loading).toBeHidden();
});

test("Overview shows each session's status, what it needs, and the gist of its output", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // The agents get their work directly: the Supervisor conversation is shared by later specs.
  const bot = botName();
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    bot,
    delegate: false,
    work: true,
  });
  try {
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const dismissAccount = page.getByRole("button", { name: "Dismiss account connection" });
    if (await dismissAccount.isVisible()) await dismissAccount.click();
    const dismissAnnouncement = page.getByRole("button", { name: "Dismiss iOS app announcement" });
    if (await dismissAnnouncement.isVisible()) await dismissAnnouncement.click();
    const overview = list(page);
    const needsYou = overview.getByRole("region", { name: "Needs you" });
    await expect(needsYou).toContainText("Game QA");
    // What it needs in one plain sentence, the same short words as on a phone (the written
    // explanation is the dialog's alone), never the command itself.
    await expect(needsYou).toContainText("Wants to run a command");
    await expect(needsYou).not.toContainText("waiting on you");
    // Its count in the same yellow pill as the Board's column and the sidebar.
    await expect(needsYou.locator("[data-group-needs-count] [data-needs-you-count]")).toHaveClass(
      /bg-warning/,
    );
    await expect(needsYou.locator("code, pre")).toHaveCount(0);
    // A row with a review opens it, from anywhere but its buttons: its chat's name is no link.
    await expect(needsYou.getByRole("button", { name: "Review Game QA" })).toBeVisible();
    await expect(needsYou.getByRole("link", { name: "Game QA", exact: true })).toHaveCount(0);
    const working = overview.getByRole("region", { name: "Working" });
    await expect(working).toContainText("HUD polish");
    // A working session says what it is doing in its live line's words, never a sentence still
    // being written; with no step running, that it is working on it.
    await expect(working).toContainText("Working on it");
    await expect(working).not.toContainText("Hello from");
    // A finish nobody has opened yet is ready for review, with the rows' dot, and says what it
    // produced, so it need not be opened to find out.
    const ready = overview.getByRole("region", { name: "Ready for review" });
    await expect(ready.getByRole("button", { name: /Release editor/ })).toBeVisible();
    await expect(ready).toContainText("Hello from Codex");
    // Its "Open chat" sits in the answers column, as a Board card's does.
    await expect(
      ready.locator("[data-overview-actions]").getByRole("button", { name: "Open chat" }),
    ).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("desktop-overview.png"),
      animations: "disabled",
    });

    // Ask Supervisor mentions the chat; it is not sent, as later specs share this conversation.
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    const gameQa = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ has: page.getByRole("button", { name: "Review Game QA" }) });
    await gameQa.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("@Game QA ");
    await composer.fill("");
    // Asking opened the Supervisor's page; back to Overview.
    await overviewNav(page).click();

    // The approval is answered on its row; its result then reads in Ready for review.
    await gameQa.getByRole("button", { name: "Allow once", exact: true }).click();
    // Answered where it is: Overview stays.
    await expect(overview).toBeVisible();
    await expect(
      overview.locator("[data-overview-needs-row]").filter({ hasText: "Game QA" }),
    ).toHaveCount(0);
    await expect(ready).toContainText("The fixture test suite finished.");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview-resolved.png"),
      animations: "disabled",
    });

    // A row opens its session; seen, it is done, and Done starts open like the other groups.
    await ready.getByRole("button", { name: /Game QA/ }).click();
    await expect(page.getByTestId("supervisor-page")).toHaveCount(0);
    await overviewNav(page).click();
    const done = overview.getByRole("region", { name: "Done" });
    // Its header reads its name, then its count.
    const doneToggle = done.locator("h2 button");
    await expect(doneToggle).toHaveAttribute("aria-expanded", "true");
    await expect(done.getByRole("button", { name: /Game QA/ })).toBeVisible();
    await doneToggle.click();
    await expect(done.getByRole("button", { name: /Game QA/ })).toBeHidden();
  } finally {
    await cleanup();
  }
});

/**
 * Whether the dialog sits in its one place: centred on the main content area, near its top (under
 * where the Supervisor's avatar, name and pill sit on its page), and inside the window. Its top
 * edge holds still while its height changes.
 */
async function inPlace(page: Page, card: Locator) {
  const [box, area, window] = [
    await card.boundingBox(),
    await page.locator(".workspace-surface").boundingBox(),
    page.viewportSize(),
  ];
  if (!box || !area || !window) return false;
  return (
    Math.abs(box.x + box.width / 2 - (area.x + area.width / 2)) < 1 &&
    box.y > area.y &&
    // Just under the row of a 40px avatar, its name and its pill, about 110px deep.
    box.y < area.y + 130 &&
    box.y + box.height <= window.height
  );
}

test("Needs you reviews and answers approvals and questions in a dialog from the Board", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const bot = botName();
  const cleanup = await seedSupervisorWorkspaces(url, { bot, delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Needs you review", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    for (const [sessionId, text] of [
      [cleanup.notes, "Please approve the long command"],
      [cleanup.tests, "I have a question"],
    ] as const) {
      const sent = await control.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
      await expect
        .poll(() => control.agents.find((a) => a.id === sessionId)?.status)
        .toBe("needs_input");
    }

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = await boardNeeds(page);
    const row = needsYou.locator("[data-overview-needs-row]").filter({ hasText: "Release editor" });
    const review = row.getByRole("button", { name: "Review Release editor" });
    await expect(needsYou.getByRole("group", { name: "Approvals" })).toHaveCount(0);
    await expect(needsYou.getByText("Which color?", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Allow once" })).toBeVisible();
    // On its first line: the row's middle holds its answers.
    await review.click({ position: { x: 8, y: 6 } });

    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(card.getByRole("status")).toHaveText(/Needs you [12] of 2/);
    // The command and where it runs only on request, from the header's menu.
    await expect(card).not.toContainText("echo TIMEOUT");
    await showRaw(card, "Show command");
    await expect(card).toContainText("echo TIMEOUT");
    await expect(card).toContainText("Runs in ");
    await expect(card.getByRole("button", { name: "Decline" })).toBeVisible();
    // While its card is open, the row leaves its answers to the card. The card is a dialog over
    // the dimmed page, in its one place at the top of the main area, not beside the row; its top
    // edge stays where it opened as the command shows.
    await expect(page.locator('[data-slot="dialog-overlay"]')).toBeVisible();
    await expect.poll(() => inPlace(page, card)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(review).toBeFocused();
    for (const name of ["Allow once", "Decline", "Ask Supervisor"])
      await expect(row.getByRole("button", { name, exact: true })).toBeVisible();

    const question = needsYou.getByRole("button", { name: "Review Game QA" });
    await question.click({ position: { x: 8, y: 6 } });
    await expect(card.getByRole("radio").first()).toBeVisible();
    // The question is the card's title, so its answers do not say it again; no group header over
    // them. Its choices are plain rows with letter keys, "Something else" the last one.
    await expect(card.getByRole("heading")).toHaveText("Which color?");
    await expect(card.getByRole("radiogroup", { name: "Which color?" })).toBeVisible();
    await expect(card.getByText("Color", { exact: true })).toHaveCount(0);
    await expect(card.getByRole("radio")).toHaveText([
      /^ABlue(Recommended)?Use blue$/,
      "BSomething else",
    ]);
    // The pick is marked on its choice, so the body says no "My pick" of its own.
    await expect(card.locator("[data-recommended]")).toHaveText("Recommended", { timeout: 20_000 });
    await expect(card.locator("[data-supervisor-pick]")).toHaveCount(0);
    const said = (text: string) =>
      card.evaluate(
        (el, text) =>
          [...el.querySelectorAll("*")].filter(
            (node) =>
              !node.closest(".sr-only") &&
              [...node.childNodes].some(
                (child) => child.nodeType === 3 && child.textContent?.trim() === text,
              ),
          ).length,
        text,
      );
    expect(await said("Which color?")).toBe(1);
    const popupTop = async () =>
      Math.round((await card.locator("[data-needs-you-popup]").boundingBox())?.y ?? -1);
    await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const openedAt = await popupTop();
    const next = card.getByRole("button", { name: "Next item" });
    await (
      (await next.isEnabled()) ? next : card.getByRole("button", { name: "Previous item" })
    ).click();
    // Back on the approval, its details closed again.
    await expect(card.getByRole("heading")).toHaveText("Wants to run a command");
    // Its top edge stayed where it was; only its height changed.
    expect(await popupTop()).toBe(openedAt);
    await expect(card).not.toContainText("echo TIMEOUT");
    await card.getByRole("button", { name: "Decline" }).click();
    await expect(review).toHaveCount(0);
    // The dialog moves on to an item after the answered one, or closes when there is none.
    await expect
      .poll(
        async () =>
          (await card.count()) === 0 || !!(await card.textContent())?.includes("Which color?"),
      )
      .toBe(true);
    if (!(await card.count())) await question.click({ position: { x: 8, y: 6 } });
    // One row of actions: Dismiss with its snooze menu at the left, then the question's answer;
    // asking is the reply box under it. Answering "dismissed" and cancelling stay in the chat's form.
    const dismiss = card.locator("[data-overview-review-actions] [data-needs-you-dismiss]");
    await expect(dismiss.getByRole("button").first()).toHaveAccessibleName("Dismiss");
    await expect(dismiss.getByRole("button").last()).toHaveAccessibleName("Snooze");
    await expect(
      card.locator("[data-overview-review-actions] button:not([data-needs-you-dismiss] button)"),
    ).toHaveText(["Confirm"]);
    // The question's own "Dismiss" answer and "Cancel turn" are not here; the Dismiss at the left
    // puts the item away without answering it.
    await expect(
      card.locator("button:not([data-needs-you-dismiss] button)", {
        hasText: /^(?:Dismiss|Cancel turn)$/,
      }),
    ).toHaveCount(0);
    // The recommended choice starts selected, so "Confirm" can be pressed at once.
    await expect(card.locator("[data-recommended]")).toHaveText("Recommended");
    await expect(card.getByRole("radio", { name: /Blue/ })).toHaveAttribute("aria-checked", "true");
    await expect(card.getByRole("button", { name: "Confirm" })).toBeEnabled();
    // The selected row's letter key is the marker, in the primary colours "Confirm" has; the
    // others' keys stay quiet.
    const keys = await card.evaluate((root) => {
      const colours = (element: Element | null | undefined) =>
        element
          ? `${getComputedStyle(element).backgroundColor} ${getComputedStyle(element).color}`
          : "";
      const confirm = [...root.querySelectorAll("button")].find(
        (button) => button.textContent === "Confirm",
      );
      return {
        primary: colours(confirm),
        selected: colours(root.querySelector('[role="radio"][aria-checked="true"] > span')),
        other: colours(root.querySelector('[role="radio"][aria-checked="false"] > span')),
      };
    });
    expect(keys.selected).toBe(keys.primary);
    expect(keys.other).not.toBe(keys.primary);
    // "Something else" chosen instead opens the answer box under the choices, focused, and leaves
    // nothing to confirm until it has words.
    const box = card.getByRole("textbox", { name: "Other answer: Which color?" });
    await card.getByRole("radio", { name: "Something else" }).click();
    await expect(card.getByRole("radio", { checked: true })).toHaveAccessibleName("Something else");
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute("data-answer-box", "");
    await expect(card.getByRole("button", { name: "Confirm" })).toBeDisabled();
    await card.getByRole("radio", { name: /Blue/ }).click();
    await expect(box).toHaveCount(0);
    // The letter picks its row; Down moves to the next, which for "Something else" opens its box.
    await page.keyboard.press("a");
    await expect(card.getByRole("radio", { name: /Blue/ })).toHaveAttribute("aria-checked", "true");
    await expect(card.getByRole("button", { name: "Confirm" })).toBeEnabled();
    await page.keyboard.press("ArrowDown");
    await expect(card.getByRole("radio", { name: "Something else" })).toBeFocused();
    await expect(box).toBeVisible();
    await expect(card.getByRole("button", { name: "Confirm" })).toBeDisabled();
    await page.keyboard.press("ArrowUp");
    await expect(card.getByRole("radio", { name: /Blue/ })).toBeFocused();
    await expect(card.getByRole("button", { name: "Confirm" })).toBeEnabled();
    // The chat's name is the way to the chat; there is no "Open chat" button.
    await expect(card.getByRole("button", { name: "Open chat" })).toHaveCount(0);
    await card.getByRole("link", { name: "Game QA" }).click();
    await expect(page.getByTestId("supervisor-page")).toHaveCount(0);
    await expect(page.getByText("Which color?", { exact: true })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("a Needs you card on the Board opens its review from anywhere but its buttons", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const bot = botName();
  const cleanup = await seedSupervisorWorkspaces(url, { bot, delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Needs you row target", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const agent = (id: string) => control.agents.find((a) => a.id === id);
  const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
    const result = await control.requestAgent(operation, crypto.randomUUID());
    expect(result.outcome.status).toBe("ok");
  };
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // An approval, a question and a paused queue: every Needs you row has a review card.
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await expect.poll(() => agent(cleanup.tests)?.status).toBe("needs_input");
    await run({ kind: "send", sessionId: cleanup.notes, text: "I have a question" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("needs_input");
    await run({
      kind: "send",
      sessionId: cleanup.ui,
      text: "Review the HUD and hold for feedback",
    });
    await expect.poll(() => agent(cleanup.ui)?.status).toBe("working");
    await run({ kind: "queue-add", sessionId: cleanup.ui, text: "Then the pause menu" });
    await run({
      kind: "interrupt",
      sessionId: cleanup.ui,
      turnId: agent(cleanup.ui)?.turnId ?? "",
    });
    await expect.poll(() => agent(cleanup.ui)?.queuePaused).toBe(true);

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const supervisor = page.getByTestId("supervisor-page");
    const needsYou = await boardNeeds(page);
    const row = needsYou.locator("[data-overview-needs-row]").filter({ hasText: "Game QA" });
    const target = row.getByRole("button", { name: "Review Game QA" });
    const name = row.getByText("Game QA", { exact: true });
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(target).toHaveAttribute("aria-expanded", "false");

    // Anywhere but its buttons, at its workspace and at its age, opens the card; a click on
    // the dimmed page around it closes it.
    const box = await target.boundingBox();
    if (!box) throw new Error("Row has no box");
    await target.click({ position: { x: 8, y: 6 } });
    await expect(card).toBeVisible();
    // With no words of its own, the title says what it wants in plain words; the command, with
    // where it runs, waits behind "Show command", closed at first.
    await expect(card.getByRole("heading")).toHaveText("Wants to run a command");
    await expect(card.locator("[data-overview-review-details]")).toHaveCount(0);
    await expect(card.locator("pre")).toHaveCount(0);
    expect(await card.textContent()).not.toContain("pnpm test");
    await showRaw(card, "Show command");
    await expect(card.locator("pre")).toHaveText("pnpm test");
    await expect(card.locator("[data-overview-review-details]")).toContainText("Runs in ");
    expect((await card.textContent())?.split("pnpm test").length).toBe(2);
    // No owner line: there is one Supervisor.
    await expect(card.locator("[data-overview-review-owner]")).toHaveCount(0);
    // No full path without hovering: the folder it runs in, from the workspace down, with the
    // full path in its tooltip.
    expect(await card.evaluate((el) => el.innerText)).not.toContain("/tmp/");
    await page.mouse.click(8, 8);
    await expect(card).toHaveCount(0);
    await target.click({ position: { x: box.width - 12, y: box.height - 10 } });
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(target).toBeFocused();

    // One stop for the row, which Enter or Space opens; then its buttons (the chat's name is no
    // stop of its own).
    await page.keyboard.press("Enter");
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(target).toBeFocused();
    await page.keyboard.press(" ");
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(target).toBeFocused();
    // Then asking at the top of the card, then its answers.
    const rowAsk = row.getByRole("button", { name: "Ask Supervisor", exact: true });
    await expect(rowAsk).toHaveCSS("opacity", "1");
    await page.keyboard.press("Tab");
    await expect(rowAsk).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(row.getByRole("button", { name: "Allow once", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(row.getByRole("button", { name: "Decline", exact: true })).toBeFocused();

    // The card counts what the group does, and its arrows reach every row in the List's order:
    // the list's first row is its first.
    await expect(needsYou.getByText("3", { exact: true })).toBeVisible();
    await expect(needsYou.locator("[data-overview-needs-row]")).toHaveCount(3);
    const listed = await needsYou
      .locator("[data-overview-needs-row]")
      .evaluateAll((rows) =>
        rows.map((row) => row.querySelector("[data-overview-review]")?.getAttribute("aria-label")),
      );
    await needsYou
      .getByRole("button", { name: listed[0] ?? "" })
      .click({ position: { x: 8, y: 6 } });
    const status = card.getByRole("status");
    const next = card.getByRole("button", { name: "Next item" });
    const reached: string[] = [];
    for (let i = 1; i <= 3; i++) {
      await expect(status).toHaveText(`Needs you ${i} of 3`);
      reached.push((await card.getByRole("link").first().textContent()) ?? "");
      if (i < 3) await next.click();
    }
    await expect(next).toBeDisabled();
    expect(reached.map((line) => `Review ${line}`)).toEqual(listed);
    for (let i = 2; i >= 1; i--) {
      await card.getByRole("button", { name: "Previous item" }).click();
      await expect(status).toHaveText(`Needs you ${i} of 3`);
    }
    await page.keyboard.press("Escape");

    // A paused queue's card: what waits, in full, and where it is resumed.
    const paused = needsYou.locator("[data-overview-needs-row]").filter({ hasText: "HUD polish" });
    await expect(paused.getByRole("link", { name: "HUD polish", exact: true })).toHaveCount(0);
    await paused
      .getByRole("button", { name: "Review HUD polish" })
      .click({ position: { x: 8, y: 6 } });
    await expect(card.getByRole("heading")).toHaveText("Stopped before your next message was sent");
    await expect(card).toContainText("Star Catcher");
    await expect(card.getByRole("link", { name: "HUD polish", exact: true })).toBeVisible();
    const waiting = card.locator("[data-overview-review-details]");
    await expect(card).not.toContainText("Then the pause menu");
    await showRaw(card, "Show details");
    await expect(waiting.locator("pre")).toHaveText("Then the pause menu");
    // Sentences, so in the text's own font.
    expect(
      await waiting.locator("pre").evaluate((el) => getComputedStyle(el).fontFamily),
    ).not.toMatch(/mono/i);
    // Behind the dialog, the page is hidden from assistive tech; the row is found by its markup.
    await expect(
      page
        .locator("[data-overview-needs-row]")
        .filter({ hasText: "HUD polish" })
        .locator("button", { hasText: "Review queue" }),
    ).toBeVisible();
    await expect(status).toHaveText(/^Needs you [123] of 3$/);
    await expect(card.getByRole("button", { name: "Open chat" })).toHaveCount(0);
    // Its one action is its row's "Review queue", at the bottom right, as every answer there is;
    // Dismiss sits apart at the left.
    const actions = card.locator(
      "[data-overview-review-actions] button:not([data-needs-you-dismiss] button)",
    );
    await expect(actions).toHaveText(["Review queue"]);
    const sides = await card.evaluate((el) => {
      const named = (name: string) =>
        [...el.querySelectorAll("[data-overview-review-actions] button")]
          .find((button) => button.textContent?.trim() === name)
          ?.getBoundingClientRect();
      // The popup's own surface, inside the dialog that holds it and its composer.
      const popup = el.querySelector("[data-needs-you-popup]") ?? el;
      const box = popup.getBoundingClientRect();
      const style = getComputedStyle(popup);
      return {
        reviewRight: Math.round(box.right - (named("Review queue")?.right ?? 0)),
        padLeft: Math.round(parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)),
        padRight: Math.round(parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth)),
      };
    });
    expect(sides.reviewRight).toBe(sides.padRight);
    // The same button as its row's, which opens the chat where the queue is resumed.
    // Behind the dialog, the page is hidden from assistive tech; the row is found by its markup.
    const rowButton = page
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "HUD polish" })
      .locator("button", { hasText: "Review queue" });
    const cardButton = card.getByRole("button", { name: "Review queue" });
    for (const property of ["height", "border-radius", "font-size", "font-weight"])
      expect(
        await cardButton.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property),
      ).toBe(
        await rowButton.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property),
      );
    await cardButton.click();
    await expect(card).toHaveCount(0);
    await expect(supervisor).toHaveCount(0);

    // The chat's name opens the popup too, as the rest of the row does; the chat is its link
    // there.
    await overviewNav(page).click();
    const at = await name.boundingBox();
    if (!at) throw new Error("No chat name");
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(card).toBeVisible();
    await card.getByRole("link", { name: "Game QA", exact: true }).click();
    await expect(card).toHaveCount(0);
    await expect(supervisor).toHaveCount(0);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

/**
 * Sets the reply the daemon's briefs carry for the given chats, as the turn's last message: the
 * fixture's agents ask and fail without saying anything first.
 */
async function replies(page: Page, url: string, said: (sessionId: string) => string | undefined) {
  await page.routeWebSocket(url, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      if (typeof message !== "string" || !message.includes('"briefs"')) return socket.send(message);
      const data = JSON.parse(message) as {
        type?: string;
        outcome?: { briefs?: { sessionId: string; reply: string }[] };
      };
      for (const brief of data.outcome?.briefs ?? [])
        brief.reply = said(brief.sessionId) ?? brief.reply;
      socket.send(JSON.stringify(data));
    });
  });
}

test("the review card says what the agent last said, and nothing twice", async ({ page }) => {
  // Its explanations fail (the test daemon writes none for items in a workspace so named), so the
  // card shows what it showed before them: the dialog still opens and works.
  const bot = botName();
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, {
    bot,
    delegate: false,
    workspaceSuffix: "EXPLAIN-FAIL",
  });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Needs you context", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const agent = (id: string) => control.agents.find((a) => a.id === id);
  const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
    const result = await control.requestAgent(operation, crypto.randomUUID());
    expect(result.outcome.status).toBe("ok");
  };
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await expect.poll(() => agent(cleanup.tests)?.status).toBe("needs_input");
    await run({ kind: "send", sessionId: cleanup.ui, text: "I have a question" });
    await expect.poll(() => agent(cleanup.ui)?.status).toBe("needs_input");
    const lines = Array.from(
      { length: 10 },
      (_, i) => `${i + 1}. Checked part ${i + 1} of the suite.`,
    );
    const said: Record<string, () => string> = {
      [cleanup.tests]: () =>
        `Before I run the tests:\n\n${lines.join("\n")}\n\nThe last part needs the network.`,
      // A failure that said only its error, and a question that said only itself: no repeat.
      [cleanup.notes]: () => agent(cleanup.notes)?.error ?? "",
      [cleanup.ui]: () => "Which color?",
    };
    await replies(page, url, (sessionId) => said[sessionId]?.());

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = await boardNeeds(page);
    // A failure from before the app first ran counts as seen; this one needs the person.
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail now" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("failed");
    await expect(needsYou.locator("[data-overview-needs-row]")).toHaveCount(3);
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    const message = card.locator("[data-overview-review-message]");
    const open = async (chat: string) => {
      await needsYou
        .getByRole("button", { name: `Review ${chat}` })
        .click({ position: { x: 8, y: 6 } });
      await expect(card).toBeVisible();
    };
    const times = async (text: string) => ((await card.textContent()) ?? "").split(text).length - 1;

    // The approval: its message whole, nothing in the popup cut, with nothing to open it; then
    // the command once, then one row of actions in its row's order.
    await open("Game QA");
    await expect(message).toContainText("Before I run the tests:");
    await expect(card.locator("[data-overview-review-explanation]")).toHaveCount(0);
    await expect(card.locator("[data-overview-review-explanation-loading]")).toHaveCount(0);
    expect(
      await message.evaluate((el) => ({
        clamp: getComputedStyle(el).webkitLineClamp,
        cut: el.scrollHeight > el.clientHeight + 1,
      })),
    ).toEqual({ clamp: "none", cut: false });
    await expect(message).toContainText("The last part needs the network.");
    // The only thing that opens, besides Dismiss's snooze menu, is the header's menu, where "Show
    // command" is.
    const opens = card.locator("[aria-expanded]:not([data-needs-you-dismiss] *)");
    await expect(opens).toHaveCount(1);
    await expect(opens).toHaveAccessibleName("More actions");
    await expect(card.getByRole("button", { name: /message|show more|read more/i })).toHaveCount(0);
    // The agent's words start where the title does, with no rule or indent of their own.
    await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    expect(
      await message.evaluate((el) => {
        const style = getComputedStyle(el);
        const title = el.closest("[role=dialog]")?.querySelector("h3")?.getBoundingClientRect();
        return {
          rule: style.borderLeftWidth,
          indent: style.paddingLeft,
          edge: Math.round(el.getBoundingClientRect().left - (title?.left ?? 0)),
        };
      }),
    ).toEqual({ rule: "0px", indent: "0px", edge: 0 });
    await expect(card.getByRole("heading")).toHaveText("Wants to run a command");
    // Its answers, apart from Dismiss at the left.
    const actions = card.locator(
      "[data-overview-review-actions] button:not([data-needs-you-dismiss] button)",
    );
    const order = ["Decline", "Allow once"];
    await expect(actions).toHaveText(order);
    // "Allow once" is the primary one.
    await expect(card.getByRole("button", { name: "Allow once" })).toHaveAttribute(
      "data-variant",
      "default",
    );
    // At the card's right edge, in order; tabbing goes the same way.
    const lefts = async (buttons: typeof actions) =>
      buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect().left));
    // The dialog zooms in as it opens; measure once it has settled.
    await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const boxes = await lefts(actions);
    expect([...boxes].sort((a, b) => a - b)).toEqual(boxes);
    // The answers end at the card's right edge, where its text does: the row's own edge, inside
    // the padding it carries to stay in view as the card scrolls.
    const sides = await card.evaluate((el) => ({
      right: (() => {
        const row = el.querySelector("[data-overview-review-actions]");
        if (!row) return 0;
        return row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
      })(),
      last:
        [...el.querySelectorAll("[data-overview-review-actions] button")]
          .at(-1)
          ?.getBoundingClientRect().right ?? 0,
    }));
    expect(Math.abs(sides.last - sides.right)).toBeLessThan(1);
    await actions.first().focus();
    for (const name of order.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(card.getByRole("button", { name, exact: true })).toBeFocused();
    }
    // Its own row, once the card is closed: one line, asking (shown while the row is in hand) just
    // left of the answers, and its age at the right end in a slot of its own.
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await page
      .getByRole("tablist", { name: "Overview view" })
      .getByRole("tab", { name: "List" })
      .click();
    const ownRow = list(page)
      .getByRole("region", { name: "Needs you" })
      .locator("[data-overview-needs-row]")
      .filter({ has: page.getByRole("button", { name: "Review Game QA" }) });
    const rowActions = ownRow.getByRole("button", {
      name: /^(Allow once|Decline|Ask Supervisor)$/,
    });
    // The answers, then asking: the Supervisor's avatar and "Ask" where the List has room.
    await expect(rowActions).toHaveText(["Allow once", "Decline", "Ask"]);
    await expect(rowActions.last().locator('[data-bot-mark="supervisor"]')).toBeVisible();
    await expect(rowActions.last()).toHaveAccessibleName("Ask Supervisor");
    const rowBoxes = await lefts(rowActions);
    expect([...rowBoxes].sort((a, b) => a - b)).toEqual(rowBoxes);
    const rowSides = await ownRow.evaluate((li) => {
      // The row's own line, under its toggle.
      const content = li.querySelector(":scope > div.relative") as HTMLElement;
      const box = content.getBoundingClientRect();
      const age = content.lastElementChild?.getBoundingClientRect();
      return {
        height: Math.round(li.getBoundingClientRect().height),
        ageRight: Math.round(age?.right ?? 0),
        contentRight: Math.round(box.right - parseFloat(getComputedStyle(content).paddingRight)),
      };
    });
    // 44px tall, so its answers stand clear of the next row's.
    expect(rowSides.height).toBe(44);
    expect(rowSides.ageRight).toBe(rowSides.contentRight);
    await boardNeeds(page);
    await open("Game QA");
    await expect(card.getByRole("button", { name: "Open chat" })).toHaveCount(0);
    // The command only behind "Show command", closed.
    expect(await times("pnpm test")).toBe(0);
    expect(await times("Before I run the tests")).toBe(1);
    // Its words can be selected, to quote.
    await message.getByText("Before I run the tests:").selectText();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toContain("Before I run");
    await page.keyboard.press("Escape");

    // The failure: in plain words as the title, and the whole error behind "Show details", closed at
    // first; its last message only repeated it.
    const error = agent(cleanup.notes)?.error ?? "";
    expect(error).not.toBe("");
    await open("Release editor");
    await expect(card.getByRole("heading")).toHaveText("Something went wrong");
    await expect(card.getByText(error.trim(), { exact: false })).toBeHidden();
    await showRaw(card, "Show details");
    await expect(card.locator("[data-overview-review-details]")).toContainText(error.trim());
    await expect(card.getByText(error.trim(), { exact: false })).toBeVisible();
    await expect(message).toHaveCount(0);
    await page.keyboard.press("Escape");

    // The question said only itself.
    await open("HUD polish");
    await expect(card.getByRole("heading")).toHaveText("Which color?");
    await expect(message).toHaveCount(0);
    // With no pick written, no choice is marked "Recommended": none starts selected, and "Confirm"
    // waits for one.
    await expect(card.locator("[data-recommended]")).toHaveCount(0);
    await expect(card.getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Confirm" })).toBeDisabled();
    // The title leads: the dialog title's size, semibold; "Needs you" is a label at the body's
    // size. Three text sizes at most in the popup.
    const type = await card.locator("[data-needs-you-popup]").evaluate((root) => {
      const style = (node: Element | null) =>
        node ? `${getComputedStyle(node).fontSize} ${getComputedStyle(node).fontWeight}` : "";
      const sizes = new Set<string>();
      for (const node of root.querySelectorAll("*"))
        if ([...node.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim()))
          sizes.add(getComputedStyle(node).fontSize);
      return {
        title: style(root.querySelector("h3")),
        label: style(root.querySelector('[role="status"]')),
        sizes: [...sizes].sort(),
      };
    });
    expect(type.title).toBe("16px 600");
    expect(type.label).toBe("13px 500");
    expect(type.sizes).toEqual(["12px", "13px", "16px"]);
    // One spacing rhythm: equal padding on all four sides, the buttons' right edge under the close
    // button's with the side padding under them, and the composer as wide as the popup, its avatar
    // on the popup's text edge.
    const space = await card.evaluate((root) => {
      const box = (selector: string) =>
        root.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
      const popup = box("[data-needs-you-popup]");
      const style = getComputedStyle(root.querySelector("[data-needs-you-popup]") ?? root);
      const buttons = [...root.querySelectorAll("[data-overview-review-actions] button")].map(
        (button) => button.getBoundingClientRect(),
      );
      const rows = [...root.querySelectorAll("[data-choice-row]")].map((row) =>
        row.getBoundingClientRect(),
      );
      // Its bottom padding is its actions row's, which keeps it as the rest scrolls.
      const actions = root.querySelector("[data-overview-review-actions]");
      return {
        padding: new Set([
          style.paddingTop,
          style.paddingRight,
          actions ? getComputedStyle(actions).paddingBottom : style.paddingBottom,
          style.paddingLeft,
        ]).size,
        // Within a pixel: the rem-based steps land between whole pixels.
        under: Math.abs(
          popup.bottom -
            Math.max(...buttons.map((button) => button.bottom)) -
            parseFloat(style.paddingLeft),
        ),
        buttonsRight: Math.round(Math.max(...buttons.map((button) => button.right))),
        closeRight: Math.round(box('[aria-label="Close review"]').right),
        rowEdges: rows.map((row) => Math.round(row.left - popup.left + row.right - popup.right)),
        widths: Math.round(popup.width - box("[data-needs-you-reply]").width),
        markLeft: Math.round(box("[data-needs-you-reply] [data-bot-mark]").left - popup.left),
        textLeft: Math.round(box('[role="status"]').left - popup.left),
      };
    });
    expect(space.padding).toBe(1);
    expect(space.under).toBeLessThanOrEqual(1);
    expect(space.buttonsRight).toBe(space.closeRight);
    expect(space.rowEdges.every((edge) => edge === 0)).toBe(true);
    expect(space.widths).toBe(0);
    // The composer's corners are the popup's.
    const corners = await card.evaluate((root) =>
      ["[data-needs-you-popup]", "[data-needs-you-reply] > div"].map((selector) => {
        const element = root.querySelector(selector);
        return element ? getComputedStyle(element).borderRadius : "";
      }),
    );
    expect(corners[1]).toBe(corners[0]);
    expect(space.markLeft).toBe(space.textLeft);

    // Every card can ask about its item: the reply box under it sends the words to the
    // Supervisor with the chat mentioned, and the Supervisor opens on them.
    // Under the popup, its own surface: the Supervisor's avatar, the field and the send button, no
    // "About:" line. Nothing sits on the popup's top edge.
    const reply = card.getByRole("textbox", { name: "Ask Supervisor about this" });
    await expect(reply).toHaveAttribute("placeholder", "Ask Supervisor about this");
    await expect(card.locator("[data-needs-you-reply]")).not.toContainText("About:");
    await expect(card.locator("[data-needs-you-reply] [data-bot-mark]")).toBeVisible();
    await expect(card.locator("[data-bot-mark]")).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Send to Supervisor" })).toBeDisabled();
    await reply.fill("Which one fits the HUD?");
    await card.getByRole("button", { name: "Send to Supervisor" }).click();
    await expect(card).toHaveCount(0);
    const popup = page.locator("[data-supervisor-main]");
    await expect(popup).toBeVisible();
    await expect(popup.getByRole("log")).toContainText("Which one fits the HUD?");
    await expect(popup.getByRole("log")).toContainText("HUD polish");
    await overviewNav(page).click();
    await boardNeeds(page);
    // A failed card has nothing to answer: it tries again.
    await open("Release editor");
    await expect(
      card.locator("[data-overview-review-actions] button:not([data-needs-you-dismiss] button)"),
    ).toHaveText(["Try again"]);
    await page.keyboard.press("Escape");
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("each waiting item has a written explanation in place of the agent's message", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const bot = botName();
  const cleanup = await seedSupervisorWorkspaces(url, { bot, delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Needs you explanations", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const agent = (id: string) => control.agents.find((a) => a.id === id);
  const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
    const result = await control.requestAgent(operation, crypto.randomUUID());
    expect(result.outcome.status).toBe("ok");
  };
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // The question's chat said something of its own before it asked.
    await replies(page, url, (sessionId) =>
      sessionId === cleanup.ui ? "I lined up three palettes to compare." : undefined,
    );
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = await boardNeeds(page);
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    const loading = card.locator("[data-overview-review-explanation-loading]");
    const explanation = card.locator("[data-overview-review-explanation]");
    const open = async (chat: string) => {
      await needsYou
        .getByRole("button", { name: `Review ${chat}` })
        .click({ position: { x: 8, y: 6 } });
      await expect(card).toBeVisible();
    };
    // The dialog opens at once, with a loading line while the explanation is written, which then
    // takes the agent's message's place, after the title and whose it is, before the request.
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await open("Game QA");
    await expect(loading).toBeVisible();
    await expect(card.getByRole("button", { name: "Allow once" })).toBeVisible();
    await expect(explanation).toHaveText(/^It wants your OK before it goes on\./);
    await expect(loading).toHaveCount(0);
    await expect(card.locator("[data-overview-review-message]")).toHaveCount(0);
    const tops = await card.evaluate((el) =>
      ["h3", "[data-overview-review-explanation]", "[data-overview-review-actions]"].map(
        (selector) => el.querySelector(selector)?.getBoundingClientRect().top ?? -1,
      ),
    );
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    // Saved with the item: opened again, it shows at once.
    await page.keyboard.press("Escape");
    await open("Game QA");
    await expect(explanation).toBeVisible();
    await expect(loading).toHaveCount(0);
    await page.keyboard.press("Escape");
    // An item with words of its own shows them, without the generic sentences any item could have
    // ("It has a question for you. Once you answer, it carries on.").
    await run({ kind: "send", sessionId: cleanup.ui, text: "I have a question" });
    await open("HUD polish");
    await expect(card.locator("[data-overview-review-message]")).toHaveText(
      "I lined up three palettes to compare.",
    );
    await expect(loading).toHaveCount(0);
    await expect(explanation).toHaveCount(0);
    await expect(card).not.toContainText("It has a question for you");
    await expect(card).not.toContainText("carries on");
    await page.keyboard.press("Escape");
    // A failure has its explanation too.
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail now" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("failed");
    await open("Release editor");
    await expect(explanation).toHaveText(/^Its last turn stopped with an error\./);
    await page.keyboard.press("Escape");
    // A question whose explanation would only restate it has none, and nothing in its place:
    // the question is the title.
    await run({ kind: "send", sessionId: cleanup.notes, text: "A question EXPLAIN-SKIP" });
    await expect.poll(() => agent(cleanup.notes)?.pending[0]?.kind).toBe("questions");
    await open("Release editor");
    await expect(card.getByRole("heading", { level: 3 })).toBeVisible();
    await expect(loading).toHaveCount(0, { timeout: 10000 });
    await expect(explanation).toHaveCount(0);
    await expect(card.locator("[data-overview-review-message]")).toHaveCount(0);
    await page.keyboard.press("Escape");
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the review fits in the window without scrolling its answer controls", async ({ page }) => {
  const url = "ws://127.0.0.1:7429/ws";
  const bot = botName();
  const cleanup = await seedSupervisorWorkspaces(url, { bot, delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Overview card position", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    for (const [sessionId, text] of [
      [cleanup.notes, "Please approve the long command"],
      [cleanup.ui, "I have a question"],
      [cleanup.tests, "Please approve the described command"],
    ] as const) {
      const sent = await control.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
      await expect
        .poll(() => control.agents.find((agent) => agent.id === sessionId)?.status)
        .toBe("needs_input");
    }

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const dismiss = page.getByRole("button", { name: "Dismiss account connection" });
    if (await dismiss.isVisible()) await dismiss.click();
    const needs = await boardNeeds(page);
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    const short = needs.getByRole("button", { name: "Review Game QA" });
    const long = needs.getByRole("button", { name: "Review Release editor" });
    // On a row's model line, its last: its middle holds its answers, and the pinned group header
    // can cover its first line once it is scrolled to the list's edge.
    const press = async (trigger: typeof short) => {
      const box = await trigger.boundingBox();
      if (!box) throw new Error("Row has no box");
      await trigger.click({ position: { x: 30, y: box.height - 8 } });
    };
    // A dialog in its one place at the top of the main area, inside the window, no wider than the
    // card was.
    const geometry = async () => {
      const [box, window] = [await card.boundingBox(), page.viewportSize()];
      if (!box || !window) throw new Error("Missing review geometry");
      return [
        await inPlace(page, card),
        box.y >= 0 && box.y + box.height <= window.height,
        box.width <= 480,
      ];
    };

    await press(short);
    // Its title is the plain phrase for a command, never the command; that stays behind "Show
    // command".
    await expect(card.getByRole("heading")).toHaveText("Wants to run a command");
    await showRaw(card, "Show command");
    await expect(card.locator("pre")).toHaveText("pnpm test");
    await expect.poll(geometry).toEqual([true, true, true]);
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(short).toBeFocused();

    // At the smallest window the card still fits, with its answers in view.
    await page.setViewportSize({ width: 960, height: 600 });
    await press(long);
    await expect.poll(geometry).toEqual([true, true, true]);
    await expect(card.getByRole("button", { name: "Allow once" })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole("button", { name: "Decline" })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole("button", { name: "Send to Supervisor" })).toBeInViewport({
      ratio: 1,
    });
    await card.getByRole("button", { name: "Close review" }).click();
    await expect(card).toBeHidden();
    await expect(long).toBeFocused();

    // Shorter still, its message and request scroll inside, and its answers stay in view.
    await page.setViewportSize({ width: 1360, height: 420 });
    await press(long);
    await expect.poll(geometry).toEqual([true, true, true]);
    await expect(card.getByRole("button", { name: "Decline" })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();

    await press(long);
    await card.getByRole("button", { name: "Decline" }).click();
    // Answered, it gives way to the next item still waiting, or closes when none is left.
    await expect(long).toHaveCount(0);
    if (await card.count()) await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("Overview switches between List and Board, filters by workspace, and remembers both", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const filter = page.getByRole("button", { name: /^Workspaces shown:/ });
    const views = page.getByRole("tablist", { name: "Overview view" });
    // List first, every workspace in it.
    await expect(filter).toHaveText("In: All workspaces");
    await expect(views.getByRole("tab")).toHaveText(["List", "Board"]);
    await expect(views.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "true");
    // Its groups in their order, each with its count; Done folded, the rest open.
    const overview = list(page);
    await expect(overview.getByRole("region", { name: "Needs you" })).toContainText("Game QA");
    await expect(overview.getByRole("region", { name: "Working" })).toContainText("HUD polish");
    const ready = overview.getByRole("region", { name: "Ready for review" });
    await expect(ready).toContainText("Release editor");
    const order = ["Needs you", "Working", "Ready for review", "Done"];
    const titles = await overview
      .locator("section[aria-label]")
      .evaluateAll((sections) => sections.map((section) => section.getAttribute("aria-label")));
    expect(titles).toEqual(order.filter((title) => titles.includes(title)));
    await expect(ready.getByRole("button", { name: "Ready for review" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    // The last row is never under the Supervisor's button: the list leaves room at its end.
    expect(
      await overview.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom)),
    ).toBeGreaterThanOrEqual(88);

    // One workspace: the newest Release Notes, which holds Release editor alone.
    await filter.click();
    await page.getByRole("menuitemradio", { name: "Release Notes" }).last().click();
    await expect(filter).toHaveText("In: Release Notes");
    await expect(overview).toContainText("Release editor");
    await expect(overview).not.toContainText("Game QA");
    await expect(overview).not.toContainText("HUD polish");

    // Board: the same groups as columns, the same filter.
    await views.getByRole("tab", { name: "Board" }).click();
    const board = page.locator("[data-board]");
    await expect(board.locator("[data-board-column]")).toHaveCount(4);
    expect(
      await board
        .locator("[data-board-column]")
        .evaluateAll((columns) =>
          columns.map((column) => column.getAttribute("data-board-column")),
        ),
    ).toEqual(order);
    await expect(board.locator("[data-board-card]", { hasText: "Release editor" })).toHaveCount(1);
    await expect(board.locator("[data-board-card]", { hasText: "Game QA" })).toHaveCount(0);
    // Empty groups' headers say so: no spinner for Working, its label where it stands at 1; Needs
    // you's dot muted.
    await expect(board.locator('[data-board-column="Working"] [data-board-card]')).toHaveCount(0);
    await expect(board.locator('[data-board-column="Needs you"] [data-board-card]')).toHaveCount(0);
    await expect
      .poll(() => headerMarks(page))
      .toMatchObject({
        spinner: false,
        spinning: null,
        dotMuted: true,
      });
    const empty = await headerMarks(page);
    expect(empty.dotClass).toContain("bg-muted-foreground");
    for (const padding of await board
      .locator("[data-board-column]")
      .evaluateAll((columns) =>
        columns.map((el) => parseFloat(getComputedStyle(el).paddingBottom)),
      ))
      expect(padding).toBeGreaterThanOrEqual(72);

    // Both kept on this device.
    await page.reload();
    await expect(views.getByRole("tab", { name: "Board" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(filter).toHaveText("In: Release Notes");
    await filter.click();
    await page.getByRole("menuitemradio", { name: "All workspaces" }).click();
    await expect(board.locator("[data-board-card]", { hasText: "Game QA" })).toHaveCount(1);
    // With a chat in each, Working's spinner turns and Needs you's dot is yellow.
    await expect(board.locator("[data-board-card]", { hasText: "HUD polish" })).toHaveCount(1);
    await expect
      .poll(() => headerMarks(page))
      .toMatchObject({
        spinner: true,
        spinning: true,
        dotMuted: false,
      });
    const active = await headerMarks(page);
    expect(active.dotClass).toContain("bg-warning");
    // The mark's slot is kept at 0: Working's label starts at the same x either way.
    expect(active.label).toBeDefined();
    expect(active.label).toBe(empty.label);
    await views.getByRole("tab", { name: "List" }).click();
    await expect(overview).toBeVisible();
  } finally {
    await cleanup();
  }
});

test("Overview's toolbar holds still between List and Board, which start at one edge", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const filter = page.getByRole("button", { name: /^Workspaces shown:/ });
    const views = page.getByRole("tablist", { name: "Overview view" });
    const toolbar = page.locator("[data-overview-toolbar]");
    const where = async () => [
      await filter.boundingBox(),
      await views.boundingBox(),
      await page.getByRole("heading", { level: 1, name: "Overview" }).boundingBox(),
    ];
    await views.getByRole("tab", { name: "List" }).click();
    await expect(list(page)).toBeVisible();
    const inList = await where();
    // The filter at the page's left padding, the switch at the right end of the same row.
    const [bar, box] = [await toolbar.boundingBox(), inList[1]];
    expect(bar && box && Math.abs(bar.x + bar.width - (box.x + box.width))).toBeLessThan(1);
    expect(bar && inList[0] && Math.abs(bar.x - inList[0].x)).toBeLessThan(1);
    const rowLeft = (await list(page).locator("section").first().boundingBox())?.x;
    for (let turn = 0; turn < 3; turn++) {
      await views.getByRole("tab", { name: "Board" }).click();
      await expect(page.locator("[data-board-column]").first()).toBeVisible();
      expect(await where()).toEqual(inList);
      await views.getByRole("tab", { name: "List" }).click();
      await expect(list(page)).toBeVisible();
      expect(await where()).toEqual(inList);
    }
    await views.getByRole("tab", { name: "Board" }).click();
    const columnLeft = (await page.locator("[data-board-column]").first().boundingBox())?.x;
    expect(Math.abs((rowLeft ?? 0) - (columnLeft ?? -10))).toBeLessThan(1);
    // Every card that is not Done shows asking (the avatar and "Ask") at rest, at its top right,
    // above its answers; hovered, nothing moves. Column headers are the mark, name and count,
    // never folded.
    await page.mouse.move(0, 0);
    for (const card of await page.locator("[data-board-card]").all()) {
      const at = () =>
        card.evaluate((li) => {
          const ask = [...li.querySelectorAll("button")].find(
            (button) => button.getAttribute("aria-label") === "Ask Supervisor",
          );
          const box = ask?.getBoundingClientRect();
          const content = li.querySelector(":scope > div.relative");
          const inner = content?.getBoundingClientRect();
          const answers = [...li.querySelectorAll("[data-overview-answers] button")].map((b) =>
            b.getBoundingClientRect(),
          );
          return {
            opacity: ask ? getComputedStyle(ask).opacity : "",
            right: Math.round(box?.right ?? 0),
            end: Math.round(
              (inner?.right ?? -1) - parseFloat(getComputedStyle(content as Element).paddingRight),
            ),
            bottom: Math.round(box?.bottom ?? 0),
            answersTop: Math.round(Math.min(9999, ...answers.map((b) => b.top))),
          };
        });
      if ((await card.getAttribute("data-board-done")) !== null) continue;
      const rest = await at();
      expect(rest).toMatchObject({ opacity: "1", right: rest.end });
      expect(rest.bottom).toBeLessThanOrEqual(rest.answersTop);
      await card.hover({ position: { x: 4, y: 4 } });
      expect(await at()).toEqual(rest);
      await page.mouse.move(0, 0);
    }
    await expect(page.locator("[data-board-column] h2 button")).toHaveCount(0);
    // From 1000px wide up the columns share the width and the Board never scrolls sideways.
    const board = page.locator("[data-board]");
    await page.setViewportSize({ width: 1000, height: 700 });
    await expect
      .poll(() => board.evaluate((el) => el.scrollWidth > el.clientWidth + 1))
      .toBe(false);
    // Short of room, the columns keep their least width and the Board scrolls sideways.
    await page.setViewportSize({ width: 800, height: 700 });
    await expect.poll(() => board.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(true);
    for (const column of await page.locator("[data-board-column]").all())
      expect((await column.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(159);
    // The List's rows stay one line where their words fit; longer ones wrap before any cut.
    await views.getByRole("tab", { name: "List" }).click();
    // Headers 36px tall, rows 44px, each mark under the header's.
    const headers = list(page).locator("section > div:first-child");
    for (const header of await headers.all())
      expect(Math.round((await header.boundingBox())?.height ?? 0)).toBe(36);
    await page.mouse.move(0, 0);
    const askRights = new Set<number>();
    for (const section of await list(page).locator("section").all()) {
      const band = await section.locator("> div").first().boundingBox();
      const toggle = section.locator("h2 button");
      const headerMark = await toggle.locator("> span").first().boundingBox();
      const label = await toggle.locator("> span").nth(1).boundingBox();
      // Nothing left of the mark: the chevron comes after the count.
      const count = await toggle.locator("> span").nth(2).boundingBox();
      const chevron = await toggle.locator("> svg").boundingBox();
      expect((chevron?.x ?? 0) >= (count?.x ?? 0) + (count?.width ?? 0)).toBe(true);
      expect(Math.round((headerMark?.x ?? 0) - (band?.x ?? 0))).toBeGreaterThan(0);
      for (const row of await section.locator('[data-overview-card="row"]').all()) {
        const box = await row.boundingBox();
        expect(Math.round(box?.height ?? 0)).toBe(44);
        // Every row, in any group, shows asking at rest: its icon alone, in a button 28px tall,
        // the answers' size, last before the age, 12px from it, one column down the List.
        const ask = await row.evaluate((li) => {
          const asks = [...li.querySelectorAll("button")].filter(
            (b) =>
              b.getAttribute("aria-label") === "Ask Supervisor" &&
              getComputedStyle(b).display !== "none",
          );
          const box = asks[0]?.getBoundingClientRect();
          // The next column after asking: the age.
          const age = [...li.querySelectorAll("[data-overview-age]")]
            .find((el) => getComputedStyle(el).display !== "none")
            ?.getBoundingClientRect();
          return {
            names: asks.map((b) => b.getAttribute("aria-label") ?? "words"),
            opacity: asks[0] ? getComputedStyle(asks[0]).opacity : "",
            height: Math.round(box?.height ?? 0),
            answers: !!li.querySelector("[data-overview-answers]"),
            right: Math.round(box?.right ?? 0),
            toAge: Math.round((age?.left ?? 0) - (box?.right ?? 0)),
          };
        });
        expect(ask).toMatchObject({
          names: ["Ask Supervisor"],
          opacity: "1",
          height: 28,
          toAge: 12,
        });
        askRights.add(ask.right);
        // The row's mark under the header's, its "Workspace / Chat" under the header's label,
        // and the band, the row and the header spanning the same edges.
        const mark = await row.locator("span[aria-hidden]").first().boundingBox();
        expect(Math.abs((mark?.x ?? 0) - (headerMark?.x ?? -10))).toBeLessThan(1);
        const name = await row.locator("h3").boundingBox();
        expect(Math.abs((name?.x ?? 0) - (label?.x ?? -10))).toBeLessThan(1);
        expect(Math.abs((box?.x ?? 0) - (band?.x ?? -10))).toBeLessThan(1);
        expect(Math.abs((box?.width ?? 0) - (band?.width ?? -10))).toBeLessThan(1);
        // As far from the left edge to the mark as from the age to the right edge.
        const age = await row.locator("[data-overview-age]").boundingBox();
        const left = (mark?.x ?? 0) - (box?.x ?? 0);
        const right = (box?.x ?? 0) + (box?.width ?? 0) - ((age?.x ?? 0) + (age?.width ?? 0));
        expect(Math.abs(left - right)).toBeLessThan(1);
        expect(Math.abs((headerMark?.x ?? 0) - (band?.x ?? 0) - left)).toBeLessThan(1);
      }
    }
    // Every row's asking, in every group, ends at one x.
    expect(askRights.size).toBe(1);
    // Two text sizes only, on the List and on the Board: the body size and the small one. The
    // Needs you count keeps the sidebar's yellow pill as it is.
    const sizes = (root: Locator) =>
      root.evaluate((el) => [
        ...new Set(
          [...el.querySelectorAll("*")]
            .filter(
              (node) =>
                !node.closest("[data-needs-you-count]") &&
                [...node.childNodes].some(
                  (child) => child.nodeType === 3 && !!child.textContent?.trim(),
                ),
            )
            .map((node) => getComputedStyle(node).fontSize),
        ),
      ]);
    expect((await sizes(list(page))).sort()).toEqual(["12px", "13px"]);
    await views.getByRole("tab", { name: "Board" }).click();
    expect((await sizes(page.locator("[data-board]"))).sort()).toEqual(["12px", "13px"]);
    await views.getByRole("tab", { name: "List" }).click();
    await page.setViewportSize({ width: 1280, height: 800 });
  } finally {
    await cleanup();
  }
});

test("finished work names the files it changed just before its age, and nothing else does", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, {
    delegate: false,
    workspaceSuffix: "Files",
    names: { notes: "Edited notes" },
  });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "overview-files", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // A turn that edits one file, then finishes: Ready for review.
    await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "Tidy the notes rich" },
      crypto.randomUUID(),
    );
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status, { timeout: 30_000 })
      .not.toBe("working");
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const views = page.getByRole("tablist", { name: "Overview view" });
    await views.getByRole("tab", { name: "List" }).click();
    const row = list(page)
      .getByRole("region", { name: "Ready for review" })
      .locator('[data-overview-card="row"]')
      .filter({ hasText: "Edited notes" });
    const files = row.locator("[data-overview-files]");
    await expect(files).toHaveText("1 file changed");
    // Just before the age, which keeps its slot at the row's end.
    const [count, age] = [
      await files.boundingBox(),
      await row.locator("[data-overview-age]").boundingBox(),
    ];
    expect(count && age && count.x + count.width).toBeLessThanOrEqual(age?.x ?? 0);
    // Work still under way or waiting on the person says nothing of files.
    for (const group of ["Needs you", "Working"])
      await expect(
        list(page).getByRole("region", { name: group }).locator("[data-overview-files]"),
      ).toHaveCount(0);
    // The Board's card says it under its sentence, above its footer.
    await views.getByRole("tab", { name: "Board" }).click();
    const card = page
      .locator('[data-board-column="Ready for review"] [data-board-card]')
      .filter({ hasText: "Edited notes" });
    await expect(card.locator("[data-overview-files]")).toHaveText("1 file changed");
    // "1 file changed" between the sentence's strip and the footer, which ends with the age.
    const footer = await card.evaluate((li) => {
      const files = li.querySelector("[data-overview-files]")?.getBoundingClientRect();
      const strip = li.querySelector("[data-overview-sentence-strip]")?.getBoundingClientRect();
      const footer = li.querySelector(":scope > div.relative > div:last-child");
      return {
        below: (files?.top ?? 0) >= (strip?.bottom ?? 1),
        above: (files?.bottom ?? 1) <= (footer?.getBoundingClientRect().top ?? 0),
        age: footer?.lastElementChild?.textContent?.trim() ?? "",
      };
    });
    expect(footer.below).toBe(true);
    expect(footer.above).toBe(true);
    expect(footer.age).toMatch(/^(?:now|\d+[mhd])$/);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("a Needs you row in the List opens the same Needs you dialog as a Board card", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const url = "ws://127.0.0.1:7429/ws";
  const bot = botName();
  const cleanup = await seedSupervisorWorkspaces(url, { bot, delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Needs you expand", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const agent = (id: string) => control.agents.find((a) => a.id === id);
  const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
    const result = await control.requestAgent(operation, crypto.randomUUID());
    expect(result.outcome.status).toBe("ok");
  };
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await expect.poll(() => agent(cleanup.tests)?.status).toBe("needs_input");
    await run({ kind: "send", sessionId: cleanup.notes, text: "Please approve the long command" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("needs_input");
    await run({ kind: "send", sessionId: cleanup.ui, text: "I have a question" });
    await expect.poll(() => agent(cleanup.ui)?.status).toBe("needs_input");

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = list(page).getByRole("region", { name: "Needs you" });
    const row = (chat: string) =>
      needsYou.locator("[data-overview-needs-row]").filter({
        has: page.getByRole("button", { name: `Review ${chat}` }),
      });
    const toggle = (chat: string) => row(chat).getByRole("button", { name: `Review ${chat}` });
    const qa = row("Game QA");
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const visibleButtons = (name: string) =>
      qa.getByRole("button", { name, exact: true }).filter({ visible: true });

    // Collapsed: one line, its answers on it.
    await expect(toggle("Game QA")).toHaveAttribute("aria-expanded", "false");
    await expect(visibleButtons("Allow once")).toHaveCount(1);
    // Where each answer sits on the row's own line, wherever the row is in the list.
    const answerBoxes = async () => {
      const line = await toggle("Game QA").boundingBox();
      return Promise.all(
        ["Allow once", "Decline"].map(async (name) => {
          const box = await visibleButtons(name).boundingBox();
          return box && line && [Math.round(box.x - line.x), Math.round(box.y - line.y)];
        }),
      );
    };
    const before = await answerBoxes();
    // How much of it shows, its own opacity and its parents' together.
    const shown = (control: Locator) =>
      control.evaluate((el) => {
        let opacity = 1;
        for (let node: Element | null = el; node; node = node.parentElement)
          opacity *= Number(getComputedStyle(node).opacity);
        return opacity;
      });
    // At rest a shut row shows its answers, then asking, at the right, 12px before its age.
    await page.mouse.move(0, 0);
    for (const name of ["Allow once", "Decline", "Ask Supervisor"])
      await expect.poll(() => shown(visibleButtons(name))).toBe(1);
    const restAskBox = await visibleButtons("Ask Supervisor").boundingBox();
    const ageLeft = await qa.evaluate(
      (li) =>
        [...li.querySelectorAll("[data-overview-age]")]
          .find((el) => getComputedStyle(el).display !== "none")
          ?.getBoundingClientRect().left ?? 0,
    );
    expect(Math.round(ageLeft - (restAskBox?.x ?? 0) - (restAskBox?.width ?? 0))).toBe(12);
    // Hovered, the row takes the hover surface; asking and the answers stay put.
    const surface = (li: typeof qa) => li.evaluate((el) => getComputedStyle(el).backgroundColor);
    const rest = await surface(qa);
    await toggle("Game QA").hover({ position: { x: 8, y: 6 } });
    for (const name of ["Ask Supervisor", "Allow once", "Decline"])
      await expect.poll(() => shown(visibleButtons(name))).toBe(1);
    expect(await surface(qa)).not.toBe(rest);
    expect(await answerBoxes()).toEqual(before);
    await page.mouse.move(0, 0);
    await expect.poll(() => shown(visibleButtons("Ask Supervisor"))).toBe(1);
    // Tab goes from the row to its name, asking, then the answers.
    await toggle("Release editor").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(toggle("Release editor")).toBeFocused();
    await toggle("Game QA").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(toggle("Game QA")).toBeFocused();
    await expect.poll(() => shown(visibleButtons("Ask Supervisor"))).toBe(1);
    for (const [role, name] of [
      ["button", "Allow once"],
      ["button", "Decline"],
      ["button", "Ask Supervisor"],
    ] as const) {
      await page.keyboard.press("Tab");
      await expect(qa.getByRole(role, { name, exact: true })).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(qa.locator(":focus")).toHaveCount(0);

    // A click on the row, away from its buttons, opens the Needs you dialog on it: the row does
    // not expand in place.
    await toggle("Game QA").click({ position: { x: 8, y: 6 } });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("status")).toHaveText(/^Needs you \d of 3$/);
    await expect(dialog.getByRole("heading")).toHaveText("Wants to run a command");
    await expect(qa.locator("[data-overview-review-explanation]")).toHaveCount(0);
    // The explanation; the command only on request, from the header's menu.
    await expect(dialog.locator("[data-overview-review-explanation]")).toHaveText(
      /^It wants your OK before it goes on\./,
    );
    await expect(dialog.locator("[data-overview-review-details] pre")).toHaveCount(0);
    await showRaw(dialog, "Show command");
    await expect(dialog.locator("[data-overview-review-details] pre")).toHaveText("pnpm test");
    // The chat's name links it, with how long it has waited, on one line; the composer under it
    // asks about this item.
    await expect(dialog.getByRole("link", { name: "Game QA", exact: true })).toBeVisible();
    await expect(dialog.locator("[data-overview-review-waited]")).toHaveText(/^Waiting /);
    await expect(
      dialog.getByRole("textbox", { name: "Ask Supervisor about this" }),
    ).toHaveAttribute("placeholder", "Ask Supervisor about this");
    // Escape closes it and gives the row its focus back; the row stayed one line.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(toggle("Game QA")).toBeFocused();
    expect(await answerBoxes()).toEqual(before);

    // From the keyboard, Enter opens it too.
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");

    // A question with one choice offers it on its line ("Blue"); its row opens the dialog, whose
    // choices are full-width rows.
    const hud = row("HUD polish");
    await expect(hud.getByRole("button", { name: "Blue", exact: true })).toBeVisible();
    await toggle("HUD polish").click({ position: { x: 8, y: 6 } });
    await expect(dialog.getByRole("radio").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Answered on its line, the item leaves Needs you as it always has, with no dialog.
    await visibleButtons("Decline").click();
    await expect(qa).toHaveCount(0);
    await expect(dialog).toHaveCount(0);

    // The Board's card opens the same dialog.
    const column = await boardNeeds(page);
    await column
      .getByRole("button", { name: "Review Release editor" })
      .click({ position: { x: 8, y: 6 } });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-needs-you-reply]")).toBeVisible();
    // Its chat's name opens the chat.
    await dialog.getByRole("link", { name: "Release editor", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("log").first()).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("List answers sit in a right-hand column 12px before the age, rows are 44px with a full-width hover band, a question's Answer opens it, and a long sentence gives way", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { bot: botName(), delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "List answers", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const agent = (id: string) => control.agents.find((a) => a.id === id);
  const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
    const result = await control.requestAgent(operation, crypto.randomUUID());
    expect(result.outcome.status).toBe("ok");
  };
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await expect.poll(() => agent(cleanup.tests)?.status).toBe("needs_input");
    await run({ kind: "send", sessionId: cleanup.ui, text: "I have a question" });
    await expect.poll(() => agent(cleanup.ui)?.status).toBe("needs_input");
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = list(page).getByRole("region", { name: "Needs you" });
    const row = (chat: string) =>
      needsYou.locator("[data-overview-needs-row]").filter({
        has: page.getByRole("button", { name: `Review ${chat}` }),
      });
    await page.mouse.move(0, 0);
    // Every Needs you row shows its answers at rest, at the right.
    for (const [chat, first] of [
      ["Game QA", "Allow once"],
      ["HUD polish", "Blue"],
    ] as const) {
      const button = row(chat).getByRole("button", { name: first, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveCSS("opacity", "1");
      await expect(button).toHaveAttribute("data-variant", "outline");
    }
    // Where everything on a row's line sits: its last answer's right edge 12px left of its age, the
    // same on every row; one answer or two.
    const layoutOf = (line: Locator) =>
      line.evaluate((li) => {
        const box = (el: Element | null | undefined) =>
          el?.getBoundingClientRect() ?? new DOMRect();
        const answers = [...li.querySelectorAll("[data-overview-answers] button")];
        // The one Ask Supervisor that shows: its words, or on a narrow List its icon alone.
        const ask = [...li.querySelectorAll("button")].find(
          (b) =>
            b.getAttribute("aria-label") === "Ask Supervisor" &&
            getComputedStyle(b).display !== "none",
        );
        return {
          lastRight: Math.round(box(answers.at(-1)).right),
          answers: answers.map((b) => Math.round(box(b).left)),
          ageLeft: Math.round(
            box(
              [...li.querySelectorAll("[data-overview-age]")].find(
                (el) => getComputedStyle(el).display !== "none",
              ),
            ).left,
          ),
          sentence: [box(li.querySelector("[data-overview-sentence]"))].map((r) => [
            Math.round(r.left),
            Math.round(r.right),
          ])[0],
          name: Math.round(box(li.querySelector("h3")).right),
          ask: ask ? [Math.round(box(ask).left), Math.round(box(ask).right)] : null,
          height: Math.round(box(li).height),
        };
      });
    const rows = needsYou.locator("[data-overview-needs-row]");
    const edges = new Set<number>();
    for (const line of await rows.all()) {
      const at = await layoutOf(line);
      expect(at.height).toBe(44);
      // Asking ends 12px before the age; the answers end just left of it.
      expect(at.ageLeft - (at.ask?.[1] ?? 0)).toBe(12);
      expect(at.sentence?.[1] ?? 0).toBeLessThanOrEqual(at.answers[0] ?? 0);
      expect(at.lastRight).toBeLessThanOrEqual(at.ask?.[0] ?? 0);
      edges.add(at.ask?.[1] ?? 0);
    }
    expect(edges.size).toBe(1);
    // Hovered, the row's band spans the list's width and differs from rest; asking shows in its
    // kept room, and nothing on the line moves.
    const qaRow = row("Game QA");
    const restAt = await layoutOf(qaRow);
    const band = () =>
      qaRow.evaluate((li) => ({
        color: getComputedStyle(li).backgroundColor,
        left: Math.round(li.getBoundingClientRect().left),
        right: Math.round(li.getBoundingClientRect().right),
      }));
    const restBand = await band();
    // Without the fade, so what shows is read at once.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await qaRow.getByRole("button", { name: "Review Game QA" }).hover({ position: { x: 8, y: 6 } });
    await expect(qaRow.getByRole("button", { name: "Ask Supervisor" })).toHaveCSS("opacity", "1");
    const hoverBand = await band();
    expect(hoverBand.color).not.toBe(restBand.color);
    const listBox = await needsYou.locator("ul").first().boundingBox();
    expect(hoverBand.left).toBe(Math.round(listBox?.x ?? -1));
    expect(hoverBand.right).toBe(Math.round((listBox?.x ?? 0) + (listBox?.width ?? 0)));
    expect(await layoutOf(qaRow)).toEqual(restAt);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // Keyboard focus: the same band, with the focus ring.
    await page.mouse.move(0, 0);
    await qaRow.getByRole("button", { name: "Review Game QA" }).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect((await band()).color).toBe(hoverBand.color);
    await expect(qaRow.getByRole("button", { name: "Review Game QA" })).not.toHaveCSS(
      "box-shadow",
      "none",
    );
    // A click opens the Needs you dialog; the line keeps its 44px and its answers where they were.
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await qaRow.getByRole("button", { name: "Review Game QA" }).click({ position: { x: 8, y: 6 } });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(
      Math.round(
        (await qaRow.getByRole("button", { name: "Review Game QA" }).boundingBox())?.height ?? 0,
      ),
    ).toBe(44);
    expect((await layoutOf(qaRow)).answers).toEqual(restAt.answers);
    expect((await layoutOf(qaRow)).lastRight).toBe(restAt.lastRight);
    await page.mouse.move(0, 0);
    // A question's row opens the dialog on its choices; its own choice stays on its line.
    const hud = row("HUD polish");
    await hud
      .getByRole("button", { name: "Review HUD polish" })
      .click({ position: { x: 8, y: 6 } });
    await expect(dialog.getByRole("button", { name: "Confirm" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hud.getByRole("button", { name: "Blue", exact: true })).toBeVisible();
    // Where its choices would not all fit on the line, "Answer" opens the dialog instead; they are
    // never cut and never widen the row. With room again, they come back.
    await hud.evaluate((el) => ((el as HTMLElement).style.width = "260px"));
    await expect(hud.getByRole("button", { name: "Answer", exact: true })).toBeVisible();
    await expect(hud.getByRole("button", { name: "Blue", exact: true })).toHaveCount(0);
    await hud.getByRole("button", { name: "Answer", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Confirm" })).toBeVisible();
    await page.keyboard.press("Escape");
    await hud.evaluate((el) => ((el as HTMLElement).style.width = ""));
    await expect(hud.getByRole("button", { name: "Blue", exact: true })).toBeVisible();

    // Narrow, nothing is cut sideways, and the answers still fit before the next column.
    await page.setViewportSize({ width: 860, height: 800 });
    const qa = row("Game QA");
    await expect(qa.locator("[data-overview-sentence]")).toBeVisible();
    const lineBox = await qa.getByRole("button", { name: "Review Game QA" }).boundingBox();
    for (const name of ["Allow once", "Decline"]) {
      const box = await qa.getByRole("button", { name, exact: true }).boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        (lineBox?.x ?? 0) + (lineBox?.width ?? 0),
      );
    }

    // Narrower still: the sentence keeps about twelve characters, the answers and asking end
    // before the age, and the chat's name is never cut sideways: the workspace before it gives
    // way first.
    const measure = () =>
      qa.evaluate((li) => {
        const box = (el: Element | null | undefined) =>
          el?.getBoundingClientRect() ?? new DOMRect();
        const cut = (el: Element | null | undefined) => !!el && el.scrollWidth > el.clientWidth + 1;
        const sentence = li.querySelector("[data-overview-sentence]");
        const probe = document.createElement("span");
        probe.style.cssText = "position:absolute;visibility:hidden;width:12ch";
        sentence?.append(probe);
        const twelve = box(probe).width;
        probe.remove();
        const answers = li.querySelector("[data-overview-answers]");
        const next = [...li.querySelectorAll("[data-overview-age]")].find(
          (el) => getComputedStyle(el).display !== "none",
        );
        const ask = li.querySelector('button[aria-label="Ask Supervisor"]');
        return {
          askLeft: box(ask).left,
          askRight: box(ask).right,
          nextLeft: box(next).left,
          twelve,
          sentence: box(sentence).width,
          sentenceRight: box(sentence).right,
          answersLeft: box(answers).left,
          answersRight: box(answers).right,
          lineRight: box(li).right,
          cut: [...li.querySelectorAll("h3, h3 > :last-child")].some(cut),
        };
      });
    // A chat waiting in the other workspace too, so each row names its own.
    await run({ kind: "send", sessionId: cleanup.notes, text: "Please approve the push" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("needs_input");
    let anyCut = false;
    for (const width of [1100, 1000, 960, 900, 860]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(qa.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
      const m = await measure();
      expect(m.sentence).toBeGreaterThanOrEqual(m.twelve - 1);
      expect(m.answersLeft).toBeGreaterThan(m.sentenceRight);
      expect(Math.round(m.nextLeft - m.askRight)).toBeGreaterThanOrEqual(10);
      expect(m.answersRight).toBeLessThanOrEqual(m.askLeft);
      expect(m.askRight).toBeLessThanOrEqual(m.lineRight + 0.5);
      anyCut ||= m.cut;
    }
    expect(anyCut).toBe(false);

    // At any List width, shut or open, asking is named "Ask Supervisor" by its label
    // and tooltip, always shown beside the answers. The whole line fits down to a 560px List:
    // nothing on it runs past the row's edge or moves as the row is hovered or opened.
    const listEl = list(page);
    const listWidth = () =>
      listEl.evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          el.getBoundingClientRect().width -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight)
        );
      });
    // The window that gives the List a width, beside whatever stands at its left.
    const listAt = async (width: number) => {
      const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
      await page.setViewportSize({
        width: Math.round(viewport.width + width - (await listWidth())),
        height: 800,
      });
      await expect.poll(async () => Math.abs((await listWidth()) - width)).toBeLessThan(1);
    };
    const line = () =>
      qa.evaluate((li) => {
        const body = li.querySelector(":scope > div.relative");
        const edge = li.getBoundingClientRect().right;
        const parts = [...(body?.querySelectorAll("*") ?? [])].filter(
          (el) => getComputedStyle(el).display !== "none",
        );
        const shown = (b: Element) => getComputedStyle(b).display !== "none";
        const buttons = [...(body?.querySelectorAll("button") ?? [])];
        // "Ask" after the avatar, where the List has room for it: a shown span reading it.
        const words = buttons.find((b) =>
          [...b.querySelectorAll("span")].some((span) => span.textContent === "Ask" && shown(span)),
        );
        const icon = buttons.find(
          (b) => b.getAttribute("aria-label") === "Ask Supervisor" && shown(b),
        );
        return {
          overflow: Math.max(...parts.map((el) => el.getBoundingClientRect().right)) - edge,
          scrolls: !!body && body.scrollWidth > body.clientWidth,
          words: !!words,
          icon: icon ? Math.round(icon.getBoundingClientRect().width) : null,
          iconHeight: icon ? Math.round(icon.getBoundingClientRect().height) : null,
          ...(() => {
            const answers = [...li.querySelectorAll("[data-overview-answers] button")].map((b) =>
              b.getBoundingClientRect(),
            );
            const [first, second] = answers;
            const at = icon?.getBoundingClientRect();
            return {
              answerHeight: Math.round(first?.height ?? -1),
              answerGap: Math.round(((second?.left ?? 0) - (first?.right ?? 0)) * 10) / 10,
              // From the last answer to asking.
              gap: Math.round(((at?.left ?? 0) - (answers.at(-1)?.right ?? 0)) * 10) / 10,
            };
          })(),
          count: buttons.filter((b) => b.getAttribute("aria-label") === "Ask Supervisor").length,
          opacity: getComputedStyle(words ?? icon ?? li).opacity,
          // A ghost button: no edge and no fill at rest, in the muted text colour.
          variant: icon?.getAttribute("data-variant") ?? null,
          fill: icon ? getComputedStyle(icon).backgroundColor : null,
          edge: icon ? getComputedStyle(icon).borderColor : null,
        };
      });
    const review = qa.getByRole("button", { name: "Review Game QA" });
    const askButton = qa.getByRole("button", { name: "Ask Supervisor" });
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    // Asking mentions the chat; nothing is sent.
    const asks = async () => {
      await askButton.hover();
      await expect(page.getByRole("tooltip")).toHaveText("Ask Supervisor");
      await askButton.click();
      await expect(composer).toBeFocused();
      await expect(composer).toHaveValue("@Game QA ");
      await composer.fill("");
      await overviewNav(page).click();
    };
    // A ghost button as tall as the answers, the only Ask on the line, at full strength, set apart
    // from the last answer by more than the answers keep between them, so it never reads as one
    // more: the avatar and "Ask" where the List is 768px wide or more, else the avatar alone in a
    // square.
    const asking = (at: Awaited<ReturnType<typeof line>>, words: boolean) => {
      expect(at.words).toBe(words);
      if (!words) expect(at.icon).toBe(at.answerHeight);
      expect(at.iconHeight).toBe(at.answerHeight);
      expect(at.gap).toBeGreaterThanOrEqual(at.answerGap + (words ? 9 : 3));
      expect(at.variant).toBe("ghost");
      expect(at.opacity).toBe("1");
      expect(at.count).toBe(1);
      expect(at.overflow).toBeLessThanOrEqual(0.5);
      expect(at.scrolls).toBe(false);
    };
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [1200, 840, 700, 560]) {
      await listAt(width);
      await page.mouse.move(0, 0);
      const words = width >= 768;
      asking(await line(), words);
      const quiet = await line();
      expect([quiet.fill, quiet.edge]).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
      const restAt = await layoutOf(qa);
      await review.hover({ position: { x: 8, y: 6 } });
      asking(await line(), words);
      expect(await layoutOf(qa)).toEqual(restAt);
      await expect(askButton).toHaveCount(1);
      await expect(askButton).toHaveAccessibleName("Ask Supervisor");
      await asks();
      await page.mouse.move(0, 0);
      // A click opens the dialog; closed again, the line holds still.
      await review.click({ position: { x: 8, y: 6 } });
      await expect(page.getByRole("dialog", { name: "Review Needs you item" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Review Needs you item" })).toHaveCount(0);
      await page.mouse.move(0, 0);
      asking(await line(), words);
      expect(await layoutOf(qa)).toEqual(restAt);
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("every Needs you item offers its next step as a button, with commands and changes kept closed", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "next action", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const agent = (id: string) => control.agents.find((a) => a.id === id);
  const send = async (sessionId: string, text: string) => {
    const sent = await control.requestAgent({ kind: "send", sessionId, text }, crypto.randomUUID());
    expect(sent.outcome.status).toBe("ok");
    await expect.poll(() => agent(sessionId)?.status, { timeout: 20_000 }).toBe("needs_input");
  };
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await send(cleanup.tests, "Please approve the test command");
    await send(cleanup.notes, "Please approve the haiku edit");
    await send(cleanup.ui, "I have a question");
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = list(page).getByRole("region", { name: "Needs you" });
    const row = (chat: string) =>
      needsYou.locator("[data-overview-needs-row]").filter({
        has: page.getByRole("button", { name: `Review ${chat}` }),
      });
    // A command approval and a file edit: Allow once and Decline on their rows.
    for (const chat of ["Game QA", "Release editor"]) {
      await expect(row(chat).getByRole("button", { name: "Allow once" })).toBeVisible();
      await expect(row(chat).getByRole("button", { name: "Decline" })).toBeVisible();
    }
    // Opened, the raw command and the change stay closed, behind controls named for them.
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await row("Game QA")
      .getByRole("button", { name: "Review Game QA" })
      .click({
        position: { x: 8, y: 6 },
      });
    await expect(dialog.locator("pre")).toHaveCount(0);
    await dialog.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Show command" })).toBeVisible();
    // The chat's name under the title opens the chat, so the menu does not.
    await expect(page.getByRole("menuitem", { name: "Open chat" })).toHaveCount(0);
    // The first Escape closes the menu, the next the dialog.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await row("Release editor")
      .getByRole("button", { name: "Review Release editor" })
      .click({ position: { x: 8, y: 6 } });
    await expect(dialog).not.toContainText("night arrives sooner");
    await dialog.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Show changes" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Open chat" })).toHaveCount(0);
    // A question with choices: its choice answers it from the row, the chat never opened.
    // The first Escape closes the menu, the next the dialog.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await row("HUD polish").getByRole("button", { name: "Blue", exact: true }).click();
    await expect.poll(() => agent(cleanup.ui)?.pending.length ?? 0).toBe(0);
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    // A question in the person's own words: "Answer" opens the Needs you dialog, not the chat.
    await send(cleanup.ui, "primitive-form");
    const answer = row("HUD polish").getByRole("button", { name: "Answer", exact: true });
    await expect(answer).toBeVisible();
    await answer.click();
    await expect(dialog.getByRole("textbox").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the Needs you dialog drops into its place from Overview and slides between items, but not under Reduce Motion", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "dialog motion", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    for (const [sessionId, text] of [
      [cleanup.tests, "Please approve the test command"],
      [cleanup.ui, "I have a question"],
    ] as const) {
      const sent = await control.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
      await expect
        .poll(() => control.agents.find((agent) => agent.id === sessionId)?.status)
        .toBe("needs_input");
    }
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const step = dialog.locator("[data-overview-review-step]");
    const animation = () => step.evaluate((el) => getComputedStyle(el).animationName);
    await list(page)
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    // Opened from Overview, it drops a little into its place (on the Supervisor's page it grows
    // out of the pill instead); its first item does not slide.
    const shell = page.locator("[data-needs-you-dialog]");
    await expect(shell).toHaveAttribute("data-needs-you-dialog", "drop");
    expect(await shell.evaluate((el) => getComputedStyle(el).animationName)).toBe("needs-you-drop");
    await expect(step).toHaveAttribute("data-overview-review-step", "none");
    // Next slides the next item in from below, Previous from above.
    const next = dialog.getByRole("button", { name: "Next item" });
    const previous = dialog.getByRole("button", { name: "Previous item" });
    await ((await next.isEnabled()) ? next : previous).click();
    await expect(step).toHaveAttribute("data-overview-review-step", /^(next|previous)$/);
    expect(await animation()).not.toBe("none");
    await page.keyboard.press("Escape");
    // Under Reduce Motion nothing moves.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await list(page)
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    await ((await next.isEnabled()) ? next : previous).click();
    await expect(step).toHaveAttribute("data-overview-review-step", /^(next|previous)$/);
    expect(await animation()).toBe("none");
    await page.keyboard.press("Escape");
    await page.emulateMedia({ reducedMotion: "no-preference" });
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("switching List and Board fades the view in, and a card that changes column fades into the new one", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "card motion", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    const sent = await control.requestAgent(
      { kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    await expect
      .poll(() => control.agents.find((agent) => agent.id === cleanup.tests)?.status)
      .toBe("needs_input");
    // Every animation a card starts, by the chat it is and what it animates.
    await page.addInitScript(() => {
      const started: { id: string; group: string; keys: string }[] = [];
      (window as unknown as { cardMotion: typeof started }).cardMotion = started;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: Element, frames, options) {
        const card = this as HTMLElement;
        if (card.dataset?.["motionId"] && Array.isArray(frames))
          started.push({
            id: card.dataset["motionId"],
            group: card.dataset["motionGroup"] ?? "",
            keys: Object.keys(frames[0] ?? {}).join(","),
          });
        return animate.call(this, frames, options);
      };
    });
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const views = page.getByRole("tablist", { name: "Overview view" });
    // The view that comes in fades in.
    await views.getByRole("tab", { name: "Board" }).click();
    await expect(page.locator("[data-board]")).toHaveClass(/fade-in-0/);
    await views.getByRole("tab", { name: "List" }).click();
    await expect(page.locator("[data-overview-list]")).toHaveClass(/fade-in-0/);
    await views.getByRole("tab", { name: "Board" }).click();
    // Answered, Game QA leaves Needs you and fades into its new column.
    const card = page
      .locator('[data-board-column="Needs you"] [data-board-card]')
      .filter({ hasText: "Game QA" });
    await card.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect(card).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            (
              window as unknown as { cardMotion: { id: string; group: string; keys: string }[] }
            ).cardMotion
              .filter((entry) => entry.id === id && entry.keys === "opacity")
              .map((entry) => entry.group),
          cleanup.tests,
        ),
      )
      .toContainEqual(expect.stringMatching(/^(Working|Ready for review|Done)$/));
    // Under Reduce Motion nothing moves.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const before = await page.evaluate(
      () => (window as unknown as { cardMotion: unknown[] }).cardMotion.length,
    );
    await views.getByRole("tab", { name: "List" }).click();
    await views.getByRole("tab", { name: "Board" }).click();
    expect(
      await page.locator("[data-board]").evaluate((el) => getComputedStyle(el).animationName),
    ).toBe("none");
    expect(
      await page.evaluate(() => (window as unknown as { cardMotion: unknown[] }).cardMotion.length),
    ).toBe(before);
    await page.emulateMedia({ reducedMotion: "no-preference" });
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
