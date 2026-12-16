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
  const sends = await setup(page);
  await page.goto("/?view=teams");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Open bot chats").click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await expect(dock).not.toContainText("channel-only");
  await dock.getByRole("button", { name: /editor Only me/ }).click();
  const input = dock.getByPlaceholder("Message @editor");
  await input.fill("Continue this work");
  await button("Minimize bot chats").click();
  await expect(input).toBeHidden();
  await button("Open bot chats").click();
  await expect(input).toHaveValue("Continue this work");
  await input.press("Enter");
  await expect(dock.getByRole("log")).toContainText("Continue this work");
  await page.screenshot({ path: info.outputPath("dock.png") });
  expect(sends).toHaveLength(1);
  expect(sends[0].text).toEqual("Continue this work");
  await button("Close bot chats").click();
  await expect(button("Open bot chats")).toBeVisible();
});

test("a pilot with existing private and shared work sees only coding sessions in Tasks", async ({
  page,
}) => {
  const sends = await setup(page);
  await page.goto("/?view=teams");
  await expect(page.getByRole("button", { name: "editor", exact: true })).toHaveCount(1);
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
