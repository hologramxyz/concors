import { openBotList } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// A team bot's reply reads as chat: it says what it is doing while its tools run, keeps its first
// note above that, and its answer arrives as a few short bubbles ending with an offer.
test("a bot reply says what it is doing and arrives as short bubbles", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  const user = "e2e-user",
    bot = "scout";
  const prompt = "How do we make that agent loop happen here?";
  const note = "I’ll check your open tasks and recent pull requests.";
  const answer = [
    note,
    "You already have most of the pieces, and 12 tasks are waiting on review while 3 are active.",
    "Want me to create the looper task and draft the reviewer prompt?",
  ].join("\n\n");
  const team = { id: "pilot", name: "Engineering", owner: user };
  const room = { id: "chat", name: bot, kind: "dm", people: [user], bots: [bot] };
  let messageId = "";
  // What the turn has said so far: the stream's frame, or settled.
  let frame: { seq: number; text: string; status?: string } | "done" = {
    seq: 1,
    text: "",
    status: "Checking open tasks on the board",
  };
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
              instructions: "Track the board",
              sharedWith: [],
              canDm: true,
            },
          ],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.endsWith("/turns/turn/stream"))
      return route.fulfill({
        contentType: "application/x-ndjson",
        body: JSON.stringify(frame === "done" ? { done: true } : frame) + "\n",
      });
    if (path.endsWith("/rooms/chat")) {
      if (request.method() === "POST") {
        messageId = request.postDataJSON().id;
        return route.fulfill({ json: { id: messageId } });
      }
      const mine = {
        id: messageId,
        userId: user,
        botId: null,
        text: prompt,
        createdAt: new Date(Date.now() - 2000).toISOString(),
      };
      const reply = {
        id: "answer",
        userId: null,
        botId: bot,
        text: answer,
        createdAt: new Date().toISOString(),
      };
      return route.fulfill({
        json: {
          messages: !messageId ? [] : frame === "done" ? [mine, reply] : [mine],
          turns: messageId
            ? [
                frame === "done"
                  ? { id: "turn", botId: bot, messageId, status: "done" }
                  : { id: "turn", botId: bot, messageId, status: "reserved", stream: frame },
              ]
            : [],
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
  await page.getByPlaceholder("Message @scout").fill(prompt);
  await page.keyboard.press("Enter");

  // Before it has said anything: what it is doing, beside its working avatar.
  const working = log.locator("[data-team-working]");
  await expect(working).toHaveAccessibleName("Agent is working: Checking open tasks on the board");
  await expect(working).toContainText("Checking open tasks on the board");

  // Its first note stays while the next tool runs, with what that tool is doing under it.
  frame = { seq: 2, text: note, status: "Reading concors #425" };
  const live = log.locator("[data-team-stream]");
  await expect(live.locator("[data-live-bubble]")).toHaveText(note);
  await expect(live.locator("[data-live-working]")).toHaveText("Reading concors #425");
  await page.screenshot({ path: testInfo.outputPath("working.png") });

  // The answer: a bubble per paragraph in one message, the last offering what it can do next.
  frame = "done";
  const message = log.locator('[data-team-message="answer"]');
  const bubbles = message.locator("[data-bot-bubble]");
  await expect(bubbles).toHaveCount(3);
  await expect(bubbles.first()).toHaveText(note);
  await expect(bubbles.last()).toHaveText(/^Want me to create the looper task/);
  await expect(log.locator("[data-team-working], [data-team-stream]")).toHaveCount(0);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await log.screenshot({ path: testInfo.outputPath("reply-" + scheme + ".png") });
  }
});
