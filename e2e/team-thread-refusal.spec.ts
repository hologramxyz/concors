import { test, expect, signedIn } from "./signed-in";

// A reply the server refuses (a connected bot still answering another thread) is reported where it
// was typed: in the thread, above its composer, with the text kept.
test("a refused thread reply is reported in the thread and keeps its text", async ({ page }) => {
  const user = "e2e-user";
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const refusal = "@orbit is still answering in another thread. Try again shortly.";
  const at = (i: number) => new Date(1700000000000 + i * 60000).toISOString();
  const messages = [
    { id: "one", text: "Thread one", userId: user, botId: null, createdAt: at(0), cards: [] },
    { id: "two", text: "Thread two", userId: user, botId: null, createdAt: at(1), cards: [] },
  ];
  let sends = 0;
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          teams: [{ id: "studio", name: "Studio", owner: user }],
          invitations: [],
          models: ["fixture"],
          turnReserve: 250000,
          micros: 1000000,
          held: 0,
          spent: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/rooms/general") && req.method() === "POST") {
      sends++;
      return route.fulfill({ status: 409, json: { message: refusal } });
    }
    if (path.endsWith("/rooms/general"))
      return route.fulfill({ json: { messages, before: null, turns: [], actions: [] } });
    if (path.endsWith("/mine") || path.endsWith("/studio"))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Morgan" }],
          rooms: path.endsWith("/studio")
            ? [
                {
                  id: "general",
                  name: "general",
                  kind: "channel",
                  visibility: "public",
                  people: [user],
                  bots: [],
                },
              ]
            : [],
          bots: [],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    return route.fallback();
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/?view=teams");
  await button("Workspace: Personal").click();
  await page.getByRole("menuitem", { name: "Studio" }).click();
  await button("general").click();
  const row = page.locator("[data-team-message]").filter({ hasText: "Thread two" });
  await row.hover();
  await row.getByRole("button", { name: "Reply in thread" }).click();
  const panel = page.locator("[data-team-thread-panel]");
  const reply = page.getByLabel("Thread reply", { exact: true });
  await reply.fill("@orbit check two");
  await reply.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText(refusal);
  expect(sends).toBe(1);
  await expect(reply).toHaveValue("@orbit check two");
  // Only there: the channel's own composer has nothing to report.
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(page.getByText("@orbit check two")).toHaveCount(1);
});
