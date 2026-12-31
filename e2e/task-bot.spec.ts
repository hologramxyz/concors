import { openBotChat } from "./support/bot-dock";
import { mockDictation } from "./support/dictation";
import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in";
async function setup(page: Page, rejectFirst = false) {
  const sends: { id: string; text: string; binding: unknown }[] = [];
  const user = "e2e-user";
  const messages = "/mine/rooms/room";
  let creates = 0;
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          teams: [{ id: "studio", name: "Studio", owner: user }],
          invitations: [],
          models: ["fixture"],
          turnReserve: 250000,
          micros: 1000000,
          held: 0,
          spent: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/mine") || path.endsWith("/studio")) {
      const personal = path.endsWith("/mine");
      const bot = {
        id: personal ? "private" : "shared",
        name: "editor",
        model: "fixture",
        owner: user,
        sharedWith: [],
        canDm: true,
      };
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Morgan" }],
          rooms:
            personal && creates
              ? [{ id: "room", name: "editor", kind: "dm", people: [user], bots: [bot.id] }]
              : [],
          bots: [bot, { ...bot, id: "hidden", name: "channel-only", canDm: false }],
          tasks: personal
            ? [
                {
                  id: "task-id",
                  number: 17,
                  title: "Plan launch",
                  botId: "private",
                  description: "Board notes",
                  stage: "todo",
                },
              ]
            : [
                {
                  id: "shared-task",
                  number: 1,
                  title: "Team backlog",
                  stage: "todo",
                  description: null,
                  botId: null,
                },
              ],
          pulls: [],
          artifacts: [],
        },
      });
    }
    if (path.endsWith("/mine/commands")) {
      expect(req.postDataJSON()).toMatchObject({
        kind: "room",
        type: "dm",
        people: [],
        bots: ["private"],
      });
      creates++;
      return route.fulfill({ json: { id: "room" } });
    }
    if (path.endsWith(messages) && req.method() === "POST") {
      sends.push(req.postDataJSON());
      if (rejectFirst && sends.length === 1)
        return route.fulfill({ status: 503, json: { message: "Try again" } });
      return route.fulfill({ json: { id: sends[0]?.id } });
    }
    if (path.endsWith(messages) && req.method() === "GET")
      return route.fulfill({
        json: {
          messages: sends.map(({ id, text }) => ({
            id,
            text,
            userId: user,
            botId: null,
            createdAt: new Date().toISOString(),
          })),
          turns: [],
          actions: [],
        },
      });
    throw new Error("Unexpected team request " + path);
  });
  return sends;
}

test("the dock preserves a draft across minimize and never attaches a coding transcript", async ({
  page,
}, info) => {
  await mockDictation(page);
  const sends = await setup(page);
  await page.goto("/?view=teams");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  // One bot: the launcher is its face, and opens the Bots panel like any other.
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await expect(launcher.locator('[data-bot-character="editor"]')).toBeVisible();
  await launcher.screenshot({
    path: info.outputPath("launcher-avatar.png"),
    animations: "disabled",
  });
  await launcher.click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await dock.getByRole("button", { name: "editor", exact: true }).click();
  await expect(dock.getByRole("region", { name: "editor", exact: true })).toBeVisible();
  await expect(dock.getByRole("searchbox", { name: "Search bots" })).toHaveCount(0);
  // The only bot is open. Its avatar gives way to the default mark without adding a bot.
  await expect(launcher).toHaveAccessibleName("Bots");
  await expect(launcher.locator("[data-bot-character]")).toHaveCount(0);
  await expect(launcher.locator("[data-bot-launcher-mark]")).toBeVisible();
  await launcher.screenshot({
    path: info.outputPath("launcher-empty.png"),
    animations: "disabled",
  });
  await expect(dock).not.toContainText("channel-only");
  const input = dock.getByPlaceholder("Message @editor");
  await input.fill("Continue this");
  const mic = dock.getByRole("button", { name: "Start dictation" });
  const recorder = dock.getByRole("group", { name: "Dictation", exact: true });
  await mic.click();
  await expect(recorder).toBeVisible();
  await page.evaluate(() => window.testDictation.result("work"));
  await button("Close bot chats").click();
  await expect(input).toBeHidden();
  await openBotChat(page, "editor");
  await expect(input).toHaveValue("Continue this work");
  await mic.click();
  await expect(recorder).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("Continue this work");
  await input.press("Enter");
  await expect(dock.getByRole("log")).toContainText("Continue this work");
  await page.screenshot({ path: info.outputPath("dock.png") });
  expect(sends).toHaveLength(1);
  expect(sends[0].text).toEqual("Continue this work");
  await button("Close bot chats").click();
  await expect(page.getByRole("button", { name: /^Bots(: |$)/ })).toBeVisible();
});

test("a pilot with existing private and shared work sees only coding sessions in Tasks", async ({
  page,
}) => {
  const sends = await setup(page);
  await page.goto("/?view=teams");
  await expect(
    page.getByRole("button", { name: /^Bots(: |$)/ }).locator('[data-bot-character="editor"]'),
  ).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Personal task view" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Task board:|New task|Bot tasks)/ })).toHaveCount(
    0,
  );
  await expect(page.getByText("Plan launch", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Team backlog", { exact: true })).toHaveCount(0);
  await page.keyboard.press("c");
  await expect(page.getByLabel("Task title")).toHaveCount(0);
  expect(sends).toHaveLength(0);
});

test("minimizing the bot dock leaves an incoming reply unread until reopened", async ({ page }) => {
  await setup(page);
  const stamp = "2026-04-21T15:00:00.000Z";
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/mine/rooms/room", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await ready;
    await route.fulfill({
      json: {
        messages: [
          {
            id: "late",
            text: "Your update",
            userId: null,
            botId: "private",
            createdAt: stamp,
            cards: [],
            threadId: null,
          },
        ],
        turns: [],
        actions: [],
        reactions: [],
      },
    });
  });
  await page.goto("/?view=teams");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const seen = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem("concors:team-seen:e2e-user") ?? "{}").room,
    );
  const requested = page.waitForRequest(
    (r) => r.method() === "GET" && r.url().endsWith("/mine/rooms/room"),
  );
  await openBotChat(page, "editor");
  await requested;
  await button("Close bot chats").click();
  const loaded = page.waitForResponse(
    (r) => r.request().method() === "GET" && r.url().endsWith("/mine/rooms/room"),
  );
  release();
  await (await loaded).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(await seen()).toBeUndefined();
  await openBotChat(page, "editor");
  await expect(dock.getByRole("log")).toContainText("Your update");
  await expect.poll(seen).toBe(stamp);
});
