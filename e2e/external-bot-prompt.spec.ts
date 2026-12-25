import { randomUUID } from "node:crypto";
import { botChoice, botSettings, chooseTemplate, newBot } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// The person copies one prompt into their bot and the bot connects itself. Pasting a
// webhook is the backup, offered at once when the bot says it cannot finish.
for (const provider of ["devin", "grok-bot"] as const) {
  const devin = provider === "devin";
  test(
    devin
      ? "a copied prompt lets Devin connect itself with no key pasted"
      : "Grok Bot that cannot connect itself falls back to a pasted webhook",
    async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await signedIn(page, "Morgan", undefined, { teamPilot: true });
      const team = randomUUID(),
        room = randomUUID(),
        bot = randomUUID(),
        setup = randomUUID(),
        actor = "e2e-user";
      const name = devin ? "reviewer" : "writer";
      const prompt = `Connect yourself to Concors as the bot "${name}".\nFetch https://fixture.test/api/v1/team/bot-setups/${"a".repeat(43)} and follow the steps it returns.`;
      let state = "waiting";
      let created = false,
        cancelled = false;
      const started: unknown[] = [];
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
        if (path.endsWith("/bot-setups")) {
          started.push(req.postDataJSON());
          return route.fulfill({ json: { id: setup, prompt } });
        }
        if (path.endsWith("/bot-setups/" + setup)) {
          if (req.method() === "DELETE") cancelled = true;
          if (state === "connected") created = true;
          return route.fulfill({
            json: {
              id: setup,
              state,
              detail: null,
              botId: state === "connected" ? bot : null,
            },
          });
        }
        if (path.endsWith("/commands")) {
          const op = req.postDataJSON() as { kind: string; connection?: object };
          if (op.kind === "connect_bot") {
            expect(op.connection).toEqual({
              provider,
              webhook: "https://api.grok.com/routines/test",
              key: "test-fixture",
            });
            created = true;
          }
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
      const dialog = await newBot(page);
      await botSettings(page);
      await botChoice(page, "Runs on", devin ? "Devin" : "Grok Bot");
      const how = dialog.getByRole("radiogroup", { name: "How to connect" });
      await expect(how.getByRole("radio", { name: "Copy a prompt" })).toBeChecked();
      // The default path asks for no credential.
      await expect(dialog.getByLabel("Webhook key")).toHaveCount(0);
      await expect(dialog.getByLabel("Devin API key")).toHaveCount(0);
      await chooseTemplate(page, devin ? "Reviewer" : "Writer");
      await page.screenshot({ path: testInfo.outputPath(provider + "-prompt.png") });
      await dialog.getByRole("button", { name: "Copy prompt", exact: true }).click();
      const steps = dialog.getByRole("list", { name: "Connection progress" });
      await expect(steps.getByRole("listitem").first()).toHaveAttribute("data-status", "done");
      await expect(steps.getByRole("listitem").nth(1)).toHaveAttribute("data-status", "working");
      expect(started).toEqual([{ provider, name, appearance: expect.any(Object) }]);
      expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
        prompt,
      );
      await expect(dialog.getByLabel("Prompt", { exact: true })).toHaveValue(prompt);
      state = "joined";
      await expect(steps.getByRole("listitem").nth(2)).toHaveAttribute("data-status", "working");
      await page.screenshot({ path: testInfo.outputPath(provider + "-waiting.png") });
      // On a phone the long link wraps, so the copy button stays within reach.
      await page.setViewportSize({ width: 390, height: 844 });
      const copy = dialog.getByRole("button", { name: "Copy Prompt" });
      // The status poll leaves the dialog where the person scrolled it.
      const scrolled = () =>
        copy.evaluate((el) => {
          let box = el.parentElement;
          while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement;
          if (box) box.scrollTop = 0;
          return !!box;
        });
      expect(await scrolled()).toBe(true);
      await page.waitForResponse((res) => res.url().endsWith("/bot-setups/" + setup));
      await expect(copy).not.toBeInViewport();
      await copy.scrollIntoViewIfNeeded();
      await expect(copy).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath(provider + "-phone.png") });
      await page.setViewportSize({ width: 1360, height: 850 });
      if (devin) {
        state = "connected";
      } else {
        state = "manual";
        await expect(dialog.getByText(/could not connect itself/)).toBeVisible();
        await expect(how.getByRole("radio", { name: "Paste a webhook" })).toBeChecked();
        await dialog.getByLabel("Routine webhook").fill("https://api.grok.com/routines/test");
        await dialog.getByLabel("Webhook key").fill("Bearer test-fixture");
        await page.screenshot({ path: testInfo.outputPath(provider + "-backup.png") });
        await dialog.getByRole("button", { name: "Connect bot", exact: true }).click();
      }
      await expect(page.getByPlaceholder("Message @" + name)).toBeVisible();
      await expect(dialog).toBeHidden();
      // A pasted webhook retires the link, so the bot cannot connect a second time.
      expect(cancelled).toBe(!devin);
    },
  );
}
