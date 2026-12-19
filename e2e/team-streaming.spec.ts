import { expect, signedIn, test } from "./signed-in";

test("consecutive messages in a bot DM share one working mascot", async ({ page }, testInfo) => {
  await signedIn(page, "Maya", undefined, { teamPilot: true });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  const user = "e2e-user";
  const bot = { id: "bot", name: "pm", owner: user, model: "fixture", sharedWith: [], canDm: true };
  const room = { id: "chat", name: bot.name, kind: "dm", people: [user], bots: [bot.id] };
  const messages: { id: string; text: string; userId: string; createdAt: string }[] = [];
  const acceptSecond = Promise.withResolvers<boolean>();
  let replies = ["", ""];
  let done = false;
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [{ id: "pilot", name: "Studio", owner: user }],
          models: ["fixture"],
          invitations: [],
          turnReserve: 250000,
          micros: 1000000,
          spent: 0,
          held: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/pilot"))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Maya" }],
          rooms: [room],
          bots: [bot],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.endsWith("/rooms/chat")) {
      if (request.method() === "POST") {
        const { id, text } = request.postDataJSON();
        if (messages.length === 1) await acceptSecond.promise;
        messages.push({ id, text, userId: user, createdAt: new Date().toISOString() });
        return route.fulfill({ json: { id } });
      }
      return route.fulfill({
        json: {
          messages: messages.map((message) => ({ ...message, botId: null })),
          turns: messages.map((message, index) => ({
            id: `turn-${index}`,
            botId: bot.id,
            messageId: message.id,
            status: done ? "done" : "reserved",
            stream: { seq: Number(!!replies[index]), text: replies[index] },
          })),
          actions: [],
        },
      });
    }
    const stream = path.match(/\/turns\/turn-(\d+)\/stream$/);
    if (stream) {
      const text = replies[Number(stream[1])];
      return route.fulfill({
        contentType: "application/x-ndjson",
        body: JSON.stringify(done ? { done: true } : { seq: Number(!!text), text }) + "\n",
      });
    }
    return route.fallback();
  });

  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await page.getByRole("button", { name: "pm", exact: true }).click();
  const input = page.getByPlaceholder("Message @pm");
  const log = page.getByRole("log", { name: "Conversation" });
  const working = log.locator("[data-bot-working]");
  const prompts = log.locator("[data-team-message]");
  await input.fill("Summarize the project updates.");
  await input.press("Enter");
  await expect(prompts).toHaveCount(1);
  await expect(working).toHaveCount(1);

  await input.fill("Also call out any blockers.");
  await input.press("Enter");
  await expect(log.getByText("Also call out any blockers.", { exact: true })).toBeVisible();
  await expect(prompts).toHaveCount(1);
  await expect(working).toHaveCount(1);
  acceptSecond.resolve(true);
  await expect(prompts).toHaveCount(2);
  await expect(working).toHaveCount(1);
  await expect(
    working.locator('[data-material-status="ready"], [data-body-glyph]').first(),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("single-mascot-light.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: testInfo.outputPath("single-mascot-dark.png") });

  replies = ["The project is on track.", ""];
  await expect(log.locator("[data-team-stream]")).toHaveText(replies[0]);
  await expect(log.getByRole("status", { name: "Agent is working" })).toHaveCount(1);
  await expect(working).toHaveCount(1);
  replies[1] = "No blockers reported.";
  await expect(log.locator("[data-team-stream]")).toHaveCount(2);
  await expect(log).toContainText(replies[0]);
  await expect(log).toContainText(replies[1]);
  await expect(working).toHaveCount(1);
  done = true;
  await expect(working).toHaveCount(0);
});

test("bot replies reconnect, resume after navigation and reload, then settle once", async ({
  page,
}) => {
  await signedIn(page, "Maya", undefined, { teamPilot: true });
  const user = "e2e-user";
  const prompt = {
    id: "request",
    userId: user,
    botId: null,
    text: "Summarize",
    createdAt: new Date().toISOString(),
  };
  const bot = {
    id: "bot",
    name: "chief",
    owner: user,
    model: "fixture",
    sharedWith: [],
    canDm: true,
  };
  const room = { id: "chat", name: "chief", kind: "dm", people: [user], bots: [bot.id] };
  const turn = { id: "turn", botId: bot.id, messageId: prompt.id };
  let connections = 0;
  let done = false;
  let checkpoint = { seq: 0, text: "" };
  let live = { seq: 1, text: "First" };
  let posts = 0;
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    if (request.method() === "POST" && request.url().endsWith("/rooms/chat")) posts++;
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [{ id: "pilot", name: "Studio", owner: user }],
          models: ["fixture"],
          invitations: [],
          turnReserve: 250000,
          micros: 1000000,
          spent: 0,
          held: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/pilot"))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Maya" }],
          rooms: [room, { ...room, id: "channel", name: "shipping", kind: "channel", bots: [] }],
          bots: [bot],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.endsWith("/rooms/channel"))
      return route.fulfill({ json: { messages: [], turns: [], actions: [] } });
    if (path.endsWith("/rooms/chat"))
      return route.fulfill({
        json: {
          messages: done
            ? [
                prompt,
                { ...prompt, id: "answer", userId: null, botId: bot.id, text: "First and last." },
              ]
            : [prompt],
          turns: [
            done
              ? { ...turn, status: "done" }
              : { ...turn, status: "reserved", stream: checkpoint },
          ],
          actions: [],
        },
      });
    if (path.endsWith("/rooms/chat/turns/turn/stream")) {
      connections++;
      // End the connection mid-reply. A stale replica can send an older snapshot on reconnect.
      return route.fulfill({
        contentType: "application/x-ndjson",
        body: JSON.stringify(done ? { done: true } : live) + "\n",
      });
    }
    return route.fallback();
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  const open = () => page.getByRole("button", { name: "chief", exact: true }).click();
  await open();
  const partial = page.locator("[data-team-stream]");
  await expect(partial).toHaveText("First");
  live = { seq: 0, text: "older" };
  await expect.poll(() => connections).toBeGreaterThan(1);
  await expect(partial).toHaveText("First");
  live = { seq: 2, text: "First and" };
  await expect(partial).toHaveText(live.text);
  await page.getByRole("button", { name: "shipping", exact: true }).click();
  await expect(partial).toHaveCount(0);
  checkpoint = live = { seq: 3, text: "First and l" };
  await open();
  await expect(partial).toHaveText(live.text);
  checkpoint = live = { seq: 4, text: "First and las" };
  await page.reload();
  await open();
  await expect(partial).toHaveText(live.text);
  done = true;
  await expect(page.locator('[data-team-message="answer"]')).toContainText("First and last.");
  await expect(partial).toHaveCount(0);
  await expect(page.locator("[data-team-message]")).toHaveCount(2);
  expect(posts).toBe(0);
});
