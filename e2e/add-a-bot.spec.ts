import { tmpdir } from "node:os";
import type { Page, TestInfo } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";
import { botAudience, newBot } from "./support/bot-dock";
import { seedProject } from "./support/projects";

const TEAM = "497141d7-7756-46ad-a1f7-5af3dc35bc70";

/** Someone in a team, on a computer with agents installed, who can also connect Devin or Grok Bot. */
async function teamMember(page: Page) {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  await page.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
    key: "concors:workspace:e2e-user",
    id: TEAM,
  });
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.fallback();
    const path = new URL(request.url()).pathname;
    return route.fulfill({
      json: path.endsWith("/team/")
        ? {
            personalSpaceId: "personal",
            privateBotWorkspaces: true,
            externalBots: true,
            externalSharing: true,
            teams: [{ id: TEAM, name: "Studio", owner: "e2e-user" }],
            invitations: [],
            models: ["fixture"],
            held: 0,
            spent: 0,
            micros: 0,
            turnReserve: 250000,
            ledger: [],
          }
        : {
            members: [
              { id: "e2e-user", name: "Morgan" },
              ...(path.endsWith("/personal") ? [] : [{ id: "other", name: "Maya" }]),
            ],
            bots: [],
            rooms: [],
            tasks: [],
            artifacts: [],
            pulls: [],
          },
    });
  });
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
}

async function capture(page: Page, info: TestInfo, name: string) {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.locator("[data-new-bot]").screenshot({
      path: info.outputPath(`${name}-${theme}.png`),
      animations: "disabled",
    });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("Add a bot asks who it is for on the first screen and says where it runs and who pays", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await teamMember(page);
  const dialog = await newBot(page);
  const line = dialog.locator("[data-bot-settings-line]");
  const who = dialog.getByRole("radiogroup", { name: "Who is it for" });
  const templates = dialog.getByRole("group", { name: "Templates" }).getByRole("button");
  const shown = async () => {
    for (const template of await templates.all())
      await expect(template).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: "Create bot", exact: true })).toBeInViewport({
      ratio: 1,
    });
  };

  // Only me, the default: on this computer, on the person's own account.
  await expect(who.getByRole("radio", { name: "Only me" })).toBeChecked();
  await expect(line).toContainText(/Runs on this computer with (Codex|Claude Code|OpenCode)/);
  await expect(line).toContainText("Uses your subscription or API key. No Concors credits");
  await expect(line).toContainText("Change");
  await expect(templates).toHaveCount(6);
  await shown();
  await capture(page, info, "only-me");

  // My team: Concors Cloud by itself, with who pays, and no popup to confirm.
  await botAudience(page, "My team");
  await expect(line).toContainText("Runs on Concors Cloud");
  await expect(line).toContainText("Each teammate uses their own bot credits");
  await expect(dialog).toContainText(
    "A team bot runs on Concors Cloud so it works when your computer is off.",
  );
  await expect(dialog.getByRole("button", { name: "Use Concors Cloud" })).toHaveCount(0);
  await shown();
  await capture(page, info, "my-team");
  // Which teammates can message it directly is still in Bot settings.
  await line.click();
  await expect(dialog.getByRole("checkbox", { name: "Maya" })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Access", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done", exact: true }).click();

  // Back to Only me, it runs where it did.
  await botAudience(page, "Only me");
  await expect(line).toContainText("Runs on this computer");

  // Connect stays one click from Create, and has no "Who is it for" of its own.
  const type = dialog.getByRole("radiogroup", { name: "Bot type" });
  await type.getByRole("radio", { name: "Connect your bots" }).click();
  await expect(dialog.getByRole("group", { name: "Your bot" })).toBeVisible();
  await expect(who).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await capture(page, info, "connect");
  await type.getByRole("radio", { name: "Create on Concors" }).click();
  await expect(who.getByRole("radio", { name: "Only me" })).toBeChecked();

  // A short window scrolls the templates rather than losing Create bot.
  await page.setViewportSize({ width: 1360, height: 560 });
  await expect(dialog.getByRole("button", { name: "Create bot", exact: true })).toBeInViewport({
    ratio: 1,
  });
});

test("outside a team Add a bot has nobody to ask about", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  const dialog = await newBot(page);
  await expect(dialog.getByRole("radiogroup", { name: "Who is it for" })).toHaveCount(0);
  await expect(dialog.locator("[data-bot-settings-line]")).toContainText("Runs on this computer");
});
