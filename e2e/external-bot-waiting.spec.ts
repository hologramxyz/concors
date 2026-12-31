import { randomUUID } from "node:crypto";
import { openBotChat } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// A connected bot streams nothing, so what its answer is waiting on is said in the chat, where
// the answer will appear: on its way, with the bot, taking a while, or never arrived.
for (const provider of ["devin", "grok-bot"] as const) {
  const runner = provider === "devin" ? "Devin" : "Grok Bot";
  test("a connected " + runner + " bot's answer is awaited in the chat", async ({ page }) => {
    test.setTimeout(60000);
    await signedIn(page, "Morgan", undefined, { teamPilot: true });
    const team = randomUUID(),
      room = randomUUID(),
      bot = randomUUID(),
      actor = "e2e-user";
    const name = provider === "devin" ? "product-engineer" : "writer";
    let external: object = {
      state: "ready",
      replyState: "verified",
      sessionUrl: null,
      detail: null,
    };
    let messages: { id: string; userId: string | null; createdAt: string }[] = [];
    const set = (patch: object) => (external = { ...external, ...patch });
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
      if (path.endsWith("/rooms/" + room)) {
        if (req.method() === "POST") {
          const body = req.postDataJSON() as { id: string; text: string };
          messages.push({
            id: body.id,
            userId: actor,
            botId: null,
            text: body.text,
            createdAt: new Date().toISOString(),
          } as (typeof messages)[number]);
          set({ pendingReplies: 1 });
          return route.fulfill({ json: { id: body.id } });
        }
        return route.fulfill({ json: { messages, actions: [], turns: [], external } });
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
    await dock.getByRole("button", { name: "Expand", exact: true }).click();
    const shot = async (file: string) => {
      if (!process.env["CONCORS_SCREENS"] || provider !== "grok-bot") return;
      await page.waitForTimeout(600);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: `screens/bot-waiting-${file}-${colorScheme}.png` });
      }
      await page.emulateMedia({ colorScheme: "light" });
    };
    const waiting = page.locator("[data-team-working]");
    const line = page.getByRole("status").filter({ hasText: runner });

    await expect(waiting).toHaveCount(0);
    const composer = page.getByPlaceholder("Message @" + name);
    await composer.fill("Draft the launch post");
    await composer.press("Enter");

    // The row sits under the message it answers, and the line above the composer no longer
    // repeats it.
    await expect(waiting).toHaveAccessibleName("Agent is working: Working");
    await expect(waiting).toHaveText("Working");
    await expect(line).toHaveText(runner);
    const top = (box: { y: number } | null) => box?.y ?? NaN;
    expect(top(await waiting.boundingBox())).toBeGreaterThan(
      top(await page.getByText("Draft the launch post").boundingBox()),
    );
    await shot("waiting");

    // The provider is still running the session.
    set({ state: "working", pendingReplies: 0 });
    await expect(waiting).toHaveText("Working");

    // Slow: asked more than two minutes ago and still unanswered.
    messages = messages.map((m) => ({
      ...m,
      createdAt: new Date(Date.now() - 3 * 60_000).toISOString(),
    }));
    set({ state: "ready", pendingReplies: 1 });
    await expect(waiting).toHaveText("Still working");
    await shot("slow");

    // The request ran out: no answer to it can arrive, and the row says what to do.
    set({ pendingReplies: 0 });
    await expect(waiting).toHaveText("No reply arrived. Send it again");
    await expect(waiting).toHaveAccessibleName("No reply arrived. Send it again");
    await expect(waiting.locator(".team-typing")).toHaveCount(0);
    await shot("no-reply");

    // Weeks later the chat no longer says so.
    const sent = messages;
    messages = sent.map((m) => ({
      ...m,
      createdAt: new Date(Date.now() - 21 * 24 * 60 * 60_000).toISOString(),
    }));
    await expect(waiting).toHaveCount(0);
    messages = sent;

    // The answer takes the row's place.
    set({ pendingReplies: 1 });
    await expect(waiting).toHaveText("Still working");
    messages.push({
      id: randomUUID(),
      userId: null,
      botId: bot,
      text: "Here is the draft.",
      createdAt: new Date().toISOString(),
    } as (typeof messages)[number]);
    set({ pendingReplies: 0 });
    await expect(page.getByText("Here is the draft.")).toBeVisible();
    await expect(waiting).toHaveCount(0);
    await shot("answered");
  });
}
