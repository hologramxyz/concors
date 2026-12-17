import { expect, signedIn, test } from "./signed-in";

test.beforeEach(async ({ page }) => {
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  await page.routeWebSocket(/\/ws(?:\?|$)/, (socket) => socket.close());
  await page.route("**/api/v1/team/", (route) =>
    route.fulfill({
      json: {
        teams: [],
        invitations: [],
        models: [],
        held: 0,
        spent: 0,
        turnReserve: 250000,
        micros: 0,
        ledger: [],
      },
    }),
  );
});

test("Tasks stays personal when the selected machine is offline", async ({ page }) => {
  await page.goto("/?view=teams");
  await expect(
    page.getByRole("heading", { name: "Connect a machine to see your work" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Create a team" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(New task|Task board:)/ })).toHaveCount(0);
});

test("a signed-in teammate lands on Teams with the machine offline", async ({ page }) => {
  await page.goto("/?view=teams");
  await expect(page.locator("[data-startup-screen]")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Connect a machine to see your work" }),
  ).toBeVisible();
});

test("a signed-in teammate can leave the machine startup screen for Teams", async ({ page }) => {
  await page.goto("/?view=workspaces");
  await page.getByRole("button", { name: "Open Teams" }).click({ timeout: 20_000 });
  await expect(
    page.getByRole("heading", { name: "Connect a machine to see your work" }),
  ).toBeVisible();
});
