import { managedHost } from "./support/managed-host";
import type { Page } from "@playwright/test";
import { tmpdir } from "node:os";
import {
  botAudience,
  botChoice,
  botLauncher,
  botSettings,
  chooseTemplate,
  createLocalBot,
  newBot,
  openFullBot,
  openBotList,
} from "./support/bot-dock";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";
import { expect, signedIn, test } from "./signed-in";

async function botDirectory(page: Page) {
  return openBotList(page);
}

async function expectBotAbsent(page: Page, name: string) {
  // With no bot at all the launcher says "New bot" and has no list to open.
  await expect(botLauncher(page)).toBeVisible();
  if ((await botLauncher(page).getAttribute("aria-label")) === "New bot") return;
  const dock = await botDirectory(page);
  await expect(dock.getByRole("button", { name, exact: true })).toHaveCount(0);
  await dock.getByRole("button", { name: "Close bot chats" }).click();
}

test("a personal bot runs independently of coding projects while team bots stay managed", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const writes: string[] = [];
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    if (req.method() !== "GET") {
      writes.push(new URL(req.url()).pathname);
      return route.fulfill({ status: 400, json: { message: "No managed turns in this test" } });
    }
    return route.fulfill({
      json: new URL(req.url()).pathname.endsWith("/team/")
        ? {
            personalSpaceId: "personal",
            privateBotWorkspaces: true,
            teams: [
              { id: "497141d7-7756-46ad-a1f7-5af3dc35bc70", name: "Studio", owner: "e2e-user" },
            ],
            invitations: [],
            models: ["fixture"],
            held: 0,
            spent: 0,
            micros: 0,
            turnReserve: 250000,
            ledger: [],
          }
        : {
            members: [
              { id: "e2e-user", name: "Morgan" },
              ...(new URL(req.url()).pathname.endsWith("/personal")
                ? []
                : [{ id: "other", name: "Maya" }]),
            ],
            bots: [],
            rooms: [],
            tasks: [],
            artifacts: [],
            pulls: [],
          },
    });
  });
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
  await button("Workspace: Personal").click();
  await item("Studio").click();
  const dialog = await newBot(page);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Model" })).toHaveCount(0);
  const summary = dialog.locator("[data-bot-settings-line]");
  await expect(summary).not.toContainText("teammate");
  await expect(summary).toContainText("Runs on this computer");
  await expect(summary).toContainText("No Concors credits");
  const who = dialog.getByRole("radiogroup", { name: "Who is it for" });
  await expect(who.getByRole("radio", { name: "Only me" })).toBeChecked();
  // The summary stays inside the footer on narrow windows.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (size) await page.setViewportSize(size);
  await page.screenshot({ path: testInfo.outputPath("new-bot.png"), animations: "disabled" });
  await botSettings(page);
  // Who it is for is asked on the first screen, not here.
  await expect(dialog.getByRole("combobox", { name: "Access", exact: true })).toHaveCount(0);
  const runtime = dialog.getByRole("combobox", { name: "Runs on", exact: true });
  const agent = dialog.getByRole("combobox", { name: "Agent", exact: true });
  await expect(runtime).toContainText("This computer");
  await botChoice(page, "Runs on", "Concors Cloud");
  await expect(runtime).toContainText("Concors Cloud");
  await expect(agent).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("managed-bot.png") });
  await botChoice(page, "Runs on", "This computer");
  await expect(agent).toContainText(/Codex|Claude|OpenCode/);
  await expect(dialog.getByRole("combobox", { name: "Project", exact: true })).toHaveCount(0);
  await agent.click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await chooseTemplate(page, "Writer");
  await page.screenshot({ path: testInfo.outputPath("personal-bot.png") });
  await button("Create bot").click();
  await expect(button("Workspace: Studio")).toBeVisible();
  const row = page.locator("[data-window-band] [data-page-header]");
  await expect(row.getByRole("heading", { name: "writer", exact: true })).toBeVisible();
  // Its avatar and name float at the panel's top.
  await expect(page.locator("[data-agent-header] [data-agent-name]")).toHaveText("writer");
  await expect(button("Open in project")).toHaveCount(0);
  const prompt = page.getByPlaceholder("Message @writer");
  await expect(prompt).toBeInViewport();
  await expect(page.getByRole("log", { name: "Conversation" })).toBeVisible();
  await expect(button("Send message")).toBeVisible();
  await expect(button("Bot model")).toBeVisible();
  await expect(page.locator("[data-bot-greeting]")).toContainText("Hi, I’m writer.");
  await expect(page.locator("[data-bot-greeting]")).toContainText("What are we writing");
  // Its lines are one sender's bubbles in a row: the small space between each.
  const spaces = await page
    .locator("[data-bot-greeting] [data-bubble-row]")
    .evaluateAll((rows) => rows.slice(1).map((row) => getComputedStyle(row).marginTop));
  expect(spaces.length).toBeGreaterThan(0);
  expect(new Set(spaces)).toEqual(new Set(["4px"]));
  await expect(prompt).toHaveValue("");
  await expect(page.getByText("Only me", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Uses your Codex account/)).toHaveCount(0);
  await expect(
    page
      .locator(
        '[data-bot-greeting] [data-material-status="ready"], [data-bot-greeting] [data-body-glyph]',
      )
      .first(),
  ).toBeVisible({ timeout: 15000 });
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("workspace-bot.png") });
  await prompt.fill("Draft the announcement.");
  await prompt.press("Enter");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible({ timeout: 15000 });
  // Messages fade out below the name, never behind it, and the first starts 16 under it.
  const pill = await page.locator("[data-agent-name]").boundingBox();
  const log = page.getByRole("log");
  const top = (await log.boundingBox())?.y ?? 0;
  const below = Math.round((pill?.y ?? 0) + (pill?.height ?? 0) - top);
  const fade = log.locator("xpath=..");
  expect(
    await fade.evaluate((e) =>
      Math.round(parseFloat(getComputedStyle(e).getPropertyValue("--edge-inset-start"))),
    ),
  ).toBe(below);
  expect(await log.evaluate((e) => Math.round(parseFloat(getComputedStyle(e).paddingTop)))).toBe(
    below + 16,
  );
  await prompt.press("ArrowUp");
  await expect(prompt).toHaveValue("Draft the announcement.");
  await prompt.fill("");
  await page.reload();
  await openFullBot(page, "writer");
  await expect(page.locator("[data-bot-greeting]")).toHaveCount(1);
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  await button("Bot settings").click();
  await expect(page.getByRole("dialog", { name: "Bot settings" })).toContainText(
    "No Concors credits",
  );
  await expect(page.getByRole("textbox", { name: "Responsibilities", exact: true })).toHaveValue(
    "Draft and edit docs, release notes and announcements in plain, concise language.",
  );
  await button("Cancel").click();
  // A task is a separate coding chat. The bot never opens a project tab of its own.
  await button("Website").click();
  // Its chat still floats here, so the bot is not in the list as well, and comes back once the chat
  // is closed. Opening it here leaves the selected project in place.
  const projectDock = await botDirectory(page);
  const floating = projectDock.getByRole("region", { name: "writer", exact: true });
  const listed = projectDock.getByRole("button", { name: "writer", exact: true });
  await expect(floating).toBeVisible();
  await expect(projectDock.getByText("All bots are open", { exact: true })).toBeVisible();
  await expect(listed).toHaveCount(0);
  await floating.getByRole("button", { name: "Close bot chats" }).click();
  await expect(floating).toBeHidden();
  // The press on the chat put the list away.
  await botDirectory(page);
  await expect(listed).toBeVisible();
  await listed.click();
  await expect(floating.getByRole("log")).toContainText("Draft the announcement.");
  await floating.getByRole("button", { name: "Close bot chats" }).click();
  await expect(floating).toBeHidden();
  await button("New tab options").click();
  await item("New chat").click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  await button("Tasks").click();
  const done = page.getByRole("region", { name: "Completed", exact: true });
  // Completed opens by itself when the result is unread; otherwise open it.
  const completed = done.getByRole("button", { name: /^Completed/ });
  if ((await completed.getAttribute("aria-expanded")) === "false") await completed.click();
  await expect(done).toContainText("Website");
  const dock = await openBotList(page);
  await expect(
    dock.getByRole("button", { name: "writer", exact: true }),
  ).toHaveAccessibleDescription(/Private bot/);
  await dock.getByRole("button", { name: "writer", exact: true }).click();
  await expect(dock.getByRole("log")).toContainText("Draft the announcement.");
  await dock.getByPlaceholder("Message @writer").fill("Shorten this draft");
  await dock.getByPlaceholder("Message @writer").press("Enter");
  await expect(dock.getByRole("log")).toContainText("Shorten this draft");
  await button("Expand").click();
  await expect(page.getByRole("log")).toContainText("Shorten this draft");
  // Keep New bot within reach when the first bot is full screen.
  await expect(page.getByRole("button", { name: "Bots", exact: true })).toBeVisible();
  await newBot(page);
  // The last runtime is remembered. Access always starts private.
  await expect(summary).toContainText("Runs on this computer");
  await expect(summary).not.toContainText("teammate");
  await expect(who.getByRole("radio", { name: "Only me" })).toBeChecked();
  // A team bot moves to Concors Cloud by itself, with no popup, and the line says who pays.
  await botAudience(page, "My team");
  await expect(button("Use Concors Cloud")).toHaveCount(0);
  await expect(summary).toContainText("Runs on Concors Cloud");
  await expect(summary).toContainText("Each teammate uses their own bot credits");
  await expect(dialog).toContainText("A team bot runs on Concors Cloud");
  await page.screenshot({ path: testInfo.outputPath("team-bot.png"), animations: "disabled" });
  // "Only me" puts it back where it ran.
  await botAudience(page, "Only me");
  await expect(summary).toContainText("Runs on this computer");
  await botAudience(page, "My team");
  await botSettings(page);
  await expect(runtime).toContainText("Concors Cloud");
  await expect(agent).toHaveCount(0);
  const teammate = dialog.getByLabel("Maya", { exact: true });
  await teammate.check();
  await expect(teammate).toBeChecked();
  await botChoice(page, "Runs on", "This computer");
  await expect(teammate).toBeChecked();
  await button("Switch to private").click();
  await expect(teammate).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(who.getByRole("radio", { name: "Only me" })).toBeChecked();
  await page.keyboard.press("Escape");
  await button("Workspace: Studio").click();
  await item("Personal").click();
  await expectBotAbsent(page, "writer");
  await button("Workspace: Personal").click();
  await item("Studio").click();
  await openFullBot(page, "writer");
  await expect(page.locator("[data-bot-greeting]")).toHaveCount(1);
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expectBotAbsent(page, "writer");
  expect(writes).toEqual([]);
});

