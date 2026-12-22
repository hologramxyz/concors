import { randomUUID } from "node:crypto";
import { botChoice, botSettings, chooseTemplate, newBot } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

for (const provider of ["devin", "grok-bot"] as const) {
  test(
    "personal " + provider + " bot sends text only at zero credit and can disconnect",
    async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await signedIn(page, "Morgan", undefined, { teamPilot: true });
      const team = randomUUID(),
        room = randomUUID(),
        bot = randomUUID(),
        actor = "e2e-user";
      const devin = provider === "devin";
      const name = devin ? "reviewer" : "writer";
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
        if (path.endsWith("/commands")) {
          const op = req.postDataJSON() as { kind: string; name?: string; connection?: object };
          if (op.kind === "connect_bot") {
            expect(op.name).toBe(name);
            expect(op.connection).toEqual(
              devin
                ? { provider, organization: "org-sample", key: "test-fixture", maxAcu: 5 }
                : { provider, webhook: "https://api.grok.com/routines/test", key: "test-fixture" },
            );
            created = true;
          }
          if (op.kind === "disconnect_bot") disconnected = true;
          return route.fulfill({ json: { id: op.kind === "room" ? room : bot } });
        }
        if (path.endsWith("/rooms/" + room)) {
          if (req.method() === "POST") {
            const body = req.postDataJSON() as { id: string; text: string };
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
                text: devin
                  ? "The release checklist is ready for review."
                  : "Grok Bot accepted the webhook. Check the routine in Grok Bot for a match and the result.",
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
                sessionUrl: devin && sent.length ? "https://app.devin.ai/sessions/sample" : null,
                detail: devin && sent.length ? "finished" : null,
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
      if (devin) await page.getByLabel("Organization ID").fill("org-sample");
      else await page.getByLabel("Routine webhook").fill("https://api.grok.com/routines/test");
      await page
        .getByLabel(devin ? "Devin API key" : "Webhook key")
        .fill(devin ? "test-fixture" : "Bearer test-fixture");
      await chooseTemplate(page, devin ? "Reviewer" : "Writer");
      await page.screenshot({
        path: testInfo.outputPath(provider + "-setup.png"),
        animations: "disabled",
      });
      await button("Connect bot").click();
      const input = page.getByPlaceholder("Message @" + name);
      await expect(input).toBeVisible();
      await expect(
        page.getByText(
          devin ? /Start a private Devin session/ : /Each message goes to your Grok Bot routine/,
        ),
      ).toBeVisible();
      await input.fill("Prepare the release checklist");
      await input.press("Enter");
      await expect(
        page.getByText(devin ? /checklist is ready/ : /Grok Bot accepted/),
      ).toBeVisible();
      expect(sent).toEqual([
        expect.objectContaining({
          binding: null,
          text: "Prepare the release checklist",
          external: provider,
        }),
      ]);
      if (devin) await expect(button("Open in Devin")).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(provider + "-chat.png"),
        animations: "disabled",
      });
      // The dock and full chat open the same external session without resending the request.
      await button("Tasks").click();
      await button("Open bot chats").click();
      await dock.getByRole("button", { name, exact: true }).click();
      await expect(
        dock.getByText(devin ? /checklist is ready/ : /Grok Bot accepted/),
      ).toBeVisible();
      await dock.getByRole("button", { name: "Open full chat" }).click();
      await expect(input).toBeVisible();
      await button("Bot settings").click();
      await button("Disconnect").click();
      await button("Confirm disconnect").click();
      await expect(page.getByRole("dialog").getByText(/Disconnected/)).toBeVisible();
      await page.keyboard.press("Escape");
      await input.fill("Should stay local");
      await input.press("Enter");
      expect(sent).toHaveLength(1);
    },
  );
}
