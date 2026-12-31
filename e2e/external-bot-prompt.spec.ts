import { randomUUID } from "node:crypto";
import { botType, newBot } from "./support/bot-dock";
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
      const name = devin ? "devin" : "grok";
      const prompt = [
        `Connect yourself to Concors as the bot "${name}".`,
        `Fetch https://fixture.test/api/v1/team/bot-setups/${"a".repeat(43)} and follow the steps it returns.`,
        "The link works once and expires in 24 hours. Do not repeat any webhook secret or key in this chat.",
        `If you cannot finish, say so and I will paste the ${devin ? "Devin" : "Grok Bot"} webhook into Concors myself.`,
      ].join("\n");
      const beside = randomUUID();
      const besidePrompt = prompt.replace(`"${name}"`, `"${devin ? "grok" : "devin"}"`);
      let state = "waiting";
      let created = false,
        cancelled = false;
      const started: unknown[] = [];
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (text: string) => {
              if ((window as unknown as { refuse?: boolean }).refuse) throw new Error("Refused");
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
          const asked = req.postDataJSON() as { provider: string };
          started.push(asked);
          // The other kind of bot gets a link of its own.
          return route.fulfill({
            json:
              asked.provider === provider
                ? { id: setup, prompt }
                : { id: beside, prompt: besidePrompt },
          });
        }
        if (path.endsWith("/bot-setups/" + beside))
          return route.fulfill({
            json: { id: beside, state: "waiting", detail: null, botId: null },
          });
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
      await botType(page, devin ? "Devin" : "Grok Bot");
      // Copying a prompt is the one way offered; a webhook is a link under it, not a second choice.
      const paste = dialog.getByRole("button", { name: "Paste a webhook instead", exact: true });
      const byPrompt = dialog.getByRole("button", { name: "Copy a prompt instead", exact: true });
      await expect(paste).toBeVisible();
      await expect(dialog.getByRole("radiogroup", { name: "How to connect" })).toHaveCount(0);
      // Nothing is folded away, and outside a team there is nobody to share with.
      await expect(dialog.getByLabel("Bot settings", { exact: true })).toHaveCount(0);
      await expect(dialog.getByText("Only me")).toHaveCount(0);
      // The default path asks for no credential.
      await expect(dialog.getByLabel("Webhook key")).toHaveCount(0);
      await expect(dialog.getByLabel("Devin API key")).toHaveCount(0);
      // Pasted fields are kept while the dialog is open: through "Copy a prompt" and back, the
      // other bot and back, and "Create on Concors" and back. The other bot never shows them.
      const connect = dialog.getByRole("button", { name: "Connect bot", exact: true });
      const webhook = dialog.getByLabel(devin ? "Automation webhook" : "Routine webhook");
      const other = dialog.getByLabel(devin ? "Routine webhook" : "Automation webhook");
      const kept = async () => {
        await expect(webhook).toHaveValue("https://hooks.example/run/1");
        await expect(dialog.getByLabel("Webhook key")).toHaveValue("test-fixture");
        await expect(connect).toBeEnabled({ timeout: 1000 });
      };
      await paste.click();
      // The fields to fill in are brought into view, not left below the fold.
      await expect(dialog.getByLabel("Webhook key")).toBeInViewport({ ratio: 1 });
      // Focus moves to the first of them, so Tab does not skip past the fields.
      await expect(
        devin ? dialog.getByRole("combobox", { name: "Connection" }) : webhook,
      ).toBeFocused();
      await webhook.fill("https://hooks.example/run/1");
      await dialog.getByLabel("Webhook key").fill("test-fixture");
      await kept();
      await byPrompt.click();
      await paste.click();
      await kept();
      await botType(page, devin ? "Grok Bot" : "Devin");
      await expect(other).toHaveValue("");
      await expect(dialog.getByLabel("Webhook key")).toHaveValue("");
      await expect(connect).toBeDisabled({ timeout: 1000 });
      await botType(page, devin ? "Devin" : "Grok Bot");
      await kept();
      await botType(page, "Template");
      await botType(page, devin ? "Devin" : "Grok Bot");
      await kept();
      // Closing New bot forgets them.
      await dialog.getByRole("button", { name: "Close" }).click();
      await newBot(page);
      await botType(page, devin ? "Devin" : "Grok Bot");
      await paste.click();
      await expect(webhook).toHaveValue("");
      await expect(dialog.getByLabel("Webhook key")).toHaveValue("");
      await expect(connect).toBeDisabled({ timeout: 1000 });
      await expect(
        dialog.getByText(
          devin
            ? "Paste the automation webhook and key to connect."
            : "Paste the webhook URL and key to connect.",
          { exact: true },
        ),
      ).toBeVisible({ timeout: 1000 });
      await byPrompt.click();
      // A connected bot needs no template: the list is gone and the action is ready.
      await expect(page.getByRole("group", { name: "Templates" })).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(provider + "-prompt.png") });
      await dialog.getByRole("button", { name: "Copy prompt", exact: true }).click();
      const steps = dialog.getByRole("list", { name: "Connection progress" });
      await expect(steps.getByRole("listitem").first()).toHaveAttribute("data-status", "done");
      await expect(steps.getByRole("listitem").nth(1)).toHaveAttribute("data-status", "working");
      // A step the bot has not reached is not worded as done.
      await expect(steps.getByRole("listitem").nth(1)).toHaveText(
        "Waiting for the bot to open the link",
      );
      await page.screenshot({ path: testInfo.outputPath(provider + "-opening.png") });
      expect(started).toEqual([{ provider, name, appearance: { mark: provider } }]);
      expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
        prompt,
      );
      // The box shows what the prompt says and its link, cut short; the button copies all of it.
      const box = dialog.getByLabel("Prompt", { exact: true });
      await expect(box).toContainText(prompt.split("\n")[0] ?? "");
      const copy = dialog.getByRole("button", { name: "Copy prompt", exact: true });
      await page.evaluate(() => ((window as unknown as { copied: string }).copied = ""));
      await copy.click();
      await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
        prompt,
      );
      expect(started).toHaveLength(1);
      // Closing the dialog keeps the link the bot may already hold: opening it again shows the
      // same prompt, for the same kind of bot, and asks the server for no other.
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await newBot(page);
      await expect(box).toContainText(prompt.split("\n")[0] ?? "");
      await page.evaluate(() => ((window as unknown as { copied: string }).copied = ""));
      await copy.click();
      expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
        prompt,
      );
      expect(started).toHaveLength(1);
      // The other kind of bot is set up beside it, with a link of its own.
      await botType(page, devin ? "Grok Bot" : "Devin");
      await dialog.getByRole("button", { name: "Copy prompt", exact: true }).click();
      await expect(box).toContainText(besidePrompt.split("\n")[0] ?? "");
      expect(started).toHaveLength(2);
      // Each keeps its link through closing: the dialog opens on the one made last, and the
      // first is still there under its own kind of bot, with no other asked for.
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await newBot(page);
      await expect(box).toContainText(besidePrompt.split("\n")[0] ?? "");
      // Switching this one to a pasted webhook does not hide the other's prompt.
      await paste.click();
      await expect(box).toHaveCount(0);
      await botType(page, devin ? "Devin" : "Grok Bot");
      await expect(box).toContainText(prompt.split("\n")[0] ?? "");
      await copy.click();
      expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(
        prompt,
      );
      expect(started).toHaveLength(2);
      // A new link is a quieter action than copying this one again, and is in view without a scroll.
      await expect(
        dialog.getByRole("button", { name: "Get a new prompt", exact: true }),
      ).toBeInViewport({ ratio: 1 });
      // Where the clipboard refuses, the whole prompt is there to select by hand.
      await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = true));
      await copy.click();
      await expect(box).toHaveText(prompt);
      await expect(dialog.getByText(/Copying did not work here/)).toBeVisible();
      // By keyboard alone: Tab from the button lands on the prompt with all of it selected.
      await page.keyboard.press("Shift+Tab");
      await expect(box).toBeFocused();
      expect(await page.evaluate(() => getSelection()?.toString())).toBe(prompt);
      const progress = dialog.getByRole("list", { name: "Connection progress" });
      await expect(progress).toContainText("Prompt ready");
      await expect(progress).not.toContainText("Prompt copied");
      await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = false));
      await copy.click();
      await expect(box).not.toHaveText(prompt);
      await expect(progress).toContainText("Prompt copied");
      // A new prompt replaces what is on the clipboard, and the button says so.
      await dialog.getByRole("button", { name: "Get a new prompt", exact: true }).click();
      await expect(
        dialog.getByRole("button", { name: "New prompt copied", exact: true }),
      ).toBeVisible();
      expect(started).toHaveLength(3);
      // Asked for again straight away and refused: the button stops claiming a copy.
      await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = true));
      await dialog.getByRole("button", { name: "Get a new prompt", exact: true }).click();
      await expect(dialog.getByText(/Copying did not work here/)).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Copy prompt", exact: true })).toBeVisible();
      await expect(progress).toContainText("Prompt ready");
      await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = false));
      await copy.click();
      await expect(progress).toContainText("Prompt copied");
      expect(started).toHaveLength(4);
      state = "joined";
      await expect(steps.getByRole("listitem").nth(2)).toHaveAttribute("data-status", "working");
      await expect(steps.getByRole("listitem").nth(1)).toHaveText("Bot opened the link");
      await page.screenshot({ path: testInfo.outputPath(provider + "-waiting.png") });
      // On a phone nothing in the box runs past it: the link is cut with an ellipsis.
      await page.setViewportSize({ width: 390, height: 600 });
      await box.scrollIntoViewIfNeeded();
      expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(provider + "-phone.png") });
      if (devin) {
        // A dead link's prompt is not left to copy: the only way on is a new one.
        state = "expired";
        const renew = dialog.getByRole("button", { name: "Copy a new prompt", exact: true });
        await expect(dialog.getByText("This link expired. Copy a new prompt.")).toBeVisible();
        // Said once: the footer does not repeat the notice.
        await expect(dialog.getByText("The link expired.", { exact: true })).toHaveCount(0);
        await renew.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath(provider + "-expired-phone.png") });
        await page.setViewportSize({ width: 1360, height: 850 });
        await page.screenshot({ path: testInfo.outputPath(provider + "-expired.png") });
        await expect(dialog.getByLabel("Prompt", { exact: true })).toHaveCount(0);
        state = "waiting";
        await renew.click();
        await expect(steps.getByRole("listitem").nth(1)).toHaveAttribute("data-status", "working");
        expect(started).toHaveLength(5);
      }
      await page.setViewportSize({ width: 1360, height: 850 });
      if (devin) {
        state = "connected";
      } else {
        state = "manual";
        await expect(dialog.getByText(/could not connect itself/)).toBeVisible();
        await expect(byPrompt).toBeVisible();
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
