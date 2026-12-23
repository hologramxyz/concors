import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in";

// With no channels the section is one "New channel" row where the first channel will be, and the
// header's + (the same action) is left out until there is a channel to sit above.
async function open(page: Page, rooms: unknown[]) {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          teams: [],
          invitations: [],
          models: ["fixture"],
          turnReserve: 250000,
          micros: 1000000,
          held: 0,
          spent: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/mine"))
      return route.fulfill({
        json: {
          members: [{ id: "e2e-user", name: "Morgan" }],
          rooms,
          bots: [],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    return route.fallback();
  });
  await page.goto("/?view=teams");
  return page.getByRole("region", { name: "Channels", exact: true });
}

test("an empty Channels section offers one New channel row and no header button", async ({
  page,
}) => {
  const channels = await open(page, []);
  const create = channels.getByRole("button", { name: "New channel", exact: true });
  await expect(create).toHaveCount(1);
  await expect(create).toHaveAttribute("data-slot", "sidebar-item");
  await create.click();
  await expect(page.getByLabel("Channel name")).toBeVisible();
});

test("the header button comes back once there is a channel", async ({ page }) => {
  const channels = await open(page, [
    {
      id: "general",
      name: "general",
      kind: "channel",
      visibility: "private",
      people: ["e2e-user"],
      bots: [],
    },
  ]);
  await expect(channels.getByRole("button", { name: "general", exact: true })).toBeVisible();
  const create = channels.getByRole("button", { name: "New channel", exact: true });
  await expect(create).toHaveCount(1);
  await expect(create).not.toHaveAttribute("data-slot", "sidebar-item");
});
