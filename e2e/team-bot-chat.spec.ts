import { openBotList } from "./support/bot-dock";
import { mockDictation } from "./support/dictation";
import { expect, signedIn, test } from "./signed-in";

test("a bot DM shows just the animated character while working and actions on the reply", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockDictation(page);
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
        expect(route.request().postDataJSON().text).toBe(prompt);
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

  // Simulate a cold start. The old SVG used to appear while this chunk was in flight.
  const character = Promise.withResolvers<boolean>();
  await page.route("**/bot-character-views-*.js", async (route) => {
    await character.promise;
    await route.continue();
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Engineering", exact: true }).click();
  await openBotList(page);
  const entry = page.getByRole("button", { name: bot, exact: true });
  const avatar = entry.locator("[data-bot-avatar]");
  await expect(avatar).toHaveCSS("width", "24px");
  await expect(entry.locator("svg[data-bot-avatar]")).toHaveCount(0);
  character.resolve(true);
  await expect(
    avatar.locator('[data-material-status="ready"], [data-body-glyph]').first(),
  ).toBeVisible({ timeout: 15000 });
  await expect(avatar).toHaveCSS("width", "24px");
  await entry.click();
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  // Its full chat is the page: the launcher does not show the only bot a second time.
  await expect(log).toBeVisible();
  await expect(page.getByRole("button", { name: "Bots", exact: true })).toBeVisible();
  await expect(page.getByText("Your bot", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Messages|Threads|Pins|Saved)$/ })).toHaveCount(
    0,
  );
  const input = page.getByPlaceholder("Message @chief");
  await expect(log.getByText("Hi, I’m chief.")).toBeVisible();
  const mic = page.getByRole("button", { name: "Start dictation" });
  const recording = page.getByRole("group", { name: "Dictation", exact: true });
  await expect(mic).toBeEnabled();
  await input.fill("How do");
  await input.press("Control+d");
  await expect(recording).toBeFocused();
  await page.evaluate(() => window.testDictation.result("discard"));
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("How do");
  // A team bot's own chat: Send is in the bot's colour, not the primary ink.
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toHaveAttribute("data-bot-send", "");
  await expect(send).not.toHaveCSS("background-color", "rgb(18, 18, 18)");
  await mic.click();
  await page.evaluate(() => window.testDictation.result("I run the"));
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    window.testDictation.result("I run the desktop tests?", true);
    window.testDictation.end();
  });
  const working = log.locator("[data-team-working]");
  const thinking = working.locator("[data-bot-working]");
  // 16 from the bot's name to what comes first, while the first message is sent and once it is.
  const gap = () =>
    log.evaluate((el) => {
      const name = document.querySelector("[data-agent-name]")?.getBoundingClientRect();
      const first = el.querySelector("[data-bot-greeting], [data-time-divider], [data-own-bubble]");
      return first && name ? Math.round(first.getBoundingClientRect().top - name.bottom) : null;
    });
  await expect(thinking).toBeVisible();
  await expect(thinking).toHaveAttribute("data-character-state", "thinking");
  await expect(working).toHaveAccessibleName("Agent is working: Thinking");
  // Three dots beside the avatar, then "Thinking": the only word a team bot has.
  await expect(working.locator(".team-typing > span")).toHaveCount(3);
  await expect(working.locator("[data-status-words]")).toHaveText("Thinking");
  await expect(working).toHaveText("Thinking");
  await expect(working.locator(":scope > *")).toHaveCount(1);
  await expect(log.getByText(prompt)).toHaveCount(1);
  expect(await gap()).toBe(16);
  posted.resolve(true);
  await expect(log.locator("[data-team-message]")).toHaveCount(1);
  expect(await gap()).toBe(16);
  await expect(working).toHaveCount(1);
  const bubble = log.locator("[data-team-message] [data-team-text]");
  const root = page.locator("html");
  const style = await root.getAttribute("data-corner-style");
  await root.evaluate((el) => el.setAttribute("data-corner-style", "square"));
  await expect(bubble).toHaveCSS("border-radius", "0px");
  await root.evaluate((el, previous) => {
    if (previous) el.setAttribute("data-corner-style", previous);
    else el.removeAttribute("data-corner-style");
  }, style);
  await expect(bubble).not.toHaveCSS("border-radius", "0px");
  await expect(
    thinking.locator('[data-material-status="ready"], [data-body-glyph]').first(),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("working.png") });
  done = true;
  const reply = log.locator('[data-team-message="answer"]');
  // In bubble chat a reply's time and actions float in its toolbar when it is hovered or focused,
  // and showing it moves nothing.
  const places = () =>
    log
      .locator("[data-team-message], [data-team-text], [data-bot-avatar]")
      .evaluateAll((all) => all.map((el) => JSON.stringify(el.getBoundingClientRect())));
  await page.mouse.move(0, 0);
  const toolbar = reply.locator("[data-bubble-toolbar]");
  await expect(toolbar).toHaveCSS("opacity", "0");
  const before = await places();
  await reply.locator("[data-team-text]").hover();
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect(reply.getByRole("button", { name: "Copy message" })).toBeVisible();
  await expect(toolbar.locator("time")).toBeVisible();
  expect(await places()).toEqual(before);
  // Bubble chat: the working status is gone and the bot's 24px avatar sits beside its reply.
  await expect(log.locator("[data-team-working]")).toHaveCount(0);
  await expect(reply.locator("[data-bot-avatar]")).toHaveCount(1);
  await expect(reply.locator("[data-bot-avatar]")).toHaveCSS("width", "24px");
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
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("desktop tests");
  await reply.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Copy selection" }).click({ timeout: 5000 });
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("desktop tests");
  await log.getByText(prompt).hover();
  await log.getByRole("button", { name: "Ask again" }).click();
  await expect(input).toHaveValue(prompt);
  await expect(input).toBeFocused();
  expect(sends).toBe(1);
  await reply.hover();
  await reply.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Reply in thread" }).click();
  await expect(page.getByLabel("Thread reply", { exact: true })).toBeVisible();
  // The thread shows the reply as a bubble too, its avatar beside it.
  await expect(page.locator("[data-team-thread-panel] [data-bot-avatar]")).toHaveCount(1);
  const thread = page.getByLabel("Thread reply", { exact: true });
  await expect(thread).toBeFocused();
  await page.keyboard.press("Control+d");
  await expect(recording).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(recording).toBeFocused();
  await page.evaluate(() => window.testDictation.result("A reply"));
  await page.getByRole("button", { name: "Edit dictated message" }).click();
  await page.evaluate(() => window.testDictation.end());
  await expect(thread).toHaveValue("A reply");
  await expect(input).toHaveValue(prompt);
  expect(sends).toBe(1);
});
