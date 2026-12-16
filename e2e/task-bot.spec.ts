import type { Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in";
import { seedProject } from "./support/projects";
import { chooseProvider } from "./support/agents";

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

test("a personal chat can ask a private bot without publishing the transcript or losing a draft", async ({
  page,
}, info) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-task-bot-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    const sends = await setup(page, true);
    await page.goto("/");
    await seedProject(page, "Personal studio", directory);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("Private conversation content");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    await button("Tasks").click();
    const shortcut = page.getByRole("button", { name: /^Ask a bot about Private/ });
    await shortcut.click();
    const direct = page.getByRole("dialog", { name: "Ask a bot", exact: true });
    await expect(direct).toBeVisible();
    await expect(page.getByRole("log")).toHaveCount(0);
    await direct.getByRole("button", { name: "Close", exact: true }).click();
    await page
      .getByRole("region", { name: "Done", exact: true })
      .getByRole("button")
      .filter({ hasText: "Personal studio" })
      .click();
    await composer.fill("Unsent draft");
    await button("Tasks").click();
    await shortcut.click();
    const ask = page.getByRole("dialog", { name: "Ask a bot", exact: true });
    await expect(ask).not.toContainText("channel-only");
    const input = ask.getByLabel("Bot request");
    await input.fill("@editor Continue this work");
    await expect(button("Send request")).toBeDisabled();
    await ask.getByRole("button", { name: /@editor Personal/ }).click();
    await page.screenshot({ path: info.outputPath("ask-bot.png") });
    await button("Send to @editor").click();
    await expect(ask.getByRole("alert")).toBeVisible();
    await expect(input).toHaveValue("@editor Continue this work");
    await button("Send to @editor").click();
    await expect(button("Open bot chat")).toBeVisible();
    expect(sends).toHaveLength(2);
    expect(sends[1]).toEqual(sends[0]);
    expect(sends[0]).toMatchObject({
      id: expect.any(String),
      text: expect.stringMatching(
        /^Continue this work\n\nAgent chat \(projectId [\w-]+, sessionId [\w-]+\)$/,
      ),
      binding: { machine: expect.any(String), daemonId: expect.any(String) },
    });
    await ask.getByRole("button", { name: "Close", exact: true }).click();
    await expect(ask).toHaveCount(0);
    await page
      .getByRole("region", { name: "Done", exact: true })
      .getByRole("button")
      .filter({ hasText: "Personal studio" })
      .click();
    await expect(composer).toHaveValue("Unsent draft");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a pilot with existing private and shared work sees only coding sessions in Tasks", async ({
  page,
}) => {
  const sends = await setup(page);
  await page.goto("/?view=teams");
  await expect(page.getByRole("button", { name: "editor", exact: true })).toHaveCount(2);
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

test("a private request keeps its draft when the session moves columns on another device", async ({
  page,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-task-move-"));
  const peer = await browser.newPage();
  try {
    await setup(page);
    await page.goto("/");
    await seedProject(page, "Drafts", directory, { initialPane: "default" });
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    await page.getByRole("button", { name: "Tasks", exact: true }).click();
    await page.locator("[data-session-card] button").filter({ hasText: "Drafts" }).click();
    await page.getByLabel("Ask a bot about this").fill("@editor Check the colour contrast");
    await page.getByRole("button", { name: "Choose a bot" }).click();
    const input = page.getByLabel("Bot request");
    await expect(input).toHaveValue("@editor Check the colour contrast");

    await setup(peer);
    await peer.goto("/?view=teams");
    await peer
      .getByRole("region", { name: "Needs you", exact: true })
      .getByRole("button", { name: "Blue", exact: true })
      .click();
    await expect(
      page.locator("[data-team-page] section[aria-label='Needs you'] [data-session-card]"),
    ).toHaveCount(0);
    await expect(input).toHaveValue("@editor Check the colour contrast");
  } finally {
    await peer.close();
    await rm(directory, { recursive: true, force: true });
  }
});
