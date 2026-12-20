import { test, expect, signedIn } from "./signed-in";

// Task comments share this picker (`mentions.tsx`), but the team board they live on is off for now
// (state.ts: manualBoardsEnabled), so the channel composer is where it can be reached.
test("typing @ in a channel lists teammates and bots, and Enter or Tab picks one", async ({
  page,
}) => {
  const user = "e2e-user";
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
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
    if (path.endsWith("/mine") || path.endsWith("/studio"))
      return route.fulfill({
        json: {
          members: [
            { id: user, name: "Morgan" },
            { id: "alex", name: "Alex Kim" },
          ],
          rooms: path.endsWith("/studio")
            ? [
                {
                  id: "general",
                  name: "general",
                  kind: "channel",
                  visibility: "public",
                  people: [user, "alex"],
                  bots: ["shared"],
                },
              ]
            : [],
          bots: [
            {
              id: "shared",
              name: "editor",
              role: "Writer",
              model: "fixture",
              owner: user,
              sharedWith: [],
              canDm: true,
            },
          ],
          tasks: path.endsWith("/studio")
            ? [
                {
                  id: "shared-task",
                  number: 1,
                  title: "Team backlog",
                  stage: "todo",
                  description: null,
                  botId: null,
                },
              ]
            : [],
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
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.fill("Can @");
  const menu = page.getByRole("listbox", { name: "Mention" });
  await expect(menu.getByRole("option")).toHaveText([/Alex Kim/, /@editor/]);
  await box.press("Enter");
  await box.pressSequentially("and @ed");
  await expect(menu.getByRole("option")).toHaveText([/@editor/]);
  await box.press("Tab");
  await expect(box).toHaveValue("Can @Alex and @editor ");
  await box.pressSequentially("@zz");
  await expect(menu).toHaveCount(0);
});
