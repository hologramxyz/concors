import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";

const team = "497141d7-7756-46ad-a1f7-5af3dc35bc70";
const model = "deepseek/deepseek-v4.1-flash";

/** A team with a bot of the person's and a teammate's, and one private bot in the same workspace. */
async function withBots(page: Page) {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const bot = (id: string, more: object = {}) => ({
    id,
    name: id,
    owner: "e2e-user",
    model,
    appearance: null,
    sharedWith: [],
    canDm: true,
    role: `The ${id}'s job`,
    instructions: "Help.",
    ...more,
  });
  const room = (id: string, lastAt: string | null = null) => ({
    id,
    name: id,
    kind: "dm",
    visibility: "private",
    people: ["e2e-user"],
    bots: [id],
    topic: "",
    description: "",
    lastAt,
  });
  const view = {
    members: [{ id: "e2e-user", name: "Morgan" }],
    tasks: [],
    pulls: [],
    artifacts: [],
    actions: [],
    invites: [],
  };
  await page.route("**/api/v1/team/**", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          teams: [{ id: team, name: "Studio", owner: "e2e-user" }],
          invitations: [],
          models: [model],
          modelDetails: [
            {
              id: model,
              provider: "deepseek",
              name: "DeepSeek V4.1 Flash",
              inputPerMillion: 0.3,
              outputPerMillion: 1.2,
              contextWindow: 128000,
            },
          ],
          turnReserve: 250000,
          micros: 0,
          spent: 0,
          held: 0,
          ledger: [],
        },
      });
    if (path.endsWith(`/${team}`))
      return route.fulfill({
        json: {
          ...view,
          bots: [bot("scout"), bot("triage", { owner: "other" })],
          rooms: [room("scout", new Date().toISOString()), room("triage")],
        },
      });
    if (path.endsWith("/mine"))
      return route.fulfill({
        json: { ...view, bots: [bot("notes", { workspaceId: team })], rooms: [room("notes")] },
      });
    return route.fulfill({ json: { messages: [], reactions: [], turns: [], actions: [] } });
  });
  await page.goto("/");
}

test("Manage bots shows what each bot is, and its chat leads back to it", async ({ page }) => {
  await withBots(page);
  await page.getByRole("button", { name: "Workspace: Personal" }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  const row = page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: "Manage bots", exact: true });
  await row.click();

  const main = page.getByRole("main");
  const shared = main.getByRole("region", { name: "Team", exact: true });
  const own = main.getByRole("region", { name: "Personal", exact: true });
  await expect(shared.getByRole("listitem")).toHaveCount(2);
  await expect(own.getByRole("listitem")).toHaveCount(1);

  const scout = shared.getByRole("listitem").filter({ hasText: "scout" });
  await expect(scout).toContainText("The scout's job");
  await expect(scout).toContainText("DeepSeek V4.1 Flash");
  await expect(scout).toContainText("Concors Cloud");
  await expect(scout).not.toContainText("Only me");
  await expect(scout.getByTitle("Unread")).toBeVisible();
  await expect(own.getByRole("listitem")).toContainText("Only me");

  // Only the owner's cards have the pencil, which opens the bot's settings.
  await expect(
    shared.getByRole("listitem").filter({ hasText: "triage" }).getByRole("button", {
      name: "Edit bot",
    }),
  ).toHaveCount(0);
  await scout.hover();
  await scout.getByRole("button", { name: "Edit bot" }).click();
  await expect(page.getByRole("dialog", { name: "Bot settings" })).toContainText("scout");
  await page.keyboard.press("Escape");

  const search = main.getByRole("searchbox", { name: "Search bots" });
  await search.fill("NOT");
  await expect(main.getByRole("listitem")).toHaveCount(1);
  await expect(shared).toHaveCount(0);
  await search.fill("");

  await scout.getByRole("button", { name: "scout", exact: true }).click();
  await expect(page.getByPlaceholder("Message @scout")).toBeVisible();
  await expect(row).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  await expect(shared.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByPlaceholder("Message @scout")).toHaveCount(0);
});
