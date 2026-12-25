import { randomUUID } from "node:crypto";
import { openFullBot } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// Where the server can sign people in for a connector, "Set up replies" leads with the
// connector's address: the person adds it to their bot, signs in to Concors there and approves.
// The copied prompt and the manual key are the backups, in that order.
for (const provider of ["devin", "grok-bot"] as const) {
  const devin = provider === "devin";
  const runner = devin ? "Devin" : "Grok Bot";
  test(
    "a connected " + runner + " bot sets up replies by address and sign-in",
    async ({ page }, testInfo) => {
      await signedIn(page, "Morgan", undefined, { teamPilot: true });
      const team = randomUUID(),
        room = randomUUID(),
        bot = randomUUID(),
        actor = "e2e-user";
      const name = devin ? "product-engineer" : "writer";
      const shared = "https://fixture.test/api/v1/team/bot-replies/mcp";
      // Each bot has its own address, so the approval page can name the one that asked.
      const address = `https://fixture.test/api/v1/team/bot-replies/bots/${bot}/mcp`;
      let replyState = "off";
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
              externalReplySignIn: shared,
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
                replySignIn: address,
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
      await openFullBot(page, name);
      const shot = (file: string) =>
        page.screenshot({ path: testInfo.outputPath(provider + "-" + file + ".png") });
      const settings = page.getByRole("dialog", { name: "Bot settings" });
      const steps = settings
        .getByRole("list", { name: "Sign-in setup progress" })
        .getByRole("listitem");
      const button = (label: string) => page.getByRole("button", { name: label, exact: true });

      await button("Set up replies").click();
      await expect(settings.getByLabel("Connector address", { exact: true })).toHaveValue(address);
      await expect(
        settings.getByText("sends you to Concors to sign in and approve this bot"),
      ).toBeVisible();
      // Both backups stay out of the way until asked for.
      await expect(button("Copy prompt")).toHaveCount(0);
      await expect(button("Create reply key")).toHaveCount(0);
      await expect(steps).toHaveCount(0);
      await shot("address");

      if (provider === "devin") {
        await button("Copy Connector address").click();
        expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
          address,
        );
      } else {
        // Copying the address by hand from the field counts the same as the button.
        await settings.getByLabel("Connector address", { exact: true }).focus();
        await page.keyboard.press("ControlOrMeta+c");
      }
      await expect(steps).toHaveText([
        "Address copied",
        "Waiting for you to sign in and approve",
        "Test reply arrives",
      ]);
      await shot("waiting");
      // At phone width the address and its copy button stay on screen.
      await page.setViewportSize({ width: 390, height: 844 });
      const copy = button("Copy Connector address");
      await copy.scrollIntoViewIfNeeded();
      const box = await copy.boundingBox();
      expect(box && box.x + box.width).toBeLessThanOrEqual(390);
      await shot("waiting-phone");
      await page.setViewportSize({ width: 1360, height: 850 });

      // The person approves on the Concors page: the setup notices without a reload.
      replyState = "configured";
      await expect(steps.nth(1)).toHaveText("Approved in Concors");
      await expect(steps.nth(2)).toHaveText("Send a test message in this chat");
      await shot("approved");

      await button("Close bot settings").click();
      const input = page.getByPlaceholder("Message @" + name);
      await input.fill("Are replies working?");
      await input.press("Enter");
      await expect(page.getByText("Replies work.")).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: runner + " ·" })).toHaveText(
        runner + " · Replies connected",
      );

      // The backups are still there, one step further each.
      await button("Bot settings").click();
      await expect(settings.getByText("Approving replaces the current connector.")).toBeVisible();
      await button("Use a prompt instead").click();
      await expect(button("Copy prompt")).toBeVisible();
      await button("Add the connector yourself").click();
      await expect(button("Replace reply key")).toBeVisible();
    },
  );
}
