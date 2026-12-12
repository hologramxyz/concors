import { expect, test } from "./signed-in";
import { openBot } from "./support/team-bot";
import type { TeamAutomation } from "../packages/api-client/src/team";

test("bot owners can schedule, pause, edit and remove private automations", async ({ page }) => {
  const button = await openBot(page);
  let items: TeamAutomation[] = [];
  const webhookBase = "https://example.test/api/v1/team/hooks/";
  await page.route("**/rooms/chat/automations", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    if (route.request().method() === "GET") return route.fulfill({ json: { items, webhookBase } });
    const command = route.request().postDataJSON();
    const id = "report";
    if (command.kind === "save") {
      items = [
        {
          id,
          name: command.name,
          prompt: command.prompt,
          trigger: command.trigger,
          enabled: true,
          nextAt: null,
          lastError: null,
          lastAt: null,
          status: null,
        },
      ];
    } else if (command.kind === "enable") {
      items = items.map((item) => ({ ...item, enabled: command.enabled }));
    } else if (command.kind === "delete") items = [];
    return route.fulfill({
      json: { id, token: command.trigger?.kind === "webhook" ? "show-once" : undefined },
    });
  });
  await button("Automations").click();
  await button("New automation").click();
  await page.getByLabel("Name", { exact: true }).fill("Briefing");
  await page.getByLabel("Prompt", { exact: true }).fill("Summarize the board.");
  await button("Fri").click();
  await page.getByLabel("Run at").fill("10:15");
  await button("Create automation").click();
  await expect(page.getByText(/Mon, Tue, Wed, Thu at 10:15/)).toBeVisible();
  expect(items[0]?.trigger).toMatchObject({
    kind: "weekly",
    days: [1, 2, 3, 4],
    time: "10:15",
    timezone: expect.any(String),
  });
  await button("Pause").click();
  await expect(page.getByText("Paused", { exact: true })).toBeVisible();
  await button("Resume").click();
  await button("Edit").click();
  await button("Interval").click();
  await page.getByRole("combobox", { name: "Repeat" }).selectOption("30");
  await button("Save changes").click();
  await expect(page.getByText("Every 30 minutes")).toBeVisible();
  await button("Edit").click();
  await button("Webhook").click();
  await button("Save changes").click();
  await expect(page.getByLabel("Authorization header", { exact: true })).toHaveValue(
    "Bearer show-once",
  );
  await expect(page.getByLabel("POST URL", { exact: true })).toHaveValue(webhookBase + "report");
  await button("Done").click();
  await expect(page.getByLabel("Authorization header", { exact: true })).toHaveCount(0);
  await button("Delete Briefing").click();
  await button("Delete automation").click();
  await expect(page.getByText("No automations yet")).toBeVisible();
});
test("a shared bot does not expose owner controls", async ({ page }) => {
  const button = await openBot(page, false);
  await expect(page.getByPlaceholder("Message @chief")).toBeVisible();
  await expect(button("Automations")).toHaveCount(0);
  await expect(button("Bot model")).toHaveCount(0);
});
