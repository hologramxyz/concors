import { openFullBot } from "./support/bot-dock";
import type { Locator, Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";

// The sidebar's footer (the account row) stays pinned and whole at every window height; only the
// list above it scrolls. The Settings sidebar keeps its own footer in view the same way.
const sizes = [
  { width: 1440, height: 900 },
  { width: 1280, height: 640 },
];
const user = "e2e-user";

async function team(page: Page) {
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [{ id: "pilot", name: "Design", owner: user }],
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
          members: [
            { id: user, name: "Pilot member" },
            { id: "maya", name: "Maya" },
          ],
          rooms: [
            // Enough channels that the list overflows the sidebar at both sizes.
            ...Array.from({ length: 24 }, (_, index) => `channel-${index + 1}`).map((id) => ({
              id,
              name: id,
              kind: "channel",
              people: [user, "maya"],
              bots: [],
            })),
            { id: "chief-dm", name: "chief", kind: "dm", people: [user], bots: ["chief"] },
            { id: "maya-dm", name: "Maya", kind: "dm", people: [user, "maya"], bots: [] },
          ],
          bots: [
            {
              id: "chief",
              name: "chief",
              role: "",
              instructions: "",
              appearance: null,
              owner: user,
              model: "openai/gpt-5",
              sharedWith: [],
              canDm: true,
            },
          ],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.includes("/rooms/"))
      return route.fulfill({ json: { messages: [], reactions: [], turns: [], actions: [] } });
    return route.fallback();
  });
  await page.goto("/?view=teams");
}

async function insideWindow(page: Page, element: Locator) {
  const box = await element.boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("The element or the window has no size");
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
}

for (const size of sizes) {
  test(`sidebar footer stays in view at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await team(page);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const account = sidebar.getByRole("button", { name: /^Account: / });
    // Person DMs became private channels on main: the last channel stands in for one.
    // The team's bots and channels show once it is the workspace chosen at the sidebar's top.
    await sidebar.getByRole("button", { name: "Workspace: Personal" }).click();
    await page.getByRole("menuitem", { name: "Design", exact: true }).click();
    for (const view of ["Tasks", "chief", "channel-24"]) {
      if (view === "chief") await openFullBot(page, "chief");
      else await sidebar.getByRole("button", { name: view, exact: true }).click();
      await expect(account).toBeVisible();
      await insideWindow(page, account);
    }

    await account.click();
    await page.getByRole("menuitem", { name: /^Settings/ }).click();
    const settings = page.getByRole("navigation", { name: "Settings" });
    await expect(settings).toBeVisible();
    await insideWindow(page, settings);
    // The list scrolls inside the sidebar; its last page comes into view without moving the footer.
    const last = settings.getByRole("button").last();
    await last.scrollIntoViewIfNeeded();
    await insideWindow(page, last);
    await insideWindow(page, settings);
  });
}
