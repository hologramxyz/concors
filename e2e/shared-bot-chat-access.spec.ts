import { randomUUID } from "node:crypto";
import { openBotChat } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// The server refuses the key of a Devin bot that is shared with teammates, so its settings must
// not say Devin can work the owner's chats.
for (const shared of ["one teammate", "the whole team", "no one"] as const) {
  test("chat access for a Devin bot shared with " + shared, async ({ page }, testInfo) => {
    await signedIn(page, "Morgan", undefined, { teamPilot: true });
    const team = randomUUID(),
      room = randomUUID(),
      bot = randomUUID(),
      actor = "e2e-user";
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
            devinControl: true,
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
      if (path.endsWith("/rooms/" + room))
        return route.fulfill({
          json: {
            messages: [],
            actions: [],
            turns: [],
            external: {
              state: "ready",
              replyState: "configured",
              control: "on",
              sessionUrl: null,
              detail: null,
            },
          },
        });
      return route.fulfill({
        json: {
          members: [
            { id: actor, name: "Morgan" },
            { id: "teammate", name: "Riley" },
          ],
          bots: [
            {
              id: bot,
              name: "reviewer",
              owner: actor,
              model: "",
              canDm: true,
              sharedWith: shared === "one teammate" ? ["teammate"] : [],
              ...(shared === "the whole team" ? { sharedWithTeam: true } : {}),
              externalProvider: "devin",
            },
          ],
          rooms: [{ id: room, name: "reviewer", kind: "dm", people: [actor], bots: [bot] }],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    });
    await page.goto("/");
    await openBotChat(page, "reviewer");
    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await page.getByRole("button", { name: "Bot settings", exact: true }).click();
    const access = page.locator("section", {
      has: page.getByRole("heading", { name: "Chat access", exact: true }),
    });
    await expect(access).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("chat-access.png"),
      animations: "disabled",
    });
    const only = page.getByText(/Only you can message this bot/);
    const scope = page.getByText(/this key also lets Devin read, message and start chats/);
    if (shared === "no one") {
      await expect(access.getByText("On", { exact: true })).toBeVisible();
      await expect(access.getByRole("button", { name: "Turn off", exact: true })).toBeVisible();
      await expect(scope).toBeVisible();
      await expect(only).toBeVisible();
      return;
    }
    await expect(access.getByText("Off", { exact: true })).toBeVisible();
    await expect(access.getByText(/Off while this bot is shared with teammates/)).toBeVisible();
    await expect(access.getByRole("button")).toHaveCount(0);
    await expect(scope).toHaveCount(0);
    await expect(only).toHaveCount(0);
    await expect(
      page.getByText(
        shared === "the whole team"
          ? /Everyone in the team can message this bot/
          : /You and 1 teammate can message this bot/,
      ),
    ).toBeVisible();
  });
}