test("a user outside Teams can create a bot on a machine with no projects", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/team/")) requests.push(request.method());
  });
  await page.goto("/");

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await createLocalBot(page, "Custom");
  await expect(page.getByPlaceholder("Message @bot")).toBeInViewport();
  // The pencil opens the bot's settings, where its name sits with the rest.
  await button("Edit bot").click();
  const rename = page.getByRole("dialog", { name: "Bot settings" });
  await expect(rename.getByLabel("Bot name")).toHaveValue("bot");
  await rename.getByLabel("Bot name").fill("Solo");
  await button("Save changes").click();
  await expect(page.getByPlaceholder("Message @solo")).toBeInViewport();
  await button("Bot settings").click();
  await page
    .getByRole("textbox", { name: "Responsibilities" })
    .fill("Update the release checklist.");
  await button("Save changes").click();
  await expect(page.getByText("Update the release checklist.", { exact: true })).toHaveCount(0);
  await button("Bot settings").click();
  await expect(page.getByRole("textbox", { name: "Responsibilities" })).toHaveValue(
    "Update the release checklist.",
  );
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expectBotAbsent(page, "solo");
  expect(requests).toEqual([]);
});

test("a personal bot's conversation is bubble chat, as a team bot's is", async ({ page }) => {
  test.setTimeout(60_000);
  await signedIn(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await createLocalBot(page, "Engineer");
  const prompt = page.getByPlaceholder("Message @engineer");
  // 16 from the name to what comes first, while the first message is sent and once it is.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const gaps = await page.evaluateHandle(() => {
    const seen = new Set<number>();
    const look = () => {
      const name = document.querySelector("[data-agent-header] [data-agent-name]");
      const first = document.querySelector(
        "[data-bubble-chat] :is([data-time-divider], [data-own-bubble], [data-bot-bubble])",
      );
      if (name && first)
        seen.add(
          Math.round(first.getBoundingClientRect().top - name.getBoundingClientRect().bottom),
        );
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  await prompt.fill("What is left?");
  await prompt.press("Enter");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  expect(await gaps.evaluate((seen) => [...seen])).toEqual([16]);
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.locator("[data-bot-greeting] [data-bot-bubble]")).toHaveCount(3);
  const replies = log.locator("[data-team-message] [data-bot-bubble]");
  const own = log.locator("[data-own-bubble]");
  await expect(replies).toHaveCount(1);
  // One stretch, so one divider; a message's time is in its toolbar.
  await expect(log.locator("[data-time-divider]")).toHaveCount(1);

  // The raised surface, 16 with the bot's corner at 8, 12 by 16; yours in the bot's colour.
  const first = replies.first();
  await expect(first).toHaveCSS("border-top-left-radius", "16px");
  await expect(first).toHaveCSS("border-bottom-left-radius", "8px");
  await expect(first).toHaveCSS("padding", "12px 16px");
  await expect(own.first()).toHaveAttribute("data-tinted", "");
  await expect(own.first()).toHaveCSS("border-bottom-right-radius", "8px");
  const box = async (target: typeof first) => {
    const rect = await target.boundingBox();
    if (!rect) throw new Error("Not on screen");
    return rect;
  };
  const column = await box(log.locator("[data-bubble-chat]"));
  const [asked, answered] = [await box(own.first()), await box(first)];
  expect(Math.round(asked.x + asked.width)).toBe(Math.round(column.x + column.width));
  expect(Math.round(answered.y - asked.y - asked.height)).toBe(16);
  expect(answered.width).toBeLessThanOrEqual(column.width * 0.7 + 1);
  const avatar = await box(
    log.locator('[data-team-message] [data-bubble-row="bot"]').first().locator("[data-bot-avatar]"),
  );
  expect(Math.round(avatar.width)).toBe(24);
  expect(Math.round(avatar.y + avatar.height)).toBe(Math.round(answered.y + answered.height));
  // The toolbar: the time and the actions, on hover, moving nothing.
  const article = first.locator("xpath=ancestor::article[1]");
  const toolbar = article.getByRole("toolbar", { name: "Message actions" });
  await expect(toolbar).toHaveCSS("opacity", "0");
  await first.hover();
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect(toolbar.locator("time")).toHaveText(/\d:\d\d/);
  await expect(toolbar.getByRole("button", { name: "Copy message" })).toBeVisible();
  expect(await box(first)).toEqual(answered);
  // The daemon outlives this test, and so would its bot.
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expectBotAbsent(page, "engineer");
});

test("personal bots respect Queue, recover after Stop and can stop a pending question", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signedIn(page);
  await page.addInitScript(() => localStorage.setItem("concors.follow-ups", "queue"));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await createLocalBot(page, "Designer");
  const prompt = page.getByPlaceholder("Message @designer");
  async function send(text: string) {
    await prompt.fill(text);
    // A steer appears in the log before its receipt enables the next send.
    await expect(button("Send message")).toBeEnabled();
    await prompt.press("Enter");
    await expect(prompt).toHaveValue("");
  }
  await send("hold");
  await expect(button("Stop response")).toBeVisible();
  await prompt.fill("steer this turn");
  await prompt.press("ControlOrMeta+Enter");
  await expect(page.getByRole("log")).toContainText("steer this turn");
  await expect(button("Remove queued message: steer this turn")).toHaveCount(0);
  await send("discard this");
  await button("Remove queued message: discard this").click();
  await expect(button("Remove queued message: discard this")).toHaveCount(0);
  await send("do this next");
  await expect(button("Remove queued message: do this next")).toBeVisible();
  await button("Stop response").click();
  await expect(page.getByText("Queue paused", { exact: true })).toBeVisible();
  await button("Resume queue").click();
  await expect(page.getByRole("log")).toContainText("do this next");
  await expect(button("Stop response")).toHaveCount(0);
  await send("primitive-form");
  const question = page.getByRole("checkbox", { name: "Unit tests Run the focused suite" });
  await expect(question).toBeVisible();
  await button("Stop response").click();
  await expect(question).toHaveCount(0);
  // This bot lives outside projects, so the shared daemon's project cleanup cannot remove it.
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expectBotAbsent(page, "designer");
});

