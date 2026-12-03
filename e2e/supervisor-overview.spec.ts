import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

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
  await page
    .locator("header")
    .getByRole("button", { name: /^Overview/ })
    .click();
  const overview = page.getByRole("complementary", { name: "Overview" });
  const loading = overview.getByRole("status").filter({ hasText: "Loading Overview…" });
  await expect(loading.locator("svg")).toBeVisible();
  await expect(overview.getByText("Sessions appear here", { exact: false })).toBeHidden();
  release.resolve(undefined);
  await expect(loading).toBeHidden();
});

test("the Overview dock can be resized, reset and restored", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const toggle = page.locator("header").getByRole("button", { name: /^Overview/ });
  await toggle.click();
  const overview = page.getByRole("complementary", { name: "Overview" });
  const handle = overview.getByRole("separator", { name: "Resize Overview" });
  await expect(overview).toHaveCSS("transition-property", "width");
  await expect(overview).toHaveCSS("width", "340px");
  const grip = await handle.boundingBox();
  if (!grip) throw new Error("Missing Overview resize handle");
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 100);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 80, grip.y + 100, { steps: 8 });
  await page.mouse.up();
  await expect(overview).toHaveCSS("width", "420px");
  await handle.press("ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", "436");
  await handle.press("Home");
  await expect(overview).toHaveCSS("width", "240px");
  await handle.press("End");
  await expect(overview).toHaveCSS("width", "560px");
  await handle.dblclick();
  await expect(overview).toHaveCSS("width", "340px");
  await handle.press("ArrowLeft");
  await expect(overview).toHaveCSS("width", "356px");
  await overview.getByRole("button", { name: "Close overview" }).click();
  await expect(toggle).toBeFocused();
  await expect(overview).toBeHidden();
  await page.reload();
  await toggle.click();
  await expect(overview).toHaveCSS("width", "356px");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(overview).not.toHaveCSS("transition-property", "width");
});

test("dragging the Overview edge across the chat selects no text", async ({ page }) => {
  test.setTimeout(90_000);
  // Supervisor's work gives the chat text for the drag to cross.
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  try {
    await page.setViewportSize({ width: 1280, height: 760 });
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const log = page.getByTestId("supervisor-page").getByRole("log");
    await expect(log).toContainText("Check the game and the release notes.");
    const toggle = page.locator("header").getByRole("button", { name: /^Overview/ });
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const overview = page.getByRole("complementary", { name: "Overview" });
    const handle = overview.getByRole("separator", { name: "Resize Overview" });
    await handle.dblclick();
    await expect(overview).toHaveCSS("width", "340px");
    const selected = () => page.evaluate(() => window.getSelection()?.toString() ?? "");
    const resizing = () => page.evaluate(() => document.documentElement.dataset.paneResizing);
    const grip = await handle.boundingBox();
    if (!grip) throw new Error("Missing Overview resize handle");
    const start = { x: grip.x + grip.width / 2, y: 140 };
    const drag = async (to: number, between?: () => Promise<void>) => {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      // Across the chat's text, and further than the panel can grow.
      await page.mouse.move(to, start.y + 60, { steps: 12 });
      await between?.();
      await page.mouse.up();
    };

    await drag(300, async () => {
      expect(await selected()).toBe("");
      // The resize cursor holds over the chat, not only over the edge.
      expect(
        await page.evaluate(
          ([x, y]) => getComputedStyle(document.elementFromPoint(x, y) as Element).cursor,
          [300, start.y + 60],
        ),
      ).toBe("col-resize");
      expect(await resizing()).toBe("column");
    });
    expect(await selected()).toBe("");
    expect(await resizing()).toBeUndefined();
    await expect(overview).not.toHaveCSS("width", "340px");
    // Back at rest at once, though the pointer is over the chat.
    await expect(handle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    // A selection made before the drag is left as it was.
    await log.getByText("Check the game and the release notes.").selectText();
    const before = await selected();
    expect(before).toContain("Check the game");
    await drag(start.x + 120);
    expect(await selected()).toBe(before);

    // The window losing the pointer ends the drag cleanly.
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 60, start.y, { steps: 4 });
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    expect(await resizing()).toBeUndefined();
    await page.mouse.up();

    // Double-click resets the width and selects no word.
    await handle.dblclick();
    await expect(overview).toHaveCSS("width", "340px");
    expect(await selected()).toBe("");
  } finally {
    await cleanup();
  }
});

