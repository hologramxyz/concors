import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDaemonMessage, type AgentItem } from "../packages/protocol/src/index";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in";
import { managedHost } from "./support/managed-host";
import { seedProject } from "./support/projects";
import { chooseProvider } from "./support/agents";

async function fillReadyDraft(page: Page, text: string) {
  // Each request needs its own ready session before the draft is entered.
  await expect(page.locator("[data-new-chat-starting]:visible")).toHaveCount(0);
  const input = page.getByRole("textbox", { name: "Message Codex" });
  await expect(input).toBeEditable();
  await input.fill(text);
  await expect(input).toHaveValue(text);
}

async function captureTaskPopup(page: Page, info: TestInfo, state: string) {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    const root = page.locator("html");
    if (theme === "dark") await expect(root).toHaveClass(/\bdark\b/);
    else await expect(root).not.toHaveClass(/\bdark\b/);
    if (["interrupted", "next-steps", "ready-for-review"].includes(state)) {
      await page.getByRole("dialog").screenshot({
        path: info.outputPath(`${state}-dialog-${theme}.png`),
        animations: "disabled",
      });
    }
    if (state === "task-display" || state === "task-filters") {
      const bounds = await page.getByRole("dialog").boundingBox();
      const viewport = page.viewportSize();
      if (!bounds || !viewport) throw new Error("Missing toolbar popover");
      await page.screenshot({
        path: info.outputPath(`${state}-detail-${theme}.png`),
        clip: {
          x: bounds.x - 12,
          y: 0,
          width: viewport.width - bounds.x + 12,
          height: bounds.y + bounds.height + 12,
        },
        animations: "disabled",
      });
    }
    await page.screenshot({
      path: info.outputPath(`${state}-${theme}.png`),
      animations: "disabled",
    });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

for (const provider of ["Claude Code", "Codex", "OpenCode", "Antigravity"]) {
  test(`${provider} sends only the selected next step to the originating session`, async ({
    page,
  }, info) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-task-proposals-"));
    const prompt = "Review the sample checkout. NEXT-STEPS-DEMO";
    const reply = "Compare the neutral palette with the blue one.\nKeep the layout unchanged.";
    const sent: { sessionId: string; text: string }[] = [];
    const completedItems = new Map<string, AgentItem>();
    try {
      await signedIn(page);
      await managedHost(page);
      await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
        const daemon = client.connectToServer();
        client.onMessage((raw) => {
          const message = JSON.parse(String(raw));
          if (message.type === "agent.request" && message.operation.kind === "send") {
            const { sessionId, text } = message.operation;
            sent.push({ sessionId, text });
          }
          daemon.send(raw);
        });
        daemon.onMessage((raw) => {
          const message = parseDaemonMessage(JSON.parse(String(raw)));
          if (message.success && message.data.type === "agent.item") {
            const { item } = message.data;
            if (item.status === "completed") completedItems.set(item.id, item);
          }
          client.send(raw);
        });
      });
      await page.goto("/");
      await seedProject(page, "Sample checkout", directory, { initialPane: "default" });
      await chooseProvider(page, provider);
      // A prompt sent while the new agent starts is queued, and only a send is counted below.
      await expect(page.locator("[data-new-chat-starting]")).toHaveCount(0);
      await page.getByRole("textbox", { name: `Message ${provider}`, exact: true }).fill(prompt);
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      // The board can already contain an identically titled proposal from another provider on
      // the shared test machine.
      await expect.poll(() => sent).toHaveLength(1);
      await page.getByRole("button", { name: "Tasks", exact: true }).click();
      // A finished turn waits in Needs you until it is answered or marked done.
      const card = page
        .getByRole("region", { name: "Needs you", exact: true })
        .locator("[data-session-card]")
        .filter({ has: page.locator("[data-task-owner]").getByText(provider, { exact: true }) })
        .filter({ hasText: /Review the sample checkout|Checkout palette review/ });
      await expect(card).toContainText("Checkout palette review");
      await expect(card).toContainText(
        "Verify that the blue button meets the contrast requirement.",
      );
      await card.getByRole("button").first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("button", { name: /Check the blue button/ })).toBeEnabled();
      await expect(dialog.locator("strong")).toHaveText("Both palettes use the same layout.");
      expect(await dialog.getByText(/printf/).textContent()).toBe(
        "printf '%s\\n' \\\n  'Checkout ready'",
      );
      const sessionId = sent[0]?.sessionId;
      expect(sessionId).toBeTruthy();
      expect(sent).toEqual([{ sessionId, text: prompt }]);
      if (provider === "OpenCode") await captureTaskPopup(page, info, "next-steps");
      await expect(dialog.getByLabel("Message this session")).toHaveValue("");
      await dialog.getByRole("button", { name: "Compare the neutral palette." }).click();
      await expect(dialog).toBeHidden();
      expect(sent).toEqual([
        { sessionId, text: prompt },
        { sessionId, text: reply },
      ]);
      await expect(card).not.toContainText("Check the blue button’s contrast.");
      await card.getByRole("button").first().click();
      await expect(dialog.getByRole("button", { name: "Suggest next steps" })).toHaveCount(0);
      await expect(dialog.getByRole("group", { name: "Next steps" })).toHaveCount(0);
      await expect(dialog.getByRole("radio")).toHaveCount(0);
      await expect(dialog.getByText(`Hello from ${provider}`, { exact: true })).toBeVisible();
      const items = [...completedItems.values()];
      const user = items.find((item) => item.kind === "user" && item.text === reply);
      const assistant = items.find(
        (item) => item.kind === "assistant" && item.text === `Hello from ${provider}`,
      );
      expect(user).toMatchObject({ sessionId });
      expect(assistant).toMatchObject({ sessionId, turnId: user?.turnId });
      await info.attach("confirm-routing", {
        contentType: "application/json",
        body: JSON.stringify({ provider, sent, user, assistant }, null, 2),
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("task details show the current request and its attached media", async ({ page }, info) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-task-hierarchy-"));
  const summary = "Choose a color palette for the sample checkout.";
  const prompt = `${summary} Check the mockup and answer the question. EXPLAIN-CHECKOUT CHECKOUT-HISTORY`;
  const baseline = process.env["CONCORS_HIERARCHY_BASELINE"] === "1";
  const responses: unknown[] = [];
  const sent: string[] = [];
  const nextReply = "Compare the neutral palette with the blue one.\nKeep the layout unchanged.";
  try {
    await signedIn(page);
    await managedHost(page);
    await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
      const daemon = client.connectToServer();
      client.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        if (message.type === "agent.request" && message.operation.kind === "respond")
          responses.push(message.operation.answers);
        if (message.type === "agent.request" && message.operation.kind === "send")
          sent.push(message.operation.text);
        daemon.send(raw);
      });
    });
    await page.goto("/");
    await seedProject(page, "Storefront", directory, { initialPane: "default" });
    await chooseProvider(page);
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 240;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Missing canvas context");
      context.fillStyle = "#f0f4fa";
      context.fillRect(0, 0, 320, 240);
      context.fillStyle = "#223452";
      context.font = "bold 24px sans-serif";
      context.fillText("Sample checkout", 32, 52);
      context.fillStyle = "#ffffff";
      context.fillRect(32, 78, 256, 118);
      context.fillStyle = "#223452";
      context.font = "18px sans-serif";
      context.fillText("Order total    $24", 46, 112);
      context.fillStyle = "#305dc5";
      context.fillRect(46, 134, 228, 44);
      context.fillStyle = "#ffffff";
      context.fillText("Continue", 124, 162);
      return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
    });
    await page.getByLabel("Upload files").setInputFiles({
      name: "Checkout mockup.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
    await page.getByRole("textbox", { name: "Message Codex" }).fill(prompt);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    await page.getByRole("button", { name: "Tasks", exact: true }).click();
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      if (theme === "dark") await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      else await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
      await waiting.locator("[data-session-card] button").first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("radio", { name: /Blue Recommended/ })).toBeVisible();
      if (!baseline) {
        await expect(dialog.getByText(/^Blue makes the primary action/)).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: "Open Checkout mockup.png" }),
        ).toBeVisible();
        await expect(
          dialog.getByRole("radio", { name: "Neutral Use a neutral palette" }),
        ).toBeVisible();
      }
      await dialog.screenshot({
        path: info.outputPath(`options-${theme}.png`),
        animations: "disabled",
      });
      await dialog.getByRole("button", { name: "Close review" }).click();
    }
    await waiting.locator("[data-session-card] button").first().click();
    const options = page.getByRole("dialog");
    await options.getByRole("radio", { name: "Something else" }).click();
    await expect(
      options.getByRole("textbox", { name: "Other answer: Which color?" }),
    ).toBeFocused();
    expect(responses).toEqual([]);
    await options.getByRole("radio", { name: "Neutral Use a neutral palette" }).click();
    expect(responses).toEqual([]);
    await options.getByRole("button", { name: "Confirm", exact: true }).click();
    expect(responses).toEqual([{ color: ["Neutral"] }]);
    await expect(options).toBeHidden();
    const card = waiting.locator("[data-session-card]");
    await expect(card).toContainText("This computer");
    if (!baseline) {
      await expect(card.locator("[data-task-owner]")).toHaveText("Codex");
      await expect(card.locator("[data-task-project]")).toHaveText("Storefront");
      await expect(
        card.getByText("Check the blue button’s contrast.", { exact: true }),
      ).toBeVisible();
    }
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      if (theme === "dark") await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      else await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
      await card.screenshot({ path: info.outputPath(`card-${theme}.png`), animations: "disabled" });
      await card.getByRole("button").first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("The checkout mockup is ready for review.");
      if (!baseline) {
        await expect(dialog.getByText(/^Blue makes the primary action/)).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: "Open Checkout mockup.png" }),
        ).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: /Check the blue button’s contrast/ }),
        ).toBeEnabled();
        await expect(dialog.getByText("Read https://example.test/checkout")).toBeVisible();
        await expect(
          dialog.getByText(
            "Compare the mockup with https://example.test/checkout. Do not publish it.",
          ),
        ).toBeVisible();
        await expect(dialog.getByRole("link")).toHaveCount(0);
        // The agent's next steps are the main buttons; Mark done is the quiet one.
        await expect(
          dialog.getByRole("button", { name: "Mark done", exact: true }),
        ).toHaveAttribute("data-variant", "ghost");
      }
      await expect(dialog.getByRole("button", { name: "Mark done", exact: true })).toBeVisible();
      await dialog.screenshot({
        path: info.outputPath(`popup-${theme}.png`),
        animations: "disabled",
      });
      await dialog.getByRole("button", { name: "Close task" }).click();
    }
    if (!baseline) {
      await card.getByRole("button").first().click();
      const dialog = page.getByRole("dialog");
      const compare = dialog.getByRole("button", { name: "Compare the neutral palette." });
      const customReply = dialog.getByLabel("Message this session");
      await customReply.fill("My own follow-up");
      await expect(compare).toBeDisabled();
      await expect(customReply).toHaveValue("My own follow-up");
      await customReply.clear();
      await expect(compare).toBeEnabled();
      expect(sent).toEqual([prompt]);
      await compare.click();
      await expect(dialog).toBeHidden();
      expect(sent).toEqual([prompt, nextReply]);
      expect(responses).toEqual([{ color: ["Neutral"] }]);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the first Tasks visit leads from an empty board to a project and a chat", async ({
  page,
}, info) => {
  await signedIn(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Tasks").click();
  const intro = page.getByRole("heading", { name: "No tasks yet" });
  const empty = page.locator('[data-slot="empty-state"]').filter({ has: intro });
  await expect(intro).toBeVisible();
  await expect(empty).toContainText("Your first message in a project chat creates a task.");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await expect(empty.getByRole("button", { name: "New project" })).toBeEnabled();
    const box = await empty.boundingBox();
    if (!box) throw new Error("Missing task prompt");
    await page.screenshot({
      path: info.outputPath(`first-task-${colorScheme}.png`),
      animations: "disabled",
      clip: {
        x: Math.round(box.x + box.width / 2) - 290,
        y: Math.round(box.y) - 60,
        width: 580,
        height: Math.round(box.height) + 120,
      },
    });
  }
  await empty.getByRole("button", { name: "New project" }).click();
  await expect(page.getByRole("group", { name: "Start with" })).toBeVisible();
  await button("Tasks").click();
  await expect(intro).toBeVisible();
  await empty.getByRole("button", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Review my changes");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Hello from");
  await button("Tasks").click();
  // The finished turn waits for the person: it is the one task in Needs you.
  const waiting = page.getByRole("region", { name: "Needs you", exact: true });
  const toggle = waiting.getByRole("button", { name: /^Needs you\s*1\b/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(waiting.locator("[data-session-card]")).toHaveCount(1);
  await expect(page.getByText("You’re all caught up")).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^(Done|Completed)$/ })).toHaveCount(0);
  await expect(intro).toHaveCount(0);
  // Marking it done clears the page, which then says so.
  await waiting.locator("[data-session-card]").hover();
  await waiting.getByRole("button", { name: /^Mark done:/ }).click();
  await expect(waiting.locator("[data-session-card]")).toHaveCount(0);
  await expect(page.getByText("You’re all caught up")).toBeVisible();
  await expect(page.getByText("Marked done")).toBeVisible();
});

