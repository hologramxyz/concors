import { openBotList } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// A bot created on this device opens its own DM: after its greeting, one kickoff turn, then
// "Put <bot> to work" until the person writes.
test("a new bot starts its own DM and offers work to put it to", async ({ page }, testInfo) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  const user = "e2e-user",
    bot = "builder";
  const team = { id: "pilot", name: "Engineering", owner: user };
  const room = { id: "chat", name: bot, kind: "dm", people: [user], bots: [bot] };
  const at = (ago: number) => new Date(Date.now() - ago).toISOString();
  const greeting = [
    { id: "g1", userId: null, botId: bot, text: "Hi, I’m builder.", createdAt: at(60000) },
    {
      id: "g2",
      userId: null,
      botId: bot,
      text: "I write and fix code on your machine.",
      createdAt: at(59000),
    },
  ];
  const kickoffReply = {
    id: "k1",
    userId: null,
    botId: bot,
    text: "I own the build. Nothing on the board touches it yet.",
    createdAt: at(1000),
  };
  let kickoffs = 0,
    replied = false;
  const sent: string[] = [];
  // What the person sent, as the server stores it: the card is gone once there is one.
  const mine: { id: string; userId: string; botId: null; text: string; createdAt: string }[] = [];
  const automations: { name: string; trigger: { days: number[]; time: string } }[] = [];
  await page.addInitScript(() => localStorage.setItem("concors:bot-kickoff:chat", "1"));
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [team],
          invitations: [],
          models: ["openai/gpt-5"],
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
          members: [{ id: user, name: "Pilot member" }],
          rooms: [room],
          bots: [
            {
              id: bot,
              name: bot,
              owner: user,
              model: "openai/gpt-5",
              role: "Software engineer",
              instructions: "Write and fix code",
              sharedWith: [],
              canDm: true,
            },
          ],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.endsWith("/rooms/chat/kickoff")) {
      kickoffs++;
      replied = true;
      return route.fulfill({ json: { turn: "kick" } });
    }
    if (path.endsWith("/rooms/chat/automations")) {
      automations.push(request.postDataJSON());
      return route.fulfill({ json: { id: "auto" + automations.length } });
    }
    if (path.endsWith("/rooms/chat")) {
      if (request.method() === "POST") {
        sent.push(request.postDataJSON().text);
        mine.push({
          id: request.postDataJSON().id,
          userId: user,
          botId: null,
          text: request.postDataJSON().text,
          createdAt: new Date().toISOString(),
        });
        return route.fulfill({ json: { id: request.postDataJSON().id } });
      }
      return route.fulfill({
        json: {
          messages: [...greeting, ...(replied ? [kickoffReply] : []), ...mine],
          turns: replied ? [{ id: "kick", botId: bot, messageId: "g2", status: "done" }] : [],
          actions: [],
        },
      });
    }
    return route.fallback();
  });

  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Engineering", exact: true }).click();
  await openBotList(page);
  await page.getByRole("button", { name: bot, exact: true }).click();
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  // The bot speaks first, once, and without the person asking.
  await expect(log.getByText(kickoffReply.text)).toBeVisible();
  expect(kickoffs).toBe(1);
  const card = log.getByRole("region", { name: "Put builder to work" });
  await expect(card.getByRole("button")).toHaveText([
    /Find what's broken/,
    /Pick up the next task/,
    /Check in twice daily/,
    /Type your own/,
  ]);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await card.screenshot({ path: testInfo.outputPath("starters-" + scheme + ".png") });
  }

  await card.getByRole("button", { name: /Check in twice daily/ }).click();
  await expect(card.getByRole("button", { name: /Checking in twice daily/ })).toBeDisabled();
  expect(automations.map((a) => [a.name, a.trigger.time, a.trigger.days])).toEqual([
    ["Check-in 09:00", "09:00", [1, 2, 3, 4, 5]],
    ["Check-in 17:00", "17:00", [1, 2, 3, 4, 5]],
  ]);

  await card.getByRole("button", { name: /Type your own/ }).click();
  await expect(page.getByPlaceholder("Message @builder")).toBeFocused();

  await card.getByRole("button", { name: /Find what's broken/ }).click();
  await expect.poll(() => sent).toEqual([expect.stringContaining("broken or stuck")]);
  // Once the person has written, the card is gone; the kickoff was taken, so reopening the DM
  // does not start another turn.
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("concors:bot-kickoff:chat"))).toBeNull();
  expect(kickoffs).toBe(1);
});
