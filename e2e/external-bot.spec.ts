import { randomUUID } from "node:crypto";
import { botChoice, botSettings, newBot, openBotChat } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

for (const mode of ["devin", "grok-bot", "devin-automation"] as const) {
  const provider = mode === "devin-automation" ? "devin" : mode;
  const session = mode === "devin";
  test(
    "personal " + mode + " bot sends text only at zero credit and can disconnect",
    async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await signedIn(page, "Morgan", undefined, { teamPilot: true });
      const team = randomUUID(),
        room = randomUUID(),
        bot = randomUUID(),
        actor = "e2e-user";
      const devin = provider === "devin";
      const name = devin ? "devin" : "grok";
      const webhook = devin
        ? "https://api.devin.ai/automations/demo"
        : "https://api.grok.com/routines/test";
      let issued = 0;
      let created = false,
        disconnected = false;
      const messages: object[] = [];
      const sent: unknown[] = [];
      await page.route("**/api/v1/team/**", async (route) => {
        const req = route.request();
        if (req.method() === "OPTIONS") return route.fallback();
        const path = new URL(req.url()).pathname;
        if (path.endsWith("/team/"))
          return route.fulfill({
            json: {
              personalSpaceId: team,
              externalBots: true,
              externalReplies: true,
              privateBotWorkspaces: true,
              teams: [],
              invitations: [],
              models: [],
              micros: 0,
              held: 0,
              spent: 0,
              turnReserve: 250000,
              ledger: [],
            },
          });
        if (path.endsWith("/bots/" + bot + "/replies")) {
          expect(req.method()).toBe("POST");
          issued++;
          return route.fulfill({
            json: {
              url: "https://fixture.test/api/v1/team/bot-replies/mcp",
              token: String(issued).repeat(43),
            },
          });
        }
        if (path.endsWith("/commands")) {
          const op = req.postDataJSON() as { kind: string; name?: string; connection?: object };
          if (op.kind === "connect_bot") {
            expect(op.name).toBe(name);
            expect(op.connection).toEqual(
              session
                ? { provider, organization: "org_sample", key: "test-fixture", maxAcu: 5 }
                : { provider, webhook, key: "test-fixture" },
            );
            created = true;
          }
          if (op.kind === "disconnect_bot") disconnected = true;
          return route.fulfill({ json: { id: op.kind === "room" ? room : bot } });
        }
        if (path.endsWith("/rooms/" + room)) {
          if (req.method() === "POST") {
            const body = req.postDataJSON() as { id: string; text: string };
            expect(issued).toBe(session ? 0 : 1);
            sent.push(body);
            messages.push(
              {
                id: body.id,
                userId: actor,
                botId: null,
                text: body.text,
                createdAt: new Date(Date.now() - 1000).toISOString(),
              },
              {
                id: randomUUID(),
                userId: null,
                botId: bot,
                text:
                  sent.length === 1
                    ? "The release checklist is ready for review."
                    : "The next step is testing.",
                createdAt: new Date().toISOString(),
              },
            );
            return route.fulfill({ json: { id: body.id } });
          }
          return route.fulfill({
            json: {
              messages,
              actions: [],
              turns: [],
              external: {
                state: disconnected ? "disconnected" : "ready",
                replyState: session
                  ? null
                  : sent.length
                    ? "verified"
                    : issued
                      ? "configured"
                      : "off",
                sessionUrl: session && sent.length ? "https://app.devin.ai/sessions/sample" : null,
                detail: session && sent.length ? "finished" : null,
              },
            },
          });
        }
        return route.fulfill({
          json: {
            members: [{ id: actor, name: "Morgan" }],
            bots: created
              ? [
                  {
                    id: bot,
                    name,
                    owner: actor,
                    model: "",
                    canDm: true,
                    sharedWith: [],
                    externalProvider: provider,
                  },
                ]
              : [],
            rooms: created ? [{ id: room, name, kind: "dm", people: [actor], bots: [bot] }] : [],
            tasks: [],
            pulls: [],
            artifacts: [],
          },
        });
      });
      await page.goto("/");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const dock = page.getByRole("complementary", { name: "Bot chats" });
      await newBot(page);
      await botSettings(page);
      await botChoice(page, "Runs on", devin ? "Devin" : "Grok Bot");
      if (devin && !session) {
        await page.getByRole("combobox", { name: "Connection", exact: true }).click();
        await page.getByRole("option", { name: "Existing automation" }).click();
      }
      if (session) await page.getByLabel("Organization ID").fill("org_sample");
      else await page.getByLabel(devin ? "Automation webhook" : "Routine webhook").fill(webhook);
      await page
        .getByLabel(session ? "Devin API key" : "Webhook key")
        .fill(devin ? "test-fixture" : "Bearer test-fixture");
      // A connected bot needs no template: the list is gone and the action is ready.
      await expect(page.getByRole("group", { name: "Templates" })).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath(provider + "-setup.png"),
        animations: "disabled",
      });
      await button("Connect bot").click();
      const input = page.getByPlaceholder("Message @" + name);
      await expect(input).toBeVisible();
      await expect(
        page.getByText(
          session
            ? /Start a private Devin session/
            : /Each message goes to your (Grok Bot routine|Devin automation)/,
        ),
      ).toBeVisible();
      if (!session) {
        await button("Bot settings").click();
        await button("Create reply key").click();
        await expect(page.getByLabel("MCP URL", { exact: true })).toHaveValue(
          "https://fixture.test/api/v1/team/bot-replies/mcp",
        );
        const secret = page.getByLabel("Authorization header", { exact: true });
        await expect(secret).toHaveAttribute("type", "password");
        await expect(secret).toHaveValue("Bearer " + "1".repeat(43));
        const instructions = page.getByLabel(
          devin ? "Automation instructions" : "Routine instructions",
          { exact: true },
        );
        await expect(instructions).toHaveValue(/concors_reply/);
        await expect(instructions).not.toHaveValue(/Bearer/);
        await page.screenshot({
          path: testInfo.outputPath(mode + "-mcp.png"),
          animations: "disabled",
        });
        await page.evaluate(() => {
          navigator.clipboard.writeText = async () => {
            throw new DOMException("Clipboard access denied", "NotAllowedError");
          };
        });
        await button("Copy Authorization header").click();
        await expect(secret).toHaveAttribute("type", "password");
        await button("Show key").click();
        await expect(secret).toHaveAttribute("type", "text");
        await secret.selectText();
        await page.keyboard.press("ControlOrMeta+C");
        await secret.evaluate((input) => {
          const field = document.createElement("input");
          field.id = "clipboard-probe";
          input.after(field);
          field.focus();
        });
        await page.keyboard.press("ControlOrMeta+V");
        const pasted = page.locator("#clipboard-probe");
        await expect(pasted).toHaveValue("Bearer " + "1".repeat(43));
        await pasted.evaluate((field) => field.remove());
        await button("Hide key").click();
        await expect(secret).toHaveAttribute("type", "password");
        await page.keyboard.press("Escape");
        await expect(secret).toHaveCount(0);
      }
      await input.fill("Prepare the release checklist");
      await input.press("Enter");
      await expect(page.getByText(/checklist is ready/)).toBeVisible();
      expect(sent).toEqual([
        expect.objectContaining({
          binding: null,
          text: "Prepare the release checklist",
          external: provider,
        }),
      ]);
      if (session) await expect(button("Open in Devin")).toBeVisible();
      else await expect(page.getByText(/Replies connected/)).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(provider + "-chat.png"),
        animations: "disabled",
      });
      // The dock and full chat open the same external session without resending the request.
      await button("Tasks").click();
      await openBotChat(page, name);
      await expect(dock.getByRole("log").getByText(/checklist is ready/)).toBeVisible();
      await dock.getByRole("button", { name: "Expand", exact: true }).click();
      await expect(input).toBeVisible();
      await input.fill("What’s next?");
      await input.press("Enter");
      await expect(page.getByText(/next step is testing/)).toBeVisible();
      await button("Bot settings").click();
      await expect(page.getByLabel("Authorization header", { exact: true })).toHaveCount(0);
      if (!session) {
        await button("Replace reply key").click();
        expect(issued).toBe(1);
        await button("Confirm replacement").click();
        await expect(page.getByLabel("Authorization header", { exact: true })).toHaveValue(
          "Bearer " + "2".repeat(43),
        );
        await expect(page.getByLabel("Authorization header", { exact: true })).toHaveAttribute(
          "type",
          "password",
        );
      }
      await button("Disconnect").click();
      await button("Confirm disconnect").click();
      await expect(page.getByRole("dialog").getByText(/Disconnected/)).toBeVisible();
      await page.keyboard.press("Escape");
      await input.fill("Should stay local");
      await input.press("Enter");
      expect(sent).toHaveLength(2);
    },
  );
}