test("a finished task waits until it is marked done, then sits behind the Done filter", async ({
  page,
}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-task-done-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({
        path: info.outputPath(`${name}-${theme}.png`),
        animations: "disabled",
      });
    }
    await page.emulateMedia({ colorScheme: "light" });
  };
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the notes");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("Hello from");
    await button("Tasks").click();
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    const done = page.getByRole("region", { name: "Done", exact: true });
    const card = (region: typeof waiting) =>
      region.locator("[data-session-card]").filter({ hasText: "Draft the notes" });
    // Read or not, the finished turn is the person's to close. Done is not a group of the page.
    await expect(card(waiting)).toHaveCount(1);
    await expect(done).toHaveCount(0);
    await card(waiting).hover();
    await shot("task-mark-done");
    await waiting.getByRole("button", { name: "Mark done: Draft the notes" }).click();
    await expect(card(waiting)).toHaveCount(0);
    const toast = page.getByText("Marked done");
    await expect(toast).toBeVisible();
    await shot("task-marked-done");
    // Undo brings it straight back.
    await button("Undo").click();
    await expect(card(waiting)).toHaveCount(1);
    await expect(toast).toBeHidden();

    // The task window has it too, as the quiet button.
    await card(waiting).getByRole("button").first().click();
    const details = page.getByRole("dialog");
    await details.getByRole("button", { name: "Mark done", exact: true }).click();
    await expect(details).toHaveCount(0);
    await expect(card(waiting)).toHaveCount(0);

    // It is kept with the chat: a reload finds it done, behind the Status filter.
    await page.reload();
    await button("Tasks").click();
    await expect(page.getByRole("region").first()).toBeVisible();
    await expect(card(waiting)).toHaveCount(0);
    await button("Filter tasks").click();
    await page.getByRole("option", { name: "Status", exact: true }).click();
    await expect(page.getByRole("option", { name: "Completed", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "Done", exact: true }).click();
    await expect(card(done)).toHaveCount(1);
    await expect(waiting).toHaveCount(0);
    await card(done).hover();
    await shot("task-done-filter");
    // A done task can be moved back.
    await done.getByRole("button", { name: "Move back to Needs you: Draft the notes" }).click();
    await expect(card(done)).toHaveCount(0);
    await button("Change status filter, Done").click();
    await page.getByRole("option", { name: "All statuses", exact: true }).click();
    await expect(card(waiting)).toHaveCount(1);

    // Done again, then a new turn in the chat brings the task back by itself.
    await card(waiting).hover();
    await waiting.getByRole("button", { name: "Mark done: Draft the notes" }).click();
    await expect(card(waiting)).toHaveCount(0);
    await button("Filter tasks").click();
    await page.getByRole("option", { name: "Status", exact: true }).click();
    await page.getByRole("option", { name: "Done", exact: true }).click();
    await card(done).getByRole("button").first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Open chat" }).click();
    await page.getByRole("textbox", { name: "Message Codex" }).fill("One more pass");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("One more pass");
    await button("Tasks").click();
    await button("Change status filter, Done").click();
    await page.getByRole("option", { name: "All statuses", exact: true }).click();
    await expect(card(waiting)).toHaveCount(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("groups count inactive tasks on the header and only fold when they hold something", async ({
  page,
}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-task-groups-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const waiting = page.getByRole("region", { name: "Needs you", exact: true });
  const capture = async (state: string) => {
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({
        path: info.outputPath(`task-groups-${state}-${theme}.png`),
        animations: "disabled",
      });
    }
    await page.emulateMedia({ colorScheme: "light" });
  };
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    for (const prompt of ["question", "Please approve the test command"]) {
      await button("New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(prompt);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await page.clock.install();
    await button("Tasks").click();
    const header = waiting.getByRole("button", { name: /^Needs you/ });
    await expect(header).toHaveText(/^Needs you\s*2$/);
    await expect(waiting.locator("[data-session-card]")).toHaveCount(2);
    // Nothing is in progress: no In progress group. Done is never a group of the page.
    await expect(page.getByRole("region", { name: "In progress", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Done", exact: true })).toHaveCount(0);
    await capture("waiting");

    // A week later both are inactive: the header says so and opens them itself.
    await page.clock.fastForward(8 * 24 * 60 * 60 * 1000);
    await expect(header).toHaveText(/^Needs you\s*0\s*2 inactive$/);
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText(/Inactive for/)).toHaveCount(0);
    await expect(waiting.locator("[data-session-card]")).toHaveCount(0);
    await capture("inactive");
    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "true");
    await expect(waiting.locator("[data-session-card]")).toHaveCount(2);
    await expect(waiting.getByRole("button", { name: /inactive/ })).toHaveCount(1);
    await capture("inactive-open");
    // Answer both: an agent left waiting counts against the eight the machine runs at once.
    await page.clock.resume();
    await waiting.locator("[data-session-card]").getByRole("button").first().click();
    const review = page.getByRole("dialog", { name: "Review Needs you item" });
    // Marking one done closes the review rather than stepping to the next, so Undo is in reach.
    await expect(review).toContainText("1 of 2");
    await review.getByRole("button", { name: "Mark done", exact: true }).click();
    await expect(review).toHaveCount(0);
    await button("Undo").click();
    await waiting.locator("[data-session-card]").getByRole("button").first().click();
    for (let left = 2; left > 0; left -= 1) {
      // The one brought back by Undo may be listed first or second.
      await expect(review).toContainText(`of ${left}`);
      const allow = review.getByRole("button", { name: /^Allow once/ });
      if (await allow.count()) await allow.click();
      else {
        await review.getByRole("radio", { name: "Blue Use blue" }).click();
        await button("Confirm").click();
      }
    }
    await expect(review).toHaveCount(0);
    // Answered, they finish and wait to be marked done.
    await expect(waiting.getByRole("button", { name: /^Mark done:/ })).toHaveCount(2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("answer a personal task and follow up in the same session without a team", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const directory = await mkdtemp(join(tmpdir(), "concors-personal-"));
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/team/")) requests.push(r.url());
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await managedHost(page);
    await page.goto("/");
    await seedProject(page, "Personal studio", directory);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    // A second agent is busy on the same machine. It has its own card even while
    // the first one needs an answer, and opening it returns to the original pane.
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("hold this stream");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("Hello from");
    await button("Tasks").click();
    // List rows line up from one group to the next, though only some have a Mark done button:
    // side by side when wide, stacked when narrow.
    for (const width of [1360, 900]) {
      await page.setViewportSize({ width, height: 850 });
      await page.screenshot({ path: info.outputPath(`aligned-${width}.png`) });
      for (const part of ["[data-task-title]", "[data-task-summary]", "time"]) {
        const edges = async () => {
          const boxes = await Promise.all(
            ["Needs you", "In progress"].map((name) =>
              page
                .getByRole("region", { name, exact: true })
                .locator("[data-session-card]")
                .first()
                .locator(part)
                .boundingBox(),
            ),
          );
          // The time ends at the same place; the rest starts at the same place.
          return boxes.map((box) => box && (part === "time" ? box.x + box.width : box.x));
        };
        await expect
          .poll(
            async () => {
              const [first, second] = await edges();
              return first == null || second == null ? null : Math.abs(first - second);
            },
            { message: `${part} at ${width}px` },
          )
          .toBeLessThan(1);
      }
    }
    // The phone's stylesheet gives every button 44px to tap, Mark done included. Rows without
    // the button keep that much room too, so titles start at the same place in both groups.
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Collapse sidebar").click();
    const phone = await page.addStyleTag({ path: "apps/desktop/src/mobile/mobile.css" });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const part of ["[data-task-title]", "[data-task-summary]"]) {
        const starts = await Promise.all(
          ["Needs you", "In progress"].map(async (name) => {
            const row = page
              .getByRole("region", { name, exact: true })
              .locator("[data-session-card]")
              .first();
            return (await row.locator(part).boundingBox())?.x;
          }),
        );
        const [first = NaN, second = NaN] = starts;
        expect(Math.abs(first - second), `${part} on a phone`).toBeLessThan(1);
      }
      await page.screenshot({ path: info.outputPath(`aligned-phone-${scheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: "light" });
    await phone.evaluate((style) => style.remove());
    await button("Expand sidebar").click();
    await page.setViewportSize({ width: 1360, height: 850 });
    // A working row's clock sits on the same line as its title.
    const lines = await page.locator("[data-session-card]").evaluateAll((rows) =>
      rows.map((row) =>
        ["[data-task-title] .truncate", "time"].map((part) => {
          const box = row.querySelector(part)?.getBoundingClientRect();
          return box ? box.y + box.height / 2 : NaN;
        }),
      ),
    );
    for (const [title = NaN, age = NaN] of lines) expect(Math.abs(title - age)).toBeLessThan(0.5);
    // A phone-wide window keeps no column clear of the bot launcher: rows reach the right edge,
    // and at the end of the scroll the last row and its button sit above the launcher.
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Collapse sidebar").click();
    const rows = page.locator("[data-session-card]");
    // The sidebar slides away first.
    await expect.poll(async () => (await rows.first().boundingBox())?.x).toBeLessThan(40);
    const edge = async (row: Locator) => {
      const box = await row.boundingBox();
      return box ? { right: box.x + box.width, bottom: box.y + box.height } : null;
    };
    for (const row of await rows.all())
      expect(390 - ((await edge(row))?.right ?? 0)).toBeLessThan(40);
    await page.screenshot({ path: info.outputPath("tasks-phone-width.png") });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: info.outputPath("tasks-phone-width-dark.png") });
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 300 });
    await rows.last().evaluate((row) => {
      for (let el = row.parentElement; el; el = el.parentElement) el.scrollTop = el.scrollHeight;
    });
    const launcher = await page.locator("[data-bot-dock] button").last().boundingBox();
    expect(launcher).not.toBeNull();
    expect((await edge(rows.last()))?.bottom).toBeLessThanOrEqual(launcher?.y ?? 0);
    await page.screenshot({ path: info.outputPath("tasks-phone-end.png") });
    await button("Expand sidebar").click();
    await page.setViewportSize({ width: 1360, height: 850 });
    await button("Display options").click();
    await button("Board").click();
    const working = page.getByRole("region", { name: "In progress", exact: true });
    const busy = working.getByRole("button").filter({ hasText: "hold this stream" });
    await expect(busy).toHaveCount(1);
    await expect(working).toContainText("Working for");
    await expect(working).toContainText("This computer");
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    await expect(waiting).toContainText("Which color?");
    await page.screenshot({ path: info.outputPath("personal-board.png") });
    await busy.hover();
    // Work in progress cannot be marked done.
    await expect(working.getByRole("button", { name: /^Mark done:/ })).toHaveCount(0);
    await busy.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Write follow-up" })).toHaveCount(0);
    await expect(dialog.getByLabel("Message this session")).toHaveValue("");
    await expect(dialog.getByText("In progress", { exact: true })).toBeVisible();
    await captureTaskPopup(page, info, "working");
    await page.getByRole("dialog").getByRole("button", { name: "Open chat" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-team-page]")).toHaveCount(0);
    await expect(page.getByRole("log")).toContainText("hold this stream");
    await button("Tasks").click();
    await button("Display options").click();
    await button("List").click();
    await waiting.getByRole("button").filter({ hasText: "Personal studio" }).click();
    await expect(dialog.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    // A question can be marked done from its review too, as from its row.
    await expect(dialog.getByRole("button", { name: "Mark done", exact: true })).toBeVisible();
    await captureTaskPopup(page, info, "needs-you");
    await page.screenshot({ path: info.outputPath("answer.png") });
    await dialog.getByRole("radio", { name: "Blue Use blue" }).click();
    await button("Confirm").click();
    await expect(dialog).toHaveCount(0);
    // The answered session finished: its result waits in Needs you.
    const closed = waiting
      .locator("[data-session-card]")
      .filter({ hasNotText: "Which color?" })
      .first();
    await closed.getByRole("button").filter({ hasText: "Personal studio" }).click();
    await dialog.getByLabel("Message this session").fill("hello again");
    await dialog.getByRole("button", { name: "Send to session" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Message sent" })).toBeVisible();
    await expect(waiting).not.toContainText("Which color?");
    await expect(button("New personal channel")).toHaveCount(0);
    await closed.getByRole("button").filter({ hasText: "Personal studio" }).click();
    await dialog.getByRole("button", { name: "Open chat" }).click();
    await expect(page.getByRole("log")).toContainText("hello again");
    await button("Tasks").click();
    await busy.click();
    await page.getByRole("dialog").getByRole("button", { name: "Open chat" }).click();
    await button("Interrupt agent").click();
    await button("Tasks").click();
    await expect(waiting.getByRole("button", { name: "Continue chat" })).toHaveCount(0);
    // The stopped chat is a request, ahead of the finished turn.
    await waiting.getByRole("button").filter({ hasText: "Personal studio" }).first().click();
    await expect(dialog).toContainText("Work stopped.");
    await expect(dialog).toContainText("Last update");
    await expect(dialog).toContainText("Hello from");
    await expect(dialog).toContainText("Tell the agent where to resume");
    await expect(dialog.locator("[data-machine-icon]")).toBeVisible();
    const composer = dialog.getByLabel("Message this session");
    await expect(dialog.getByRole("button", { name: /Check progress|Plan restart/ })).toHaveCount(
      0,
    );
    await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const bounds = await dialog.boundingBox();
    const input = await dialog.locator("[data-needs-you-reply]").boundingBox();
    if (!input || !bounds) throw new Error("Task dialog or composer missing");
    expect(input.x).toBeGreaterThan(bounds.x);
    expect(input.y + input.height).toBeLessThan(bounds.y + bounds.height);
    await captureTaskPopup(page, info, "interrupted");
    await expect(composer).toHaveValue("");
    await dialog.getByRole("link").click();
    await expect(page.getByRole("log")).toContainText("hold this stream");
    await expect(button("Switch machine")).toHaveCount(0);
    await button("Open project menu").click();
    await expect(page.getByRole("menuitem", { name: "Second machine", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await button("Tasks").click();
    await expect(waiting.locator("[data-session-card]")).toHaveCount(2);
    expect(requests).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("queuing a task follow-up confirms delivery without answering the question", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-queued-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Website", directory, { initialPane: "default" });
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    await button("Tasks").click();
    const card = page.locator("[data-session-card]").filter({ hasText: "Which color?" });
    await card.getByRole("button").filter({ hasText: "Website" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Message this session").fill("Check the page after that");
    await dialog.getByRole("button", { name: "Queue follow-up" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Message queued" })).toBeVisible();
    await expect(card).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("failed sessions open from the card on the board and in the list", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-failed-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Website", directory, { initialPane: "default" });
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Please fail this");
    await button("Send message").click();
    await button("Tasks").click();
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    for (const view of ["Board", "List"]) {
      await button("Display options").click();
      await button(view).click();
      const card = waiting
        .getByRole("button")
        .filter({ hasText: "Check the error and decide whether to retry" });
      await expect(card).toBeVisible();
      await expect(waiting.getByRole("button", { name: "Check error" })).toHaveCount(0);
      await card.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Your request");
      await expect(dialog).toContainText("Fixture failure");
      await expect(dialog).toContainText("Send a revised request");
      await expect(dialog.getByRole("button", { name: "Try again" })).toBeEnabled();
      await button("More actions").click();
      await page.getByRole("menuitem", { name: "Show details" }).click();
      await expect(dialog.locator("[data-overview-review-details]")).toContainText(
        "Fixture failure",
      );
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const [width, refused] of [
  [1280, false],
  [390, false],
  [1280, true],
  [390, true],
] as const)
  test(`a failed task can be tried again when its message is far back${refused ? " and the machine refuses to find it at first" : ""} at ${width}px`, async ({
    page,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-failed-far-"));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const prompt = "Please fail after 250 steps";
    const sent: string[] = [];
    let refusing = false;
    let refusals = 0;
    let held: (() => void)[] | undefined;
    try {
      await signedIn(page);
      await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
        const daemon = client.connectToServer();
        client.onMessage((raw) => {
          const message = JSON.parse(String(raw));
          if (message.type === "agent.request" && message.operation.kind === "send")
            sent.push(message.operation.text);
          const asks =
            message.type === "agent.request" && message.operation.kind === "list-messages";
          if (asks && held) held.push(() => daemon.send(raw));
          else if (asks && refusing) {
            refusals++;
            const outcome = { status: "error", message: "The machine didn’t answer." };
            client.send(
              JSON.stringify({ type: "agent.result", requestId: message.requestId, outcome }),
            );
          } else daemon.send(raw);
        });
      });
      await page.goto("/");
      await seedProject(page, "Website", directory, { initialPane: "default" });
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(prompt);
      await button("Send message").click();
      await button("Tasks").click();
      const waiting = page.getByRole("region", { name: "Needs you", exact: true });
      const card = waiting
        .getByRole("button")
        .filter({ hasText: "Check the error and decide whether to retry" });
      await expect(card).toBeVisible();
      refusing = refused;
      // A newly opened app loads at most the chat's last 240 rows, which the steps fill.
      await page.reload();
      await button("Tasks").click();
      await page.setViewportSize({ width, height: 844 });
      await expect(card).toBeVisible();
      await card.click();
      const dialog = page.getByRole("dialog");
      const again = dialog.getByRole("button", { name: "Try again" });
      await expect(again).toBeEnabled();
      expect(sent).toEqual([prompt]);
      if (refused) {
        const asked = refusals;
        expect(asked).toBeGreaterThan(0);
        await expect(dialog.getByRole("alert")).toHaveCount(0);
        // Pressing asks for the message again, and says why when that fails too.
        await again.click();
        await expect(dialog.getByRole("alert")).toHaveText("The machine didn’t answer.");
        expect(refusals).toBe(asked + 1);
        await expect(again).toBeEnabled();
        // Closing the review while the machine is still looking sends nothing once it answers.
        held = [];
        await again.click();
        await expect.poll(() => held?.length).toBe(1);
        await dialog.getByRole("button", { name: "Close review" }).click();
        held.forEach((answer) => answer());
        held = undefined;
        await page.waitForTimeout(1_000);
        expect(sent).toEqual([prompt]);
        await card.click();
        await expect(again).toBeEnabled();
        refusing = false;
      }
      await again.click();
      await expect.poll(() => sent).toEqual([prompt, prompt]);
      // The second turn fails too, and nothing more is sent without another press.
      await expect(card).toBeVisible();
      expect(sent).toEqual([prompt, prompt]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

for (const width of [1280, 390])
  test(`a failed task shows it is still looking for its message while the machine is silent at ${width}px`, async ({
    page,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-failed-silent-"));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const prompt = "Please fail after 250 steps";
    const sent: string[] = [];
    let silent: string[] = [];
    let held: { answer: () => void; refuse: () => void }[] = [];
    try {
      await signedIn(page);
      await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
        const daemon = client.connectToServer();
        client.onMessage((raw) => {
          const message = JSON.parse(String(raw));
          const kind = message.type === "agent.request" ? message.operation.kind : "";
          if (kind === "send") sent.push(message.operation.text);
          if (!silent.includes(kind)) return daemon.send(raw);
          const outcome = { status: "error", message: "The machine didn’t answer." };
          const refusal = { type: "agent.result", requestId: message.requestId, outcome };
          held.push({
            answer: () => daemon.send(raw),
            refuse: () => client.send(JSON.stringify(refusal)),
          });
        });
      });
      await page.goto("/");
      await seedProject(page, "Website", directory, { initialPane: "default" });
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(prompt);
      await button("Send message").click();
      await button("Tasks").click();
      const card = page
        .getByRole("region", { name: "Needs you", exact: true })
        .getByRole("button")
        .filter({ hasText: "Check the error and decide whether to retry" });
      await expect(card).toBeVisible();
      const dialog = page.getByRole("dialog");
      const again = dialog.getByRole("button", { name: "Try again" });
      const finding = dialog.getByRole("status").filter({ hasText: "Finding message…" });
      const open = async (kinds: string[]) => {
        silent = kinds;
        held = [];
        await page.setViewportSize({ width: 1280, height: 844 });
        await page.reload();
        await button("Tasks").click();
        await page.setViewportSize({ width, height: 844 });
        await card.click();
        await expect(finding).toBeVisible();
        await expect(again).toBeDisabled();
        await expect(again).toHaveAttribute("aria-busy", "true");
        expect(held.length).toBeGreaterThan(0);
      };

      // Not even the chat's latest page comes: once that fails, the button waits for a press.
      await open(["read", "list-messages"]);
      held.forEach(({ refuse }) => refuse());
      await expect(again).toBeEnabled();
      await expect(finding).toHaveCount(0);
      held = [];
      await again.click();
      await expect(finding).toBeVisible();
      await expect(again).toBeDisabled();
      held.forEach(({ refuse }) => refuse());
      await expect(dialog.getByRole("alert")).toHaveText("The machine didn’t answer.");
      await expect(finding).toHaveCount(0);

      // Only the lookup is slow: its answer makes the button ready and sends nothing by itself.
      await open(["list-messages"]);
      silent = [];
      held.forEach(({ answer }) => answer());
      await expect(again).toBeEnabled();
      await expect(finding).toHaveCount(0);
      expect(sent).toEqual([prompt]);
      await again.click();
      await expect.poll(() => sent).toEqual([prompt, prompt]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

test("filter sessions, step through requests and mark a reviewed result done", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const first = await mkdtemp(join(tmpdir(), "concors-session-"));
  const second = await mkdtemp(join(tmpdir(), "concors-session-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tasks = page.locator("[data-team-page]");
  const waiting = tasks.getByRole("region", { name: "Needs you", exact: true });
  const done = tasks.getByRole("region", { name: "Done", exact: true });
  const preview = "Open PR https://github.com/example/project/pull/42 and approve it.";
  const operations: string[] = [];
  let rejectDismiss = false;
  try {
    await signedIn(page);
    await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
      const server = client.connectToServer();
      client.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        if (message.type === "agent.request") {
          operations.push(message.operation.kind);
          if (rejectDismiss && message.operation.kind === "done") {
            rejectDismiss = false;
            client.send(
              JSON.stringify({
                type: "agent.result",
                requestId: message.requestId,
                outcome: { status: "error", message: "Could not change this task." },
              }),
            );
            return;
          }
        }
        server.send(raw);
      });
      server.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        if (message.type !== "supervisor.result" || !message.outcome.briefs) {
          client.send(raw);
          return;
        }
        for (const brief of message.outcome.briefs) {
          if (brief.prompt === "question") {
            brief.task = {
              title: "Checkout color",
              oneLiner: "Where should the blue theme apply?",
              summary:
                "The checkout preview is blue. The rest of the site still uses the neutral theme.",
            };
            brief.recommendedStepId = "blue";
            brief.nextSteps = [
              {
                id: "blue",
                label: "Update checkout only",
                reply: "Apply blue to checkout and leave the rest of the site unchanged.",
              },
              {
                id: "site",
                label: "Update the whole site",
                reply: "Apply the same blue theme to all pages.",
              },
            ];
          }
          if (brief.reply.includes("All checks passed."))
            brief.reply += `\n\n**Results**\n\n- Tests completed.\n- Delivery remains unverified.\n\n${preview}\n\n![preview](https://example.invalid/preview.png)`;
        }
        client.send(JSON.stringify(message));
      });
    });
    await page.goto("/");
    for (const [name, dir, text] of [
      ["Website", first, "question"],
      ["Desktop", second, "Please approve the test command"],
    ] as const) {
      await seedProject(page, name, dir, { initialPane: "default" });
      await chooseProvider(page);
      await fillReadyDraft(page, text);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    const cards = waiting.locator("[data-session-card]");
    await expect(cards).toHaveCount(2);
    await expect(tasks.getByRole("region", { name: "Ready for review", exact: true })).toHaveCount(
      0,
    );
    // Nothing is in progress, so the list leaves that group out.
    await expect(tasks.getByRole("region", { name: "In progress", exact: true })).toHaveCount(0);
    // Done is never a group of the page.
    await expect(done).toHaveCount(0);
    await button("Display options").click();
    await expect(button("List")).toHaveAttribute("aria-pressed", "true");
    await captureTaskPopup(page, info, "task-display");
    await page.keyboard.press("Escape");
    await expect(waiting.locator("[data-task-project]")).toHaveText(["Desktop", "Website"]);
    await expect(waiting.locator("[data-task-summary]")).toHaveText([
      "Decide whether to run “pnpm test”",
      "Which color?",
    ]);
    await expect(waiting.getByRole("button", { name: /^(Blue|Allow once)$/ })).toHaveCount(0);
    let left = -1;
    for (const column of ["owner", "title", "summary"]) {
      const bounds = await waiting
        .locator(`[data-task-${column}]`)
        .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().x));
      const [first, second] = bounds;
      if (first === undefined) throw new Error(`Missing task column: ${column}`);
      expect(first).toBe(second);
      expect(first).toBeGreaterThan(left);
      left = first;
    }
    const projectAndAge = await waiting.locator("[data-task-project]").evaluateAll((pills) =>
      pills.map((pill) => {
        const row = pill.closest("button");
        const age = row?.querySelector("time");
        if (!row || !age) throw new Error("Missing task age");
        const project = pill.getBoundingClientRect();
        const time = age.getBoundingClientRect();
        return {
          left: project.left,
          right: project.right,
          ageRight: time.right,
          gap: time.left - project.right,
          columnGap: parseFloat(getComputedStyle(row).columnGap),
        };
      }),
    );
    const [firstPill, secondPill] = projectAndAge;
    expect(firstPill?.right).toBe(secondPill?.right);
    expect(firstPill?.ageRight).toBe(secondPill?.ageRight);
    for (const pill of projectAndAge) {
      expect(pill.left).toBeGreaterThan(left);
      expect(pill.gap).toBeGreaterThanOrEqual(pill.columnGap);
      expect(pill.gap).toBeLessThanOrEqual(2 * pill.columnGap);
    }
    await captureTaskPopup(page, info, "personal-task-list");
    await waiting.getByRole("button").filter({ hasText: "Desktop" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("1 of 2");
    await expect(dialog).toContainText("pnpm test");
    await button("More actions").click();
    await page.getByRole("menuitem", { name: "Show command" }).click();
    await expect(dialog.locator("[data-overview-review-details]")).toContainText("pnpm test");
    await button("Next item").click();
    await expect(dialog).toContainText("2 of 2");
    await expect(dialog).toContainText("Which color?");
    await expect(button("More actions")).toHaveCount(0);
    await button("Previous item").click();
    await expect(dialog).toContainText("1 of 2");
    await button("Close review").click();
    await button("Filter tasks").click();
    await captureTaskPopup(page, info, "task-filters");
    await page.getByRole("option", { name: "Project", exact: true }).click();
    await page.getByRole("option", { name: "Website" }).click();
    await expect(waiting).not.toContainText("Desktop");
    await button("Display options").click();
    await button("List").click();
    await page.reload();
    await button("Tasks").click();
    await button("Display options").click();
    await expect(button("List")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(button("Change project filter, Website")).toBeVisible();
    await expect(cards).toHaveCount(1);
    await expect(waiting.locator("[data-task-project]")).toHaveText("Website");
    await expect(waiting.locator("[data-task-project]")).toBeVisible();
    await captureTaskPopup(page, info, "filtered-list");
    await button("Display options").click();
    await button("Board").click();
    await expect(waiting.locator("[data-task-project]")).toHaveText("Website");
    await expect(waiting.locator("[data-task-project]")).toBeVisible();
    await waiting.getByRole("button", { name: "Blue", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(waiting).not.toContainText("Which color?");
    await expect(waiting).toContainText("Website");
    await button("Change project filter, Website").click();
    await page.getByRole("option", { name: "All projects" }).click();
    await button("Display options").click();
    await button("Board").click();
    // A cold start with Needs you selected must still fetch finished turns to discover choices.
    await button("Filter tasks").click();
    await page.getByRole("option", { name: "Status", exact: true }).click();
    await page.getByRole("option", { name: "Needs you", exact: true }).click();
    await page.reload();
    await button("Tasks").click();
    await expect(waiting).toContainText("Where should the blue theme apply?");
    await button("Change status filter, Needs you").click();
    await page.getByRole("option", { name: "All statuses", exact: true }).click();
    // The outstanding approval stays ahead of the more recent proposal.
    await expect(waiting.locator("[data-task-project]")).toHaveText(["Desktop", "Website"]);
    await expect(waiting.getByRole("heading")).toHaveAccessibleName("Needs you 2");
    await waiting.getByRole("button", { name: "Allow once" }).click();
    // The approved turn finishes and still waits for the person: nothing completes by itself.
    await expect(waiting.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    const row = (name: string) => waiting.locator("[data-session-card]").filter({ hasText: name });
    await expect(row("Desktop")).toContainText("The fixture test suite finished.");
    await expect(done).toHaveCount(0);
    await row("Desktop").getByRole("button").first().click();
    await expect(dialog.getByRole("group", { name: "Next steps" })).toHaveCount(0);
    await expect(dialog).toContainText(preview);
    await expect(dialog.locator("[data-task-markdown] strong")).toHaveText("Results");
    await expect(dialog.locator("[data-task-markdown] li")).toHaveCount(2);
    await expect(dialog.locator("[data-task-markdown] img")).toHaveCount(0);
    const draft = dialog.getByLabel("Message this session");
    const beforeDraft = operations.length;
    await expect(
      dialog.getByRole("button", { name: /Verify delivery|Suggest next steps|Check the numbers/ }),
    ).toHaveCount(0);
    await expect(draft).toHaveValue("");
    expect(operations.slice(beforeDraft).filter((kind) => kind !== "read")).toEqual([]);
    await expect(dialog.getByRole("link")).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: /^(Open PR|Approve|Approve it)$/i }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: "Open chat" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("log")).toContainText("All checks passed.");
    await button("Tasks").click();
    // Reading the result does not close the task.
    await expect(row("Desktop")).toHaveCount(1);

    await row("Website").getByRole("button").first().click();
    await expect(dialog.getByText("Ready for review", { exact: true })).toHaveCount(0);
    await expect(dialog.locator("[data-task-project]")).toHaveText("Website");
    await expect(dialog.locator("[data-task-owner] svg")).toBeVisible();
    await expect(
      dialog.locator("[data-overview-review-actions]").getByRole("button", { name: "Open chat" }),
    ).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Update checkout only" })).toBeEnabled();
    await captureTaskPopup(page, info, "ready-for-review");
    const mark = dialog.getByRole("button", { name: "Mark done", exact: true });
    rejectDismiss = true;
    await mark.click();
    await expect(dialog.getByRole("alert")).toHaveText("Could not change this task.");
    await expect(mark).toBeEnabled();
    const beforeDone = operations.length;
    await mark.click();
    await expect(dialog).toHaveCount(0);
    await expect(row("Website")).toHaveCount(0);
    expect(operations.slice(beforeDone).filter((kind) => kind !== "read")[0]).toBe("done");
    // Done is behind the Status filter, where the task still opens.
    await button("Filter tasks").click();
    await page.getByRole("option", { name: "Status", exact: true }).click();
    await page.getByRole("option", { name: "Done", exact: true }).click();
    await expect(done).toContainText("Website");
    await expect(done).not.toContainText("Desktop");
    await done.getByRole("button").filter({ hasText: "Website" }).first().click();
    await expect(dialog.getByText("Done", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Mark done", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Request update" })).toHaveCount(0);
    await expect(dialog.getByLabel("Message this session")).toHaveValue("");
    await captureTaskPopup(page, info, "done");
    await dialog.getByRole("button", { name: "Close task" }).click();
    await expect(tasks).toBeVisible();
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});

test("the Tasks filter keeps the project legible alongside its machine", async ({ page }, info) => {
  test.setTimeout(90_000);
  const project = "Concors Desktop";
  await signedIn(page);
  await managedHost(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  for (const options of [{}, { url: "ws://127.0.0.1:7430/ws" }]) {
    await seedProject(page, project, process.cwd(), options);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
  }
  await button("Tasks").click();
  const selected = button(`Change project filter, ${project}, Second machine`);
  const option = page.getByRole("option", { name: `${project} Second machine` });
  const cards = page.locator("[data-session-card]");
  const everything = await cards.count();
  await button("Filter tasks").click();
  await page.getByRole("option", { name: "Machine", exact: true }).click();
  await page.getByRole("option", { name: "Second machine", exact: true }).click();
  await expect.poll(() => cards.count()).toBeLessThan(everything);
  await expect(cards).not.toHaveCount(0);
  await page.reload();
  await button("Tasks").click();
  await button("Change machine filter, Second machine").click();
  await page.getByRole("option", { name: "All machines" }).click();
  await button("Filter tasks").click();
  await page.getByRole("option", { name: "Project", exact: true }).click();
  await option.click();
  await expect(selected).toBeVisible();
  const projectText = selected.getByText(project, { exact: true });
  const clipped = (label: Locator) => label.evaluate((node) => node.scrollWidth > node.clientWidth);
  await page.setViewportSize({ width: 640, height: 740 });
  await expect
    .poll(() => clipped(page.getByRole("heading", { name: "Tasks", level: 2 })))
    .toBe(false);
  await expect.poll(() => clipped(projectText)).toBe(false);
  await page.screenshot({ path: info.outputPath("filter-narrow.png"), animations: "disabled" });
  await selected.hover();
  const tooltip = page.getByRole("tooltip", { name: `${project}, Second machine` });
  await expect(tooltip).toBeVisible();
  await page.screenshot({ path: info.outputPath("filter-tooltip.png"), animations: "disabled" });
  await selected.click();
  await expect(tooltip).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(selected).toBeFocused();
  await page.setViewportSize({ width: 1100, height: 740 });
  await expect
    .poll(() => clipped(selected.getByText("Second machine", { exact: true })))
    .toBe(false);
  await page.screenshot({ path: info.outputPath("filter-dark.png"), animations: "disabled" });
  await button("Display options").click();
  const displayPanel = page.getByRole("dialog", { name: "Display options" });
  await expect(displayPanel).toBeVisible();
  await page.screenshot({
    path: info.outputPath("filtered-toolbar.png"),
    animations: "disabled",
    clip: { x: 0, y: 0, width: 1100, height: 440 },
  });
  await page.keyboard.press("Escape");
  await expect(displayPanel).toBeHidden();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.screenshot({ path: info.outputPath("filter-light.png"), animations: "disabled" });
  await selected.click();
  await expect(option).toHaveAttribute("data-checked", "true");
  await page.screenshot({ path: info.outputPath("filter-open-light.png"), animations: "disabled" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: info.outputPath("filter-open-dark.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(selected).toBeFocused();
});

test("confirming a request advances the review in place and closes it after the last answer", async ({
  page,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-review-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Review", dir);
    for (const text of ["Please approve the test command EXPLAIN-PICK", "question"]) {
      await button("New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await fillReadyDraft(page, text);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    // The column says the card needs the person, so only the popup wears the pill.
    const card = page.locator("[data-session-card]").filter({ hasText: "Which color?" });
    await expect(card.locator("[data-needs-you-pill]")).toHaveCount(0);
    await card.getByRole("button").filter({ hasText: "Which color?" }).click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog.locator("[data-needs-you-pill]")).toHaveText("Needs you");
    await expect(dialog).toContainText("1 of 2");
    await expect(button("Confirm")).toBeDisabled();
    // The project opens the chat, over the title; 24 in from the card's edges, 24 over the answer.
    const place = async (item: Locator) => {
      const box = await item.boundingBox();
      if (!box) throw new Error("Not in the popup");
      return { top: box.y, bottom: box.y + box.height, left: box.x, right: box.x + box.width };
    };
    await dialog.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
    const popup = await place(dialog.locator("[data-needs-you-popup]"));
    const link = await place(dialog.getByRole("link", { name: "Review", exact: true }));
    const title = await place(dialog.getByRole("heading", { name: "Which color?" }));
    const rows = dialog.getByRole("radio");
    const confirm = await place(button("Confirm"));
    expect(Math.round(title.top - link.bottom)).toBe(8);
    expect(Math.round(link.left - popup.left)).toBe(24);
    expect(Math.round((await place(rows.nth(1))).top - (await place(rows.nth(0))).bottom)).toBe(8);
    expect(Math.round(confirm.top - (await place(rows.last())).bottom)).toBe(24);
    expect(Math.round(popup.right - confirm.right)).toBe(24);
    expect(Math.round(popup.bottom - confirm.bottom)).toBe(24);
    await page.keyboard.press("b");
    const other = dialog.getByRole("textbox", { name: "Other answer: Which color?" });
    const custom = dialog.getByRole("radio", { name: "Something else" });
    await expect(custom).toBeFocused();
    await expect(other).toHaveValue("");
    await other.focus();
    await other.pressSequentially("ab");
    await expect(other).toHaveValue("ab");
    await custom.press("ArrowUp");
    await expect(dialog.getByRole("radio", { name: "Blue Use blue", checked: true })).toBeFocused();
    // Geometry must settle immediately even when a key arrives during the opening zoom.
    await expect(dialog).toHaveCSS("transition-property", "none");
    await dialog.evaluate(async (node) => {
      await Promise.all(node.getAnimations().map((animation) => animation.finished));
    });
    const top = (await button("Close review").boundingBox())?.y;
    await page.keyboard.press("Enter");
    await expect(dialog).toContainText("1 of 1");
    await expect(dialog).toContainText("It wants to check the desktop build");
    // The suggested answer is marked on its button, with no line of its own.
    await expect(dialog.getByRole("button", { name: "Allow once Recommended" })).toBeEnabled();
    await expect(dialog).not.toContainText("My pick");
    await expect(dialog).not.toContainText("pnpm test");
    await button("More actions").click();
    await page.getByRole("menuitem", { name: "Show command" }).click();
    await expect(dialog).toContainText("pnpm test");
    await expect.poll(async () => (await button("Close review").boundingBox())?.y).toBe(top);
    await dialog.getByRole("button", { name: "Allow once" }).click();
    await expect(dialog).toHaveCount(0);
    // The answered turns go on; nothing is left to approve.
    await expect(
      page.getByRole("region", { name: "Needs you" }).getByRole("button", { name: "Allow once" }),
    ).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a suggested answer waits for Tab and a recommendation still needs confirmation", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const dir = await mkdtemp(join(tmpdir(), "concors-task-hint-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    for (const text of ["question EXPLAIN-CHOICE", "primitive-open-question"]) {
      await button("New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await fillReadyDraft(page, text);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    await button("Display options").click();
    await button("List").click();
    await page
      .locator("[data-session-card] button")
      .filter({ hasText: "What should the release be called?" })
      .click();
    await expect(dialog).toContainText("1 of 2");
    const field = dialog.getByRole("textbox", { name: "What should the release be called?" });
    await expect(field).toHaveAttribute("placeholder", "Winter update");
    await expect(field).toHaveValue("");
    await expect(button("Confirm")).toBeDisabled();
    await page.screenshot({ path: info.outputPath("suggestion.png") });
    await field.press("Tab");
    await expect(field).toHaveValue("Winter update");
    await field.fill("December");
    await button("Confirm").click();
    await expect(dialog).toContainText("1 of 1");
    await expect(
      dialog.getByRole("radio", { name: /Blue Recommended/, checked: true }),
    ).toBeVisible();
    await expect(dialog).not.toContainText("My pick");
    await page.setViewportSize({ width: 940, height: 310 });
    await expect(button("Confirm")).toBeInViewport();
    await button("Confirm").click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a long command can be declined in the review but has no board shortcut", async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-review-command-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page
      .getByRole("textbox", { name: "Message Codex" })
      .fill("Please approve the long command");
    await button("Send message").click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    await button("Tasks").click();
    const card = page.locator("[data-session-card]");
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    const request = await card.locator("[data-task-summary]").innerText();
    expect(request).not.toBe("");
    await card.getByRole("button").filter({ hasText: "Studio" }).click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog).toContainText("echo TIMEOUT");
    await expect(dialog).toContainText("Runs in");
    await expect(dialog.getByRole("button", { name: "Allow once" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Decline" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Needs you" })).not.toContainText(request);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("task display options change the results and filters combine across fields", async ({
  page,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-task-controls-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const option = (name: string) => page.getByRole("option", { name, exact: true });
  const cards = page.locator("[data-session-card]");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    for (const prompt of ["question", "Please approve the test command"]) {
      await button("New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(prompt);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    await button("Display options").click();
    await page.getByRole("switch", { name: "Show empty groups" }).click();
    await expect(page.getByRole("region", { name: "In progress" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Grouping" }).click();
    await option("Project").click();
    await expect(
      page.getByRole("region", { name: "Studio" }).locator("[data-session-card]"),
    ).toHaveCount(2);
    await page.getByRole("combobox", { name: "Ordering" }).click();
    await option("Title").click();
    const titles = cards.locator("[data-task-title]");
    await expect(titles.first()).toContainText("Please approve");
    await button("Reverse order").click();
    await expect(titles.first()).toContainText("question");
    for (const key of ["Summary", "Agent", "Project", "Age", "Machine"]) await button(key).click();
    await expect(
      cards.locator("[data-task-summary],[data-task-owner],[data-task-project],time"),
    ).toHaveCount(0);
    await expect(cards.first()).toContainText("This computer");
    await expect(titles.first()).toBeVisible();
    await page.keyboard.press("Escape");
    await button("Filter tasks").click();
    await page.getByPlaceholder("Add filter…").fill("cod");
    await option("Codex").click();
    await expect(button("Change agent filter, Codex")).toBeVisible();
    await button("Filter tasks").click();
    await option("Machine").click();
    await option("This computer").click();
    await expect(cards).toHaveCount(2);
    await button("Filter tasks").click();
    await option("Status").click();
    await option("In progress").click();
    await expect(cards).toHaveCount(0);
    await button("Clear filters").click();
    await expect(cards).toHaveCount(2);
    await page.reload();
    await button("Tasks").click();
    await expect(titles.first()).toContainText("question");
    await expect(cards.locator("[data-task-summary]")).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
