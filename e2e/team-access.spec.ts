import { expect, signedIn, test } from "./signed-in";
test("a regular account keeps personal artifacts without loading Teams, even with a team link", async ({
  page,
}) => {
  await signedIn(page);
  const calls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/team/")) calls.push(req.url());
  });
  await page.goto("/?view=teams");
  await expect(
    page.getByRole("button", { name: "Open project menu", exact: true }).first(),
  ).toBeEnabled();
  await expect(page.getByRole("button", { name: "Pull requests", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.getByRole("group", { name: "Personal task view" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Task board:/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New task" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Supervisor|Overview)$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Artifacts", exact: true }).click();
  await expect(page.getByLabel("Filter artifacts")).toHaveText("All");
  await expect(page.getByText("From the team")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Artifacts:/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Account:/ }).click();
  await expect(page.getByRole("menuitem", { name: "Create a team" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Settings" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("button", { name: /^(Team|Bot credits)$/ })).toHaveCount(0);
  expect(calls).toEqual([]);
});
test("an unfunded pilot admin can see Bot credits without checkout", async ({ page }) => {
  await signedIn(page, undefined, undefined, { teamPilot: true });
  await page.route("**/api/v1/billing?*", (route) =>
    route.fulfill({
      json: {
        configured: true,
        waived: true,
        hasPaymentMethod: false,
        card: null,
        paymentFailedAt: null,
        prices: [],
      },
    }),
  );
  await page.route("**/api/v1/team/", (route) =>
    route.fulfill({
      json: {
        teams: [],
        invitations: [],
        models: [],
        turnReserve: 250000,
        micros: 0,
        spent: 0,
        held: 0,
        ledger: [],
      },
    }),
  );
  await page.goto("/?view=supervisor");
  await expect(page.getByRole("button", { name: "Tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Supervisor|Overview)$/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await page
    .getByRole("region", { name: "Account & team" })
    .getByRole("button", { name: "Billing & usage", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "Bot credits" })).toContainText(
    "You need $0.25 available per bot",
  );
  await expect(page.getByRole("region", { name: "Payment method" })).toHaveCount(0);
  await expect(page.getByText("No bot activity yet")).toBeHidden();
  await page.getByText("Recent activity", { exact: true }).click();
  await expect(page.getByText("No bot activity yet")).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("bot-credits.png"),
    animations: "disabled",
  });
  await expect(page.getByRole("button", { name: /buy|add .*credits/i })).toHaveCount(0);
});

test("personal artifacts stay available when the team cannot load", async ({ page }) => {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  await page.route("**/api/v1/team/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "OPTIONS") return route.fallback();
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          teams: [
            { id: "group", name: "Studio", owner: "other" },
            { id: "second", name: "Design", owner: "other" },
          ],
          invitations: [],
          models: [],
          turnReserve: 250000,
          micros: 0,
          held: 0,
          spent: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/mine") || path.endsWith("/second"))
      return route.fulfill({
        json: {
          members: [],
          rooms: [],
          bots: [],
          tasks: [],
          pulls: [],
          artifacts: [
            {
              id: "note",
              title: path.endsWith("/mine") ? "Private review" : "Design review",
              body: "My review notes\nCheck the mobile layout.",
              url: null,
            },
          ],
        },
      });
    if (path.endsWith("/group"))
      return route.fulfill({ status: 503, json: { message: "Offline" } });
    return route.fallback();
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const workspace = page.getByRole("button", { name: /^Workspace: / });
  const chooseWorkspace = async (name: string) => {
    await expect(workspace).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^(Artifacts|Task board):/ })).toHaveCount(0);
    await workspace.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
    await expect(workspace).toHaveAccessibleName("Workspace: " + name);
  };
  await page.goto("/?view=teams");
  await button("Artifacts").click();
  await expect(page.getByLabel("Filter artifacts")).toHaveText("All");
  await expect(page.getByRole("heading", { name: "Private review" })).toBeVisible();
  await expect(page.getByRole("region", { name: "From the team" })).toHaveCount(0);
  await chooseWorkspace("Studio");
  await expect(page.getByRole("heading", { name: "Private review" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Couldn’t load shared artifacts.");
  await chooseWorkspace("Design");
  await expect(page.getByRole("heading", { name: "Design review" })).toBeVisible();
  await chooseWorkspace("Personal");
  await expect(page.getByRole("heading", { name: "Private review" })).toBeVisible();
  await page.getByRole("button", { name: "Read", exact: true }).click();
  await expect(page.getByText(/Check the mobile layout/)).toBeVisible();

  await chooseWorkspace("Design");
  await button("Tasks").click();
  await expect(page.getByRole("group", { name: "Personal task view" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Task board:/ })).toHaveCount(0);
  await button("Pull requests").click();
  await expect(page.getByRole("heading", { name: "Pull requests", exact: true })).toBeVisible();
  await expect(workspace).toHaveAccessibleName("Workspace: Design");
  await workspace.click();
  await page.getByRole("menuitem", { name: "Manage teams" }).click();
  await expect(page.getByText("Only the owner can edit this team.")).toBeVisible();
  await expect(page.getByLabel("Team name")).toHaveCount(0);
  await expect(button("Design")).toHaveCount(0);
});

test("an owner can rename a team, set a local image and remove it", async ({ page }) => {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const team = { id: "studio", name: "Studio", owner: "e2e-user", logo: null as string | null };
  const writes: { name: string; logo: string | null }[] = [];
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (req.method() === "OPTIONS") return route.fallback();
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [team],
          invitations: [],
          models: [],
          turnReserve: 250000,
          micros: 0,
          held: 0,
          spent: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/studio/commands")) {
      const body = req.postDataJSON();
      expect(body.kind).toBe("profile");
      writes.push(body);
      team.name = body.name;
      team.logo = body.logo;
      return route.fulfill({ json: { id: team.id } });
    }
    return route.fulfill({
      json: {
        members: [{ id: "e2e-user", name: "Morgan" }],
        rooms: [],
        bots: [],
        tasks: [],
        pulls: [],
        artifacts: [],
      },
    });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/?view=teams");
  await button("Workspace: Personal").click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await button("Workspace: Studio").click();
  await page.getByRole("menuitem", { name: "Manage teams" }).click();
  const picture = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 150;
    c.height = 120;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Missing canvas context");
    ctx.fillStyle = "tomato";
    ctx.fillRect(0, 0, 150, 120);
    return c.toDataURL("image/jpeg").split(",")[1];
  });
  await page.getByLabel("Team name").fill("Design lab");
  await page.getByLabel("Team logo").setInputFiles({
    name: "brand.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(picture ?? "", "base64"),
  });
  await expect(button("Change logo")).toBeVisible();
  await button("Save changes").click();
  await expect(button("Save changes")).toBeDisabled();
  await expect.poll(() => writes[0]?.logo).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
  expect(writes[0]?.logo?.length).toBeLessThanOrEqual(16384);
  await button("Remove").click();
  await button("Save changes").click();
  await expect.poll(() => writes[1]?.logo).toBe(null);
  await button("Back to app").click();
  await expect(button("Workspace: Design lab")).toBeVisible();
});
