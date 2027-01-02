import { randomUUID } from "node:crypto";
import { openBotChat } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// A channel's members can ask a connected bot there, whoever its private chats are shared with,
// so Bot settings must not say "Only you" once the bot sits in one.
test("bot settings say who can message a connected bot that is in a channel", async ({
  page,
}, testInfo) => {
  test.setTimeout(60000);
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const team = randomUUID(),
    room = randomUUID(),
    channel = randomUUID(),
    bot = randomUUID(),
    actor = "e2e-user",
    mate = "e2e-mate";
  await page.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
    key: "concors:workspace:" + actor,
    id: team,
  });
  let seated = false,
    sharedWith: string[] = [];
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: randomUUID(),
          externalBots: true,
          externalReplies: true,
          externalSharing: true,
          privateBotWorkspaces: true,
          teams: [{ id: team, name: "Northwind", owner: actor }],
          invitations: [],
          models: [],
          micros: 0,
          held: 0,
          spent: 0,
          turnReserve: 250000,
          ledger: [],
        },
      });
    if (path.endsWith("/rooms/" + room))
      return route.fulfill({
        json: {
          messages: [],
          actions: [],
          turns: [],
          external: { state: "ready", replyState: "off", sessionUrl: null, detail: null },
        },
      });
    const here = path.includes(team);
    return route.fulfill({
      json: {
        members: [
          { id: actor, name: "Morgan" },
          { id: mate, name: "Riley" },
        ],
        bots: here
          ? [
              {
                id: bot,
                name: "grok",
                owner: actor,
                model: "",
                canDm: true,
                sharedWith,
                sharedWithTeam: false,
                externalProvider: "grok-bot",
              },
            ]
          : [],
        rooms: here
          ? [
              { id: room, name: "grok", kind: "dm", people: [actor], bots: [bot] },
              {
                id: channel,
                name: "general",
                kind: "channel",
                visibility: "public",
                people: [actor, mate],
                bots: seated ? [bot] : [],
              },
            ]
          : [],
        tasks: [],
        pulls: [],
        artifacts: [],
      },
    });
  });
  const settings = page.getByRole("dialog");
  const open = async () => {
    await page.goto("/");
    const dock = await openBotChat(page, "grok");
    await dock.getByRole("button", { name: "Expand", exact: true }).click();
    await page.getByRole("button", { name: "Bot settings", exact: true }).click();
  };
  await open();
  await expect(settings.getByText(/^Only you can message this bot\. It uses/)).toBeVisible();

  seated = true;
  await open();
  await expect(
    settings.getByText(
      /^Only you can message this bot in a private chat\. Anyone in its channels can mention it there\./,
    ),
  ).toBeVisible();
  await settings.screenshot({ path: testInfo.outputPath("channel-bot-audience.png") });

  sharedWith = [mate];
  await open();
  await expect(
    settings.getByText(
      /^You and 1 teammate can message this bot, each in a private chat\. Anyone in its channels can mention it there\./,
    ),
  ).toBeVisible();
});
