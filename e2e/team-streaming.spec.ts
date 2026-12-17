import { expect, signedIn, test } from "./signed-in";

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
