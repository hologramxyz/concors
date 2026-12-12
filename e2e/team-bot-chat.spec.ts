import { expect, signedIn, test } from "./signed-in";

test("a bot DM shows the author only while working and keeps actions on the completed reply", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const user = "e2e-user",
    bot = "chief";
  const prompt = "How do I run the desktop tests?";
  const answer =
    "Run the **desktop tests** from the repository root.\n\n```sh\npnpm --filter @concors/desktop test\n```";
  const team = { id: "pilot", name: "Engineering", owner: user };
  const room = { id: "chat", name: bot, kind: "dm", people: [user], bots: [bot] };
  let messageId = "",
    done = false,
    sends = 0;
  const posted = Promise.withResolvers<boolean>();
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const path = new URL(route.request().url()).pathname;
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
              instructions: "Help with development",
              sharedWith: [],
              canDm: true,
            },
          ],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.endsWith("/rooms/chat")) {
      if (route.request().method() === "POST") {
        sends++;
        await posted.promise;
        messageId = route.request().postDataJSON().id;
        return route.fulfill({ json: { id: messageId } });
      }
      const messages = [
        {
          id: messageId,
          userId: user,
          botId: null,
          text: prompt,
          createdAt: new Date(Date.now() - 1000).toISOString(),
        },
        {
          id: "answer",
          userId: null,
          botId: bot,
          text: answer,
          createdAt: new Date().toISOString(),
        },
      ];
      return route.fulfill({
        json: {
          messages: messages.slice(0, done ? 2 : messageId ? 1 : 0),
          turns: messageId
            ? [{ id: "turn", botId: bot, messageId, status: done ? "done" : "reserved" }]
            : [],
          actions: [],
        },
      });
    }
    return route.fallback();
  });

  await page.goto("/?view=teams");
  const entry = page.getByRole("button", { name: bot, exact: true });
  await expect(entry.locator("[data-bot-avatar]")).toHaveCSS("width", "24px");
  await entry.click();
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(page.getByText("Your bot", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Messages|Threads|Pins|Saved)$/ })).toHaveCount(
    0,
  );
  const input = page.getByPlaceholder("Message @chief");
  await expect(log.getByRole("group", { name: "Suggested messages" })).toBeVisible();
  await input.fill(prompt);
  await input.press("Enter");
  const working = log.locator("[data-team-working]");
  await expect(working).toContainText("@chief");
  await expect(working.locator("[data-bot-working]")).toBeVisible();
  await expect(log.getByText(prompt)).toHaveCount(1);
  posted.resolve(true);
  await expect(log.locator("[data-team-message]")).toHaveCount(1);
  await expect(working).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath("working.png") });
  done = true;
  const reply = log.locator('[data-team-message="answer"]');
  await expect(reply.getByRole("button", { name: "Copy message" })).toBeVisible();
  await expect(log.locator("[data-bot-avatar], [data-team-working]")).toHaveCount(0);
  await expect(log).not.toContainText("@chief");
  await page.screenshot({ path: testInfo.outputPath("answer.png") });
  await reply.getByRole("button", { name: "Copy message" }).click();
  await expect(reply.getByRole("button", { name: "Copied" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(answer);
  await reply.getByRole("button", { name: "Copy code" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("pnpm --filter @concors/desktop test");
  await reply.locator("strong").evaluate((node) => window.getSelection()?.selectAllChildren(node));
  await reply.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Copy selection" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("desktop tests");
  await log.getByText(prompt).hover();
  await log.getByRole("button", { name: "Ask again" }).click();
  await expect(input).toHaveValue(prompt);
  await expect(input).toBeFocused();
  expect(sends).toBe(1);
  await reply.getByRole("button", { name: "Reply in thread" }).click();
  await expect(page.getByLabel("Thread reply", { exact: true })).toBeVisible();
  await expect(page.locator("[data-team-thread-panel] [data-bot-avatar]")).toHaveCount(0);
});