test("retrying a queued bot command with a different shortcut reuses its receipt", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const ids: string[] = [];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (
        request.type === "agent.request" &&
        request.operation.kind === "queue-add" &&
        request.operation.text === "/review"
      )
        ids.push(request.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      // The machine accepts the first request, but its receipt never reaches this client.
      if (ids.length === 1 && event.type === "agent.result" && event.requestId === ids[0]) return;
      socket.send(raw);
    });
  });
  await signedIn(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await createLocalBot(page, "Researcher");
  const prompt = page.getByPlaceholder("Message @researcher");
  await prompt.fill("hold");
  await prompt.press("Enter");
  await expect(button("Stop response")).toBeVisible();
  await prompt.fill("/review");
  await page.evaluate(() => {
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 35_000) return schedule(callback, delay, ...args);
      window.setTimeout = schedule;
      return schedule(callback, 250, ...args);
    };
  });
  await prompt.press("ControlOrMeta+Enter");
  const remove = button("Remove queued message: /review");
  await expect(remove).toBeVisible();
  await expect(prompt).toHaveValue("/review");
  await prompt.press("Enter");
  await expect.poll(() => ids.length).toBe(2);
  expect(ids[1]).toBe(ids[0]);
  await expect(prompt).toHaveValue("");
  await expect(remove).toHaveCount(1);
  await remove.click();
  await expect(remove).toHaveCount(0);
  await button("Stop response").click();
  await expect(button("Stop response")).toHaveCount(0);
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expectBotAbsent(page, "researcher");
});

test("a new bot names the machine it runs on", async ({ page }) => {
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
  const dialog = await newBot(page);
  await botSettings(page);
  const runtime = dialog.getByRole("combobox", { name: "Runs on", exact: true });
  await expect(runtime).toContainText("This computer");
  await expect(dialog).toContainText("Switching between this computer and Concors Cloud");
  await dialog.getByRole("combobox", { name: "Machine", exact: true }).click();
  await page.getByRole("option", { name: "Second machine", exact: true }).click();
  await expect(runtime).toContainText("Second machine");
  await expect(dialog).toContainText("Switching between Second machine and Concors Cloud");
  await expect(runtime).not.toContainText("This computer");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(dialog.locator("[data-bot-settings-line]")).toContainText("Second machine");
});