test("Overview shows each session's status, what it needs, and the gist of its output", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // The agents get their work directly: the Supervisor conversation is shared by later specs.
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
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

    await page.locator("header").getByRole("button", { name: "Overview, 1 need you" }).click();
    const overview = page.getByRole("complementary", { name: "Overview" });
    const needsYou = overview.getByRole("region", { name: "Needs you" });
    await expect(needsYou).toContainText("Game QA");
    await expect(needsYou).toContainText("pnpm test");
    // A row with a review card opens the card; its chat's name is the way to the chat.
    await expect(needsYou.getByRole("button", { name: "Review Game QA" })).toBeVisible();
    await expect(needsYou.getByRole("link", { name: "Game QA", exact: true })).toBeVisible();
    const working = overview.getByRole("region", { name: "Working" });
    await expect(working).toContainText("HUD polish");
    // A working session shows its latest update as it streams, refreshed while it works.
    await expect(working).toContainText("Hello from");
    // Done starts folded to its header, which shows the rows' dot for a finish nobody opened.
    const done = overview.getByRole("region", { name: "Done" });
    const doneToggle = done.getByRole("button", { name: "Done", exact: true });
    const headerDot = done.locator("[data-header-unseen]");
    await expect(doneToggle).toHaveAttribute("aria-expanded", "false");
    await expect(done.getByRole("button", { name: /Release editor/ })).toBeHidden();
    await expect(headerDot).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("desktop-overview-done-folded.png"),
      animations: "disabled",
    });
    // Its header opens it, and the open group's rows carry the dot instead.
    await doneToggle.click();
    await expect(doneToggle).toHaveAttribute("aria-expanded", "true");
    await expect(headerDot).toHaveCount(0);
    await expect(done.getByRole("button", { name: /Release editor/ })).toBeVisible();
    // A finished session says what it produced, so it need not be opened to find out.
    await expect(done).toContainText("Release editor");
    await expect(done).toContainText("Hello from Codex");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview.png"),
      animations: "disabled",
    });

    // Ask Supervisor mentions the chat; it is not sent, as later specs share this conversation.
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    await needsYou.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("@Game QA ");
    await composer.fill("");

    // The approval is answered on its row; its result then reads in Done.
    await needsYou.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect(page.getByTestId("supervisor-page")).toBeVisible();
    await expect(overview.getByRole("region", { name: "Needs you" })).toHaveCount(0);
    await expect(done).toContainText("The fixture test suite finished.");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview-resolved.png"),
      animations: "disabled",
    });

    // A row opens its session.
    await done.getByRole("button", { name: /Game QA/ }).click();
    await expect(page.getByTestId("supervisor-page")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("Needs you reviews and answers approvals and questions beside their rows", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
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
    await page.locator("header").getByRole("button", { name: "Overview, 2 need you" }).click();
    const needsYou = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" });
    const row = needsYou.locator("[data-overview-needs-row]").filter({ hasText: "Release editor" });
    const review = row.getByRole("button", { name: "Review Release editor" });
    await expect(needsYou.getByRole("group", { name: "Approvals" })).toHaveCount(0);
    await expect(needsYou.getByText("Which color?", { exact: true })).toBeVisible();
    await expect(needsYou.getByRole("button", { name: "Allow once" })).toBeVisible();
    // On its first line: the row's middle holds its answers.
    await review.click({ position: { x: 30, y: 12 } });

    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(review).toHaveAttribute("aria-expanded", "true");
    await expect(card.getByRole("status")).toHaveText(/Needs you [12] of 2/);
    await expect(card).toContainText("echo TIMEOUT");
    await expect(card).toContainText("Runs in ");
    await expect(card.getByRole("button", { name: "Decline" })).toBeVisible();
    // While its card is open, the row leaves its answers to the card, and stays level with it.
    for (const name of ["Allow once", "Decline", "Ask Supervisor"])
      await expect(row.getByRole("button", { name, exact: true })).toHaveCount(0);
    await expect(row.locator("code")).toBeVisible();
    const level = async () => {
      const [li, popover] = await Promise.all([
        row.locator("xpath=ancestor-or-self::li[1]").boundingBox(),
        card.boundingBox(),
      ]);
      return Math.abs((li?.y ?? 0) - (popover?.y ?? -100));
    };
    await expect.poll(level).toBeLessThan(1);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(review).toBeFocused();
    for (const name of ["Allow once", "Decline", "Ask Supervisor"])
      await expect(row.getByRole("button", { name, exact: true })).toBeVisible();

    const question = needsYou.getByRole("button", { name: "Review Game QA" });
    await question.click({ position: { x: 30, y: 12 } });
    await expect(card.getByRole("radio").first()).toBeVisible();
    // The question is the card's title, so its answers do not say it again; their label stays.
    await expect(card.getByRole("heading")).toHaveText("Which color?");
    await expect(card.getByRole("radiogroup", { name: "Which color?" })).toBeVisible();
    await expect(card.getByText("Color", { exact: true })).toBeVisible();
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
    const next = card.getByRole("button", { name: "Next item" });
    await (
      (await next.isEnabled()) ? next : card.getByRole("button", { name: "Previous item" })
    ).click();
    await expect(card).toContainText("echo TIMEOUT");
    await card.getByRole("button", { name: "Decline" }).click();
    await expect(review).toHaveCount(0);
    if (!(await card.isVisible())) await question.click({ position: { x: 30, y: 12 } });
    // One row of actions: the question's answer, then asking the Supervisor. Dismissing and
    // cancelling stay in the chat's own form.
    await expect(card.locator("[data-overview-review-actions]").getByRole("button")).toHaveText([
      "Submit answer",
      "Ask Supervisor",
    ]);
    await expect(card.getByRole("button", { name: /Dismiss|Cancel turn/ })).toHaveCount(0);
    await card.getByRole("radio").first().click();
    await expect(card.getByRole("button", { name: "Submit answer" })).toBeEnabled();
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

test("a Needs you row with a review card opens it from anywhere but its chat's name", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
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
    const overview = page.getByRole("complementary", { name: "Overview" });
    const toggle = page.locator("#supervisor-overview-toggle");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const needsYou = overview.getByRole("region", { name: "Needs you" });
    const row = needsYou.locator("[data-overview-needs-row]").filter({ hasText: "Game QA" });
    const target = row.getByRole("button", { name: "Review Game QA" });
    const name = row.getByRole("link", { name: "Game QA", exact: true });
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(target).toHaveAttribute("aria-expanded", "false");

    // Line 1 away from the chat's name, at its workspace and at its age, opens the card; a click on
    // its own row again closes it.
    const box = await target.boundingBox();
    if (!box) throw new Error("Row has no box");
    await target.click({ position: { x: 30, y: 12 } });
    await expect(card).toBeVisible();
    await expect(target).toHaveAttribute("aria-expanded", "true");
    // With no words of its own, the title is the command as it would run, without "Approve:"; the
    // box under it says it again with where it runs, from the workspace's folder down.
    await expect(card.getByRole("heading")).toHaveText("Run pnpm test");
    await expect(card.locator("pre")).toHaveText("pnpm test");
    await expect(card.locator("[data-overview-review-details]")).toContainText(
      "Runs in star-catcher",
    );
    expect((await card.textContent())?.split("pnpm test").length).toBe(3);
    await target.click({ position: { x: 30, y: 12 } });
    await expect(card).toHaveCount(0);
    await target.click({ position: { x: box.width - 12, y: 12 } });
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(target).toBeFocused();

    // One stop for the row, which Enter or Space opens; then the chat's name; then its buttons.
    await page.keyboard.press("Enter");
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(target).toBeFocused();
    await page.keyboard.press(" ");
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(target).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(name).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(row.getByRole("button", { name: "Allow once", exact: true })).toBeFocused();

    // The card counts what the group does, and its arrows reach every row in the list's order.
    await expect(
      page.locator("header").getByRole("button", { name: "Overview, 3 need you" }),
    ).toBeVisible();
    await expect(needsYou.getByText("3", { exact: true })).toBeVisible();
    await expect(needsYou.locator("[data-overview-needs-row]")).toHaveCount(3);
    const listed = await needsYou
      .locator("[data-overview-needs-row]")
      .evaluateAll((rows) =>
        rows.map((row) => row.querySelector("[data-overview-review]")?.getAttribute("aria-label")),
      );
    await needsYou
      .getByRole("button", { name: listed[0] ?? "" })
      .click({ position: { x: 30, y: 12 } });
    const status = card.getByRole("status");
    const next = card.getByRole("button", { name: "Next item" });
    const reached: string[] = [];
    for (let i = 1; i <= 3; i++) {
      await expect(status).toHaveText(`Needs you ${i} of 3`);
      reached.push((await card.locator("p.text-xs").first().textContent()) ?? "");
      if (i < 3) await next.click();
    }
    await expect(next).toBeDisabled();
    expect(reached.map((line) => `Review ${line.split(" / ").at(-1)}`)).toEqual(listed);
    for (let i = 2; i >= 1; i--) {
      await card.getByRole("button", { name: "Previous item" }).click();
      await expect(status).toHaveText(`Needs you ${i} of 3`);
    }
    await page.keyboard.press("Escape");

    // A paused queue's card: what waits, in full, and where it is resumed.
    const paused = needsYou.locator("[data-overview-needs-row]").filter({ hasText: "HUD polish" });
    await expect(paused.getByRole("link", { name: "HUD polish", exact: true })).toBeVisible();
    await paused
      .getByRole("button", { name: "Review HUD polish" })
      .click({ position: { x: 30, y: 12 } });
    await expect(card.getByRole("heading")).toHaveText("Queue paused");
    await expect(card).toContainText("Star Catcher / HUD polish");
    const waiting = card.locator("[data-overview-review-details]");
    await expect(waiting).toHaveText("Then the pause menu");
    // Sentences, so in the text's own font.
    expect(
      await waiting.locator("pre").evaluate((el) => getComputedStyle(el).fontFamily),
    ).not.toMatch(/mono/i);
    await expect(status).toHaveText(/^Needs you [123] of 3$/);
    await expect(card.getByRole("button", { name: "Open chat" })).toHaveCount(0);
    // Its one action is its row's "Review queue", at the left of the card's row of actions, with
    // asking Supervisor at the right, as an approval's answers and asking are laid out.
    const actions = card.locator("[data-overview-review-actions]").getByRole("button");
    await expect(actions).toHaveText(["Review queue", "Ask Supervisor"]);
    const sides = await card.evaluate((el) => {
      const named = (name: string) =>
        [...el.querySelectorAll("[data-overview-review-actions] button")]
          .find((button) => button.textContent?.trim() === name)
          ?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        reviewLeft: Math.round((named("Review queue")?.left ?? 0) - box.left),
        askRight: Math.round(box.right - (named("Ask Supervisor")?.right ?? 0)),
        padLeft: Math.round(parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)),
        padRight: Math.round(parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth)),
      };
    });
    expect(sides.reviewLeft).toBe(sides.padLeft);
    expect(sides.askRight).toBe(sides.padRight);
    // The same button as its row's, which opens the chat where the queue is resumed.
    const rowButton = paused.getByRole("button", { name: "Review queue", exact: true });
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

    // The chat's name opens the chat, without the card.
    await page.getByRole("button", { name: "Supervisor", exact: true }).click();
    await name.click();
    await expect(supervisor).toHaveCount(0);
    await expect(card).toHaveCount(0);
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
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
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
    const toggle = page.locator("#supervisor-overview-toggle");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const needsYou = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" });
    // A failure from before the app first ran counts as seen; this one needs the person.
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail now" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("failed");
    await expect(needsYou.locator("[data-overview-needs-row]")).toHaveCount(3);
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    const message = card.locator("[data-overview-review-message]");
    const open = async (chat: string) => {
      await needsYou
        .getByRole("button", { name: `Review ${chat}` })
        .click({ position: { x: 30, y: 12 } });
      await expect(card).toBeVisible();
    };
    const times = async (text: string) => ((await card.textContent()) ?? "").split(text).length - 1;

    // The approval: its message as a quote cut to four lines, with nothing to open it; then the
    // command once, then one row of actions in its row's order.
    await open("Game QA");
    await expect(message).toContainText("Before I run the tests:");
    expect(
      await message.evaluate((el) => ({
        clamp: getComputedStyle(el).webkitLineClamp,
        cut: el.scrollHeight > el.clientHeight + 1,
      })),
    ).toEqual({ clamp: "4", cut: true });
    await expect(card.locator("[aria-expanded]")).toHaveCount(0);
    await expect(card.getByRole("button", { name: /message|more/i })).toHaveCount(0);
    // The agent's words start where the title does, with no rule or indent of their own.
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
    await expect(card.getByRole("heading")).toHaveText("Run pnpm test");
    const actions = card.locator("[data-overview-review-actions]").getByRole("button");
    const order = ["Allow once", "Decline", "Ask Supervisor"];
    await expect(actions).toHaveText(order);
    // From the card's left edge, nothing pushed right; tabbing goes the same way.
    const lefts = async (buttons: typeof actions) =>
      buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect().left));
    const boxes = await lefts(actions);
    expect([...boxes].sort((a, b) => a - b)).toEqual(boxes);
    // The answers start at the card's left edge; asking ends at its right edge.
    const sides = await card.evaluate((el) => {
      const title = el.querySelector("h3")?.getBoundingClientRect();
      const ask = [...el.querySelectorAll("button")]
        .find((button) => button.textContent?.trim() === "Ask Supervisor")
        ?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: title?.left ?? 0,
        right: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
        askRight: ask?.right ?? 0,
      };
    });
    expect(Math.abs((boxes[0] ?? 0) - sides.left)).toBeLessThan(1);
    expect(Math.abs(sides.askRight - sides.right)).toBeLessThan(1);
    await actions.first().focus();
    for (const name of order.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(card.getByRole("button", { name, exact: true })).toBeFocused();
    }
    // The same order as its own row's buttons, once the card is closed.
    const ownRow = needsYou
      .locator("[data-overview-needs-row]")
      .filter({ has: page.getByRole("button", { name: "Review Game QA" }) });
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    const rowActions = ownRow.getByRole("button", {
      name: /^(Allow once|Decline|Ask Supervisor)$/,
    });
    await expect(rowActions).toHaveText(order);
    const rowBoxes = await lefts(rowActions);
    expect([...rowBoxes].sort((a, b) => a - b)).toEqual(rowBoxes);
    // On the row too: the answers at the left under the chat's line, asking at the right edge,
    // under the time.
    const rowSides = await ownRow.evaluate((li) => {
      const named = (name: string) =>
        [...li.querySelectorAll("button")]
          .find((button) => button.textContent?.trim() === name)
          ?.getBoundingClientRect();
      const age = [...li.querySelectorAll("span")].find(
        (span) => span.textContent?.trim() === "now",
      );
      const sentence = [...li.querySelectorAll("span")].find(
        (span) => span.textContent?.trim() === "Approve: pnpm test",
      );
      return {
        timeRight: Math.round(age?.getBoundingClientRect().right ?? 0),
        askRight: Math.round(named("Ask Supervisor")?.right ?? 0),
        allowLeft: Math.round(named("Allow once")?.left ?? 0),
        lineLeft: Math.round(sentence?.getBoundingClientRect().left ?? -1),
      };
    });
    expect(rowSides.askRight).toBe(rowSides.timeRight);
    expect(rowSides.allowLeft).toBe(rowSides.lineLeft);
    await open("Game QA");
    await expect(card.getByRole("button", { name: "Open chat" })).toHaveCount(0);
    // In the title and in its box, never more.
    expect(await times("pnpm test")).toBe(2);
    expect(await times("Before I run the tests")).toBe(1);
    // Its words can be selected, to quote.
    await message.getByText("Before I run the tests:").selectText();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toContain("Before I run");
    await page.keyboard.press("Escape");

    // The failure: its error once, as the title; its last message only repeated it.
    const error = agent(cleanup.notes)?.error ?? "";
    expect(error).not.toBe("");
    await open("Release editor");
    await expect(card.getByRole("heading")).toHaveText(`Failed: ${error}`);
    expect(await times(error)).toBe(1);
    await expect(message).toHaveCount(0);
    await page.keyboard.press("Escape");

    // The question said only itself.
    await open("HUD polish");
    await expect(card.getByRole("heading")).toHaveText("Which color?");
    await expect(message).toHaveCount(0);

    // Every card can ask about its item: the chat is mentioned under the draft, nothing is sent.
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    const log = page.getByTestId("supervisor-page").getByRole("log");
    const sent = await log.textContent();
    await card.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(card).toHaveCount(0);
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("@HUD polish ");
    await composer.fill("Please look at two things.");
    // With words selected in the card, they are quoted under the mention.
    await open("Game QA");
    await message.getByText("Before I run the tests:").selectText();
    await card.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(card).toHaveCount(0);
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue(
      "Please look at two things.\n\n@Game QA\n\n> Before I run the tests:\n\n",
    );
    // A failed card has nothing to answer: it only asks.
    await open("Release editor");
    await expect(card.locator("[data-overview-review-actions]").getByRole("button")).toHaveText([
      "Ask Supervisor",
    ]);
    await page.keyboard.press("Escape");
    expect(await log.textContent()).toBe(sent);
    await composer.fill("");
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the review card explains each waiting item in plain words, or shows the message", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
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
    // A message written in Markdown, for the card that has no explanation.
    await replies(page, url, (sessionId) =>
      sessionId === cleanup.notes
        ? "## Release check\n\nI checked **three** sections:\n\n- [Upgrades](https://example.com)\n- `Pricing`\n\nThe last one stopped me."
        : undefined,
    );
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const toggle = page.locator("#supervisor-overview-toggle");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const needsYou = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" });
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    const loading = card.locator("[data-overview-review-explanation-loading]");
    const explanation = card.locator("[data-overview-review-explanation]");
    const message = card.locator("[data-overview-review-message]");
    const open = async (chat: string) => {
      await needsYou
        .getByRole("button", { name: `Review ${chat}` })
        .click({ position: { x: 30, y: 12 } });
      await expect(card).toBeVisible();
    };
    /** Plain text only: no heading, list, emphasis, link or code inside, at most four lines. */
    const plain = async (locator: typeof explanation) =>
      expect(
        await locator.evaluate((el) => ({
          marks: el.querySelectorAll("h1, h2, h3, h4, ul, ol, li, strong, em, b, a, code").length,
          clamp: getComputedStyle(el).webkitLineClamp,
        })),
      ).toEqual({ marks: 0, clamp: "4" });

    // The approval: the card opens at once with the loading line in the message's place, then
    // the explanation fades in, after the title and chat, before the request.
    await run({
      kind: "send",
      sessionId: cleanup.tests,
      text: "Please approve the test command EXPLAIN-OK",
    });
    await expect.poll(() => agent(cleanup.tests)?.pending[0]?.kind).toBe("approval");
    await open("Game QA");
    await expect(loading).toBeVisible();
    await expect(card.getByRole("button", { name: "Allow once" })).toBeVisible();
    await expect(explanation).toHaveText("Game QA needs your approval, as you asked.");
    await expect(loading).toHaveCount(0);
    await expect(message).toHaveCount(0);
    await plain(explanation);
    expect(await explanation.evaluate((el) => getComputedStyle(el).animationName)).not.toBe("none");
    const tops = await card.evaluate((el) =>
      ["h3", "[data-overview-review-explanation]", "[data-overview-review-details]"].map(
        (selector) => el.querySelector(selector)?.getBoundingClientRect().top ?? -1,
      ),
    );
    expect(tops).not.toContain(-1);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    // Saved with the item: opened again, it shows at once.
    await page.keyboard.press("Escape");
    await open("Game QA");
    await expect(explanation).toBeVisible();
    await expect(loading).toHaveCount(0);
    await page.keyboard.press("Escape");

    // The question has its own.
    await run({ kind: "send", sessionId: cleanup.ui, text: "I have a question EXPLAIN-OK" });
    await expect.poll(() => agent(cleanup.ui)?.pending[0]?.kind).toBe("questions");
    await open("HUD polish");
    await expect(explanation).toHaveText("HUD polish needs your answer, as you asked.");
    await page.keyboard.press("Escape");

    // A failure without an explanation shows the agent's message as before, in plain text.
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail now EXPLAIN-FAIL" });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("failed");
    await open("Release editor");
    await expect(loading).toBeVisible();
    await expect(message).toHaveText(
      /^Release check\s*I checked three sections:\s*Upgrades\. Pricing\s*The last one stopped me\.$/,
    );
    await expect(loading).toHaveCount(0);
    await expect(explanation).toHaveCount(0);
    await plain(message);
    await page.keyboard.press("Escape");

    // The next failure has one.
    const failedTurn = agent(cleanup.notes)?.turnId;
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail again EXPLAIN-OK" });
    await expect
      .poll(() => {
        const notes = agent(cleanup.notes);
        return notes?.status === "failed" && notes.turnId !== failedTurn;
      })
      .toBe(true);
    await open("Release editor");
    await expect(explanation).toHaveText(
      "Release editor needs a look at its failure, as you asked.",
    );
    await page.keyboard.press("Escape");

    // A paused queue has one too.
    await run({
      kind: "send",
      sessionId: cleanup.notes,
      text: "Draft the notes and hold EXPLAIN-OK",
    });
    await expect.poll(() => agent(cleanup.notes)?.status).toBe("working");
    await run({ kind: "queue-add", sessionId: cleanup.notes, text: "Then add a summary" });
    await run({ kind: "queue-pause", sessionId: cleanup.notes, paused: true });
    await expect.poll(() => agent(cleanup.notes)?.queuePaused).toBe(true);
    await open("Release editor");
    await expect(explanation).toHaveText(
      "Release editor needs its paused queue resumed, as you asked.",
    );
    await expect(card.locator("[data-overview-review-details]")).toContainText(
      "Then add a summary",
    );
    await page.keyboard.press("Escape");
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("a chat with only its automatic name is one cut line on the card, and This chat", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Unnamed chat", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // A chat in a tab with a default name: it goes by its first message.
    const workspace = () => {
      if (!control.workspace) throw new Error("Workspace disconnected");
      return control.workspace;
    };
    const project = workspace().projects.find((p) => p.name === "Star Catcher");
    if (!project) throw new Error("No fixture project");
    const tabId = crypto.randomUUID(),
      paneId = crypto.randomUUID();
    const created = await control.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: workspace().epoch,
      operation: {
        kind: "tab.create",
        projectId: project.id,
        expectedVersion: project.version,
        tabId,
        paneId,
        name: "Tab 9",
        profile: "chat",
      },
    });
    expect(created.outcome.status).toBe("accepted");
    await expect
      .poll(() => workspace().projects.find((p) => p.id === project.id)?.tabs.length)
      .toBe(project.tabs.length + 1);
    const current = workspace().projects.find((p) => p.id === project.id);
    if (!current) throw new Error("Fixture project missing");
    const started = await control.requestAgent(
      {
        kind: "start",
        provider: "codex",
        epoch: workspace().epoch,
        projectId: project.id,
        tabId,
        paneId,
        expectedVersion: current.version,
      },
      crypto.randomUUID(),
    );
    if (started.outcome.status !== "ok") throw new Error(started.outcome.message);
    const id = started.outcome.conversation.agent?.id ?? "";
    expect(id).not.toBe("");
    await expect.poll(() => control.agents.find((a) => a.id === id)?.threadId).toBeTruthy();
    const words =
      "Please approve the test command EXPLAIN-OK, then check every level of the game for broken jumps";
    const sent = await control.requestAgent(
      { kind: "send", sessionId: id, text: words },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    await expect
      .poll(() => control.agents.find((a) => a.id === id)?.pending[0]?.kind)
      .toBe("approval");
    await expect
      .poll(() => control.agents.find((a) => a.id === id)?.name)
      .toMatch(/^Please approve the test command/);

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const toggle = page.locator("#supervisor-overview-toggle");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    // On its model line: the long name fills its first line, and opens the chat.
    const review = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" })
      .getByRole("button", { name: /^Review Please approve the test command/ });
    const box = await review.boundingBox();
    if (!box) throw new Error("Row has no box");
    await review.click({ position: { x: 30, y: box.height - 8 } });
    await expect(card).toBeVisible();
    // One line, cut with an ellipsis as the sidebar cuts it; still the link to the chat.
    const chat = card.locator("[data-overview-review-chat]");
    const link = chat.getByRole("link", { name: /^Please approve the test command/ });
    await expect(link).toBeVisible();
    expect(
      await link.evaluate((el) => ({
        overflow: getComputedStyle(el).textOverflow,
        wrap: getComputedStyle(el).whiteSpace,
        cut: el.scrollWidth > el.clientWidth,
      })),
    ).toEqual({ overflow: "ellipsis", wrap: "nowrap", cut: true });
    expect(await chat.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(20);
    await expect(chat).toContainText("Star Catcher /");
    // Its explanation calls it "This chat", never by its first message or its provider.
    await expect(card.locator("[data-overview-review-explanation]")).toHaveText(
      "This chat needs your approval, as you asked.",
    );
    await page.keyboard.press("Escape");
    await control.requestAgent({ kind: "delete", sessionId: id }, crypto.randomUUID());
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the review fits in the window without scrolling its answer controls", async ({ page }) => {
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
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
    await page.locator("header").getByRole("button", { name: "Overview, 3 need you" }).click();
    const needs = page.getByRole("region", { name: "Needs you" });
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
    const position = async (trigger: typeof short) => {
      const row = await trigger.locator("xpath=ancestor::li[1]").boundingBox();
      const popover = await card.boundingBox();
      const window = page.viewportSize();
      if (!row || !popover || !window) throw new Error("Missing review geometry");
      return { rowTop: row.y, top: popover.y, height: popover.height, bottom: window.height };
    };

    await press(short);
    await expect(card.locator("pre")).toHaveText("pnpm test");
    // Its own words are its title; the command stays in the box.
    await expect(card.getByRole("heading")).toHaveText("Run the test suite");
    await expect
      .poll(async () => {
        const p = await position(short);
        return Math.abs(p.top - p.rowTop);
      })
      .toBeLessThan(1);
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    await expect(short).toBeFocused();

    await page.setViewportSize({ width: 1360, height: 390 });
    await press(long);
    await expect
      .poll(async () => {
        const p = await position(long);
        return p.rowTop - p.top;
      })
      .toBeGreaterThan(1);
    await expect
      .poll(async () => {
        const p = await position(long);
        return Math.abs(p.top + p.height - p.bottom);
      })
      .toBeLessThan(1);

    await page.setViewportSize({ width: 1360, height: 220 });
    const commandBox = card.locator("[data-overview-review-details] .chat-scroll");
    await expect
      .poll(() => commandBox.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeGreaterThan(0);
    await expect(card.getByRole("button", { name: "Allow once" })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole("button", { name: "Decline" })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole("button", { name: "Ask Supervisor" })).toBeInViewport({
      ratio: 1,
    });
    expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await card.getByRole("button", { name: "Close review" }).click();
    await expect(card).toBeHidden();
    await expect(long).toBeFocused();

    // At the narrowest window the card stays beside its row, within the chat and the window.
    await page.setViewportSize({ width: 960, height: 600 });
    await press(short);
    await expect(card.locator("pre")).toHaveText("pnpm test");
    const narrow = async () => {
      const [popover, row, chat] = await Promise.all([
        card.boundingBox(),
        short.locator("xpath=ancestor::li[1]").boundingBox(),
        page.locator("[data-pane-id]").first().boundingBox(),
      ]);
      if (!popover || !row || !chat) throw new Error("Missing review geometry");
      return { popover, row, chat };
    };
    await expect
      .poll(async () => {
        const { popover, row, chat } = await narrow();
        return [
          popover.x >= chat.x,
          popover.x + popover.width <= row.x,
          popover.width <= chat.width,
          popover.y >= 0 && popover.y + popover.height <= 600,
        ];
      })
      .toEqual([true, true, true, true]);
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();

    await page.setViewportSize({ width: 1360, height: 220 });
    await press(long);
    await card.getByRole("button", { name: "Decline" }).click();
    await expect(card).toBeHidden();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("Overview opens as a page from the sidebar, and narrows to one workspace", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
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

    // The row under Supervisor carries the same count as the Overview button beside its chat.
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const row = sidebar.getByRole("button", { name: "Overview, 1 need you" });
    await expect(row).toBeVisible();
    // Right under Supervisor.
    const next = await sidebar
      .getByRole("button", { name: "Supervisor", exact: true })
      .evaluate((button) => button.nextElementSibling?.getAttribute("aria-label"));
    expect(next).toBe("Overview, 1 need you");

    // Beside the Supervisor chat, the panel stays and links to the board.
    await page.locator("header").getByRole("button", { name: "Overview, 1 need you" }).click();
    const panel = page.getByRole("complementary", { name: "Overview" });
    await panel.getByRole("button", { name: "Open board" }).click();
    const board = page.getByTestId("overview-page");
    await expect(board).toBeVisible();
    await expect(row).toHaveAttribute("aria-current", "page");
    await expect(page.locator("header h1")).toHaveText("Overview");

    // Each session is a card; an approval shows its command under the plain sentence.
    const needsYou = board.getByRole("region", { name: "Needs you" });
    await expect(needsYou.locator("[data-overview-command]")).toHaveText("pnpm test");
    await expect(needsYou.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
    await expect(needsYou.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
    await expect(board.getByRole("region", { name: "Working" })).toContainText("HUD polish");
    // Done starts folded, and opens from its heading.
    const done = board.getByRole("region", { name: "Done" });
    await expect(done.getByRole("button", { name: "Open Release editor" })).toBeHidden();
    await done.getByRole("button", { name: "Done", exact: true }).click();
    await expect(done.getByRole("button", { name: "Open Release editor" })).toBeVisible();
    // Nothing reports per-session changes here, so no session waits for review.
    await expect(board.getByRole("region", { name: "Ready for review" })).toHaveCount(0);
    await page.screenshot({
      path: "/dev/shm/pw-ui-shots/overview-board.png",
      animations: "disabled",
    });

    // In: one workspace leaves only its sessions.
    await board.getByRole("button", { name: "Workspace: All workspaces" }).click();
    await page.getByRole("menuitemradio", { name: "Release Notes" }).click();
    await expect(board.getByRole("button", { name: "Workspace: Release Notes" })).toBeVisible();
    await expect(board.getByRole("region", { name: "Needs you" })).toHaveCount(0);
    await expect(done.getByRole("button", { name: "Open Release editor" })).toBeVisible();
    await page.screenshot({
      path: "/dev/shm/pw-ui-shots/overview-board-filtered.png",
      animations: "disabled",
    });
    await board.getByRole("button", { name: "Workspace: Release Notes" }).click();
    await page.getByRole("menuitemradio", { name: "All workspaces" }).click();

    // Ask Supervisor mentions the chat in the Supervisor chat beside the cards, to say the rest.
    await board
      .getByRole("region", { name: "Needs you" })
      .getByRole("button", { name: "Ask Supervisor" })
      .click();
    const composer = page
      .getByTestId("supervisor-panel")
      .getByRole("textbox", { name: "Message Codex", exact: true });
    await expect(board).toBeVisible();
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("@Game QA ");
    await composer.fill("");

    // A row on the board opens its session.
    await row.click();
    await board
      .getByRole("region", { name: "Working" })
      .getByRole("button", { name: "Open HUD polish" })
      .click();
    await expect(board).toHaveCount(0);
  } finally {
    await cleanup();
  }
});
