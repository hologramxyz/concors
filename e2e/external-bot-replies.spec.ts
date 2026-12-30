import { randomUUID } from "node:crypto";
import { openBotChat } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// A bot that is connected but cannot answer offers "Set up replies" in its chat. The person
// copies one prompt into the bot, which adds its own connector: no key is pasted. Replies
// count as connected only once a test reply arrives.
for (const provider of ["devin", "grok-bot"] as const) {
  const devin = provider === "devin";
  const runner = devin ? "Devin" : "Grok Bot";
  test(
    "a connected " + runner + " bot sets up replies from one copied prompt",
    async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await signedIn(page, "Morgan", undefined, { teamPilot: true });
      const team = randomUUID(),
        room = randomUUID(),
        bot = randomUUID(),
        actor = "e2e-user";
      const name = devin ? "product-engineer" : "writer";
      const prompt = [
        `Set yourself up to reply in Concors as the bot "${name}".`,
        `Fetch https://fixture.test/api/v1/team/bot-reply-setups/${"a".repeat(43)} and follow the steps it returns.`,
        "The link works once and expires in 24 hours. Do not repeat any key or this link in this chat.",
        `If you cannot finish, say so and I will add the connector to ${runner} myself.`,
      ].join("\n");
      let replyState = "off",
        replySetupPending = false;
      let prompts = 0,
        keys = 0;
      const messages: object[] = [];
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (text: string) => {
              (window as unknown as { copied: string }).copied = text;
            },
          },
        });
      });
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
              externalSetup: true,
              externalReplySetup: true,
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
        if (path.endsWith("/bots/" + bot + "/reply-setups")) {
          expect(req.method()).toBe("POST");
          prompts++;
          replySetupPending = true;
          return route.fulfill({ json: { prompt } });
        }
        if (path.endsWith("/bots/" + bot + "/replies")) {
          keys++;
          return route.fulfill({
            json: {
              url: "https://fixture.test/api/v1/team/bot-replies/mcp",
              token: "1".repeat(43),
            },
          });
        }
        if (path.endsWith("/rooms/" + room)) {
          if (req.method() === "POST") {
            const body = req.postDataJSON() as { id: string; text: string };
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
                text: "Replies work.",
                createdAt: new Date().toISOString(),
              },
            );
            replyState = "verified";
            return route.fulfill({ json: { id: body.id } });
          }
          return route.fulfill({
            json: {
              messages,
              actions: [],
              turns: [],
              external: {
                state: "ready",
                replyState,
                replySetupPending,
                sessionUrl: null,
                detail: null,
              },
            },
          });
        }
        return route.fulfill({
          json: {
            members: [{ id: actor, name: "Morgan" }],
            bots: [
              {
                id: bot,
                name,
                owner: actor,
                model: "",
                canDm: true,
                sharedWith: [],
                externalProvider: provider,
              },
            ],
            rooms: [{ id: room, name, kind: "dm", people: [actor], bots: [bot] }],
            tasks: [],
            pulls: [],
            artifacts: [],
          },
        });
      });
      await page.goto("/");
      const dock = await openBotChat(page, name);
      const shot = (file: string) =>
        page.screenshot({ path: testInfo.outputPath(provider + "-" + file + ".png") });
      const status = page.getByRole("status").filter({ hasText: new RegExp("^" + runner + " ") });
      const settings = page.getByRole("dialog", { name: "Bot settings" });
      const steps = settings
        .getByRole("list", { name: "Reply setup progress" })
        .getByRole("listitem");
      const button = (label: string) => page.getByRole("button", { name: label, exact: true });

      // The floating chat has no header, and its offer still opens the settings.
      await button("Set up replies").click();
      await expect(settings.getByRole("button", { name: "Copy prompt" })).toBeVisible();
      await button("Close bot settings").click();
      await expect(page.getByPlaceholder("Message @" + name)).toBeFocused();
      await dock.getByRole("button", { name: "Expand", exact: true }).click();

      // The chat says what is missing and offers the way to fix it.
      await expect(status).toHaveText(runner + " Replies not set up");
      await shot("chat");
      // On a phone the offer keeps its whole label beside the status.
      await page.setViewportSize({ width: 390, height: 844 });
      await button("Collapse sidebar").click();
      const offer = button("Set up replies");
      await expect
        .poll(async () => {
          const box = await offer.boundingBox();
          return box ? box.x + box.width : Infinity;
        })
        .toBeLessThanOrEqual(390);
      expect(await offer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await shot("chat-phone");
      await page.setViewportSize({ width: 1360, height: 850 });
      await button("Expand sidebar").click();
      await button("Set up replies").click();
      await expect(
        settings.getByText("It adds the connector itself, so you paste no key."),
      ).toBeVisible();
      // The key path is the backup, out of the way until asked for.
      await expect(button("Create reply key")).toHaveCount(0);
      await shot("start");

      await button("Copy prompt").click();
      await expect(steps).toHaveText([
        "Prompt copied",
        "Waiting for the bot to add the connector",
        "Test reply arrives",
      ]);
      expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
        prompt,
      );
      await expect(settings.getByLabel("Prompt", { exact: true })).toHaveValue(prompt);
      expect(prompts).toBe(1);
      expect(keys).toBe(0);
      // The icon copies this prompt again; the button says it starts a new link.
      await expect(button("Replace with a new prompt")).toBeVisible();
      await shot("waiting");
      // At phone width the prompt and its copy button stay on screen.
      await page.setViewportSize({ width: 390, height: 844 });
      const copy = settings.getByRole("button", { name: "Copy Prompt", exact: true });
      await copy.scrollIntoViewIfNeeded();
      const box = await copy.boundingBox();
      expect(box && box.x + box.width).toBeLessThanOrEqual(390);
      await shot("waiting-phone");
      await page.setViewportSize({ width: 1360, height: 850 });

      // The link runs out unopened: the setup says so instead of waiting on a bot that cannot
      // use it, and a new prompt starts over.
      replySetupPending = false;
      const expired = settings.getByText("This link expired. Copy a new prompt.");
      await expect(expired).toBeVisible();
      await expect(steps).toHaveCount(0);
      await expect(settings.getByLabel("Prompt", { exact: true })).toHaveCount(0);
      await shot("expired");
      await button("Copy a new prompt").click();
      await expect(expired).toHaveCount(0);
      await expect(steps.nth(1)).toHaveText("Waiting for the bot to add the connector");
      expect(prompts).toBe(2);

      // The bot opens the link and adds the connector: the setup notices without a reload.
      replyState = "configured";
      replySetupPending = false;
      await expect(steps.nth(1)).toHaveText("Bot added the connector");
      await expect(steps.nth(2)).toHaveText("Send a test message in this chat");
      await expect(steps.nth(2)).toHaveAttribute("data-status", "working");

      // The link is spent, so its prompt is no longer offered.
      await expect(settings.getByLabel("Prompt", { exact: true })).toHaveCount(0);
      await shot("added");
      await page.setViewportSize({ width: 390, height: 844 });
      await shot("added-phone");
      await page.setViewportSize({ width: 1360, height: 850 });

      await button("Close bot settings").click();
      await expect(settings).toBeHidden();
      await expect(status).toHaveText(runner + " Send a test message to finish replies");
      await expect(button("Set up replies")).toHaveCount(0);
      const input = page.getByPlaceholder("Message @" + name);
      await input.fill("Are replies working?");
      await input.press("Enter");
      await expect(page.getByText("Replies work.")).toBeVisible();
      await expect(status).toHaveText(runner + " Replies connected");
      await shot("connected");

      // The backup stays: the person can still make a key and add the connector by hand.
      await button("Bot settings").click();
      await button("Add the connector yourself").click();
      await button("Replace reply key").click();
      await button("Confirm replacement").click();
      await expect(settings.getByLabel("MCP URL", { exact: true })).toHaveValue(
        "https://fixture.test/api/v1/team/bot-replies/mcp",
      );
      expect(keys).toBe(1);

      // Setting up again: the old connector stays until the bot opens the new link, and the
      // spent prompt goes away then, with nothing left asking to paste it.
      await button("Copy prompt").click();
      await expect(settings.getByLabel("Prompt", { exact: true })).toHaveValue(prompt);
      await expect(steps.nth(1)).toHaveText("Waiting for the bot to add the connector");
      replyState = "configured";
      replySetupPending = false;
      await expect(settings.getByLabel("Prompt", { exact: true })).toHaveCount(0);
      await expect(steps.nth(2)).toHaveText("Send a test message in this chat");
      await expect(settings.getByText("Paste it into")).toHaveCount(0);
    },
  );
}
