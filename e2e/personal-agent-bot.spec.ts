import type { Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { newBot, openFullBot } from "./support/bot-dock";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";
import { expect, signedIn, test } from "./signed-in";

async function botDirectory(page: Page) {
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await dock.getByRole("button", { name: "Open bot chats", exact: true }).click();
  return dock;
}

async function expectBotAbsent(page: Page, name: string) {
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
            personalSpaceId: null,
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
        : { members: [], bots: [], rooms: [], tasks: [], artifacts: [], pulls: [] },
    });
  });
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
  await button("Workspace: Personal").click();
  await item("Studio").click();
  await newBot(page);
  await expect(item("Personal bot")).toHaveText("Personal");
  await expect(item("Team bot")).toHaveText("Team");
  for (const choice of ["Personal bot", "Team bot"]) {
    expect(
      await item(choice).evaluate(
        (el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).whiteSpace === "nowrap",
      ),
    ).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath("menu.png"), animations: "disabled" });
  await item("Personal bot").click();
  const own = page.getByRole("radio", { name: "Your agent" });
  await expect(own).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Agent", exact: true })).toContainText(
    /Codex|Claude|OpenCode/,
  );
  await expect(page.getByRole("combobox", { name: "Project", exact: true })).toHaveCount(0);
  await page.getByLabel("Bot name").fill("scribe");
  await page.getByText("Role and responsibilities (optional)").click();
  await page.getByRole("textbox", { name: "Role", exact: true }).fill("Editor");
  await page
    .getByRole("textbox", { name: "Responsibilities", exact: true })
    .fill("Turn release notes into clear announcements.");
  await page.screenshot({ path: testInfo.outputPath("personal-bot.png") });
  await page.getByText("Concors Managed", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Concors Managed" })).toBeChecked();
  await expect(page.getByLabel("Bot name")).toHaveValue("scribe");
  await page.screenshot({ path: testInfo.outputPath("managed-bot.png") });
  await page.getByText("Your agent", { exact: true }).click();
  await page.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await button("Create bot").click();
  await expect(button("Workspace: Studio")).toBeVisible();
  const row = page.locator("[data-window-band] [data-page-header]");
  await expect(row.getByRole("heading", { name: "scribe", exact: true })).toBeVisible();
  // Its avatar and name float at the panel's top.
  await expect(page.locator("[data-agent-header] [data-agent-name]")).toHaveText("scribe");
  await expect(button("Open in project")).toHaveCount(0);
  const prompt = page.getByPlaceholder("Message @scribe");
  await expect(prompt).toBeInViewport();
  await expect(page.getByRole("log", { name: "Conversation" })).toBeVisible();
  await expect(button("Send message")).toBeVisible();
  await expect(button("Bot model")).toBeVisible();
  await expect(button("Summarize the latest team notes")).toHaveCount(0);
  await expect(page.getByText("Only me", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Uses your Codex account/)).toHaveCount(0);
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
  await openFullBot(page, "scribe");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  await button("Bot settings").click();
  await expect(page.getByRole("textbox", { name: "Responsibilities", exact: true })).toHaveValue(
    "Turn release notes into clear announcements.",
  );
  await button("Cancel").click();
  // A task is a separate coding chat. The bot never opens a project tab of its own.
  await button("Website").click();
  // Opening the bot here leaves the selected project in place.
  const projectDock = await botDirectory(page);
  await projectDock.getByRole("button", { name: "scribe", exact: true }).click();
  await expect(projectDock.getByRole("log")).toContainText("Draft the announcement.");
  await projectDock.getByRole("button", { name: "Close bot chats" }).click();
  await button("New tab options").click();
  await item("New chat").click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  await button("Tasks").click();
  const done = page.getByRole("region", { name: "Done", exact: true });
  await expect(done).toContainText("Website");
  await button("Open bot chats").click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await dock.getByRole("button", { name: /scribe/ }).click();
  await expect(dock.getByRole("log")).toContainText("Draft the announcement.");
  await dock.getByPlaceholder("Message @scribe").fill("Shorten this draft");
  await dock.getByPlaceholder("Message @scribe").press("Enter");
  await expect(dock.getByRole("log")).toContainText("Shorten this draft");
  await button("Open full chat").click();
  await expect(page.getByRole("log")).toContainText("Shorten this draft");
  await newBot(page);
  await item("Team bot").click();
  await expect(page.getByText(/Concors Managed runs team bots/)).toBeVisible();
  await expect(own).toHaveCount(0);
  await page.keyboard.press("Escape");
  await button("Workspace: Studio").click();
  await item("Personal").click();
  await expectBotAbsent(page, "scribe");
  await button("Workspace: Personal").click();
  await item("Studio").click();
  await openFullBot(page, "scribe");
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expectBotAbsent(page, "scribe");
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
  await newBot(page);
  await expect(page.getByRole("radio", { name: "Your agent" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Concors Managed" })).toBeDisabled();
  await page.getByLabel("Bot name").fill("solo");
  await expect(page.getByLabel("Responsibilities", { exact: true })).toBeHidden();
  await button("Create bot").click();
  await expect(page.getByPlaceholder("Message @solo")).toBeInViewport();
  await button("Bot settings").click();
  await page
    .getByRole("textbox", { name: "Responsibilities" })
    .fill("Update the release checklist.");
  await button("Save changes").click();
  await expect(page.getByText("Update the release checklist.", { exact: true })).toBeInViewport();
  await button("Bot settings").click();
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
  await newBot(page);
  await page.getByLabel("Bot name").fill("bubbles");
  await page.getByText("Role and responsibilities (optional)").click();
  await page.getByLabel("Responsibilities", { exact: true }).fill("Keep the plan current.");
  await page.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @bubbles");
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
  const replies = log.locator("[data-bot-bubble]");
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
    log.locator('[data-bubble-row="bot"]').first().locator("[data-bot-avatar]"),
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
  await expectBotAbsent(page, "bubbles");
});

test("personal bots respect Queue, recover after Stop and can stop a pending question", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signedIn(page);
  await page.addInitScript(() => localStorage.setItem("concors.follow-ups", "queue"));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await newBot(page);
  await page.getByLabel("Bot name").fill("writer");
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @writer");
  async function send(text: string) {
    await prompt.fill(text);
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
  await expectBotAbsent(page, "writer");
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
  await newBot(page);
  await page.getByLabel("Bot name").fill("retrybot");
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @retrybot");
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
  await expectBotAbsent(page, "retrybot");
});