test("a team Grok Bot is shared with picked teammates or the whole team and only its owner configures it", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const team = randomUUID(),
    room = randomUUID(),
    bot = randomUUID(),
    actor = "e2e-user",
    mate = "e2e-mate";
  await page.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
    key: "concors:workspace:" + actor,
    id: team,
  });
  // The second visit shows the same bot to the teammate it was shared with.
  let owner = actor;
  const commands: { kind: string; people?: string[]; everyone?: boolean; path: string }[] = [];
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
    if (path.endsWith("/commands")) {
      const op = req.postDataJSON() as { kind: string; people?: string[]; everyone?: boolean };
      commands.push({ ...op, path });
      return route.fulfill({ json: { id: op.kind === "room" ? room : bot } });
    }
    if (path.endsWith("/rooms/" + room))
      return route.fulfill({
        json: {
          messages: [],
          actions: [],
          turns: [],
          external: { state: "ready", replyState: "off", sessionUrl: null, detail: null },
        },
      });
    const connected = commands.some((c) => c.kind === "connect_bot") && path.includes(team);
    return route.fulfill({
      json: {
        members: [
          { id: actor, name: "Morgan" },
          { id: mate, name: "Riley" },
        ],
        bots: connected
          ? [
              {
                id: bot,
                name: "grok",
                owner,
                model: "",
                canDm: true,
                sharedWith: owner === actor ? [mate] : [],
                sharedWithTeam: commands.some((c) => c.kind === "share" && c.everyone),
                externalProvider: "grok-bot",
              },
            ]
          : [],
        rooms: connected
          ? [{ id: room, name: "grok", kind: "dm", people: [actor], bots: [bot] }]
          : [],
        tasks: [],
        pulls: [],
        artifacts: [],
      },
    });
  });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = await newBot(page);
  await botSettings(page);
  await botChoice(page, "Runs on", "Grok Bot");
  await botChoice(page, "Access", "Share with teammates");
  await expect(dialog.getByText(/Each person gets a private chat/)).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Riley" }).check();
  await page.getByLabel("Routine webhook").fill("https://api.grok.com/routines/test");
  await page.getByLabel("Webhook key").fill("test-fixture");
  await button("Connect bot").click();
  await expect(page.getByPlaceholder("Message @grok")).toBeVisible();
  const connect = commands.find((c) => c.kind === "connect_bot");
  expect(connect?.people).toEqual([mate]);
  expect(connect?.path).toContain(team);
  await button("Bot settings").click();
  const settings = page.getByRole("dialog");
  await expect(settings.getByText(/You and 1 teammate can message this bot/)).toBeVisible();
  await expect(settings.getByRole("button", { name: "Share with teammates" })).toBeVisible();
  await expect(settings.getByRole("button", { name: "Disconnect" })).toBeVisible();
  // The whole team is a standing choice, so it also covers people who join later.
  await settings.getByRole("button", { name: "Share with teammates" }).click();
  const share = page.getByRole("dialog").filter({ hasText: "Who can message @grok" });
  await share.getByRole("checkbox", { name: "Everyone in Northwind" }).check();
  await share.getByRole("button", { name: "Save" }).click();
  await expect(share).toHaveCount(0);
  expect(commands.find((c) => c.kind === "share")).toMatchObject({ everyone: true });
  await expect(settings.getByText(/Everyone in the team can message this bot/)).toBeVisible();

  owner = mate;
  await page.reload();
  const dock = await openBotChat(page, "grok");
  await dock.getByRole("button", { name: "Expand", exact: true }).click();
  await button("Bot settings").click();
  await expect(settings.getByText(/Shared by Riley/)).toBeVisible();
  await expect(settings.getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "Create reply key" })).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "Share with teammates" })).toHaveCount(0);
  // Copy for a teammate names the owner's account and never asks for an owner-only step.
  await expect(
    page.getByText(/Each message goes to Riley’s Grok Bot routine/).first(),
  ).toBeVisible();
  await expect(page.getByText(/Riley hasn’t set up replies/).first()).toBeVisible();
  await expect(settings.getByText(/Replies not set up/)).toBeVisible();
  await expect(page.getByText(/Set up replies in Bot settings/)).toHaveCount(0);
});

test("team settings name a connected bot's provider and offer no model to replace", async ({
  page,
}, testInfo) => {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const team = randomUUID(),
    actor = "e2e-user";
  await page.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
    key: "concors:workspace:" + actor,
    id: team,
  });
  const model = "openai/gpt-6.3-astra";
  const bot = (name: string, rest: object) => ({
    id: randomUUID(),
    name,
    owner: actor,
    model: "",
    canDm: true,
    sharedWith: [],
    ...rest,
  });
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    if (new URL(req.url()).pathname.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: randomUUID(),
          externalBots: true,
          externalSharing: true,
          teams: [{ id: team, name: "Northwind", owner: actor }],
          invitations: [],
          models: [model],
          micros: 0,
          held: 0,
          spent: 0,
          turnReserve: 250000,
          ledger: [],
        },
      });
    return route.fulfill({
      json: {
        members: [{ id: actor, name: "Morgan" }],
        bots: [
          bot("devin", { externalProvider: "devin" }),
          bot("grok", { externalProvider: "grok-bot" }),
          bot("chief", { model, role: "Release manager" }),
        ],
        rooms: [],
        tasks: [],
        pulls: [],
        artifacts: [],
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Account: Morgan", exact: true }).click();
  await page.getByRole("menuitem", { name: "Team settings" }).click();
  const bots = page.getByRole("region", { name: "Bots", exact: true });
  await expect(bots).toContainText("@devin");
  // Its provider picks the model: an empty one is not a retired one.
  await expect(bots.getByText("Replace model")).toHaveCount(0);
  await expect(bots.getByRole("button", { name: /^Model for @(devin|grok)$/ })).toHaveCount(0);
  await expect(bots.getByText("Devin", { exact: true })).toBeVisible();
  await expect(bots.getByText("Grok Bot", { exact: true })).toBeVisible();
  // A bot Concors runs still chooses its model here.
  await expect(bots.getByRole("button", { name: "Model for @chief" })).toContainText(
    "gpt-6.3-astra",
  );
  await bots.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("team-bots.png"), animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await bots.scrollIntoViewIfNeeded();
  await expect(bots.getByText("Grok Bot", { exact: true })).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath("team-bots-phone.png"),
    animations: "disabled",
  });
});
