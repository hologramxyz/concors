import { expect, test } from "./signed-in";
import { openBot } from "./support/team-bot";
import type { TeamAutomation, TeamAutomationCommand } from "../packages/api-client/src/team";
import { chooseOption } from "./support/select";

test("bot owners can schedule, pause, edit and remove private automations", async ({ page }) => {
  const button = await openBot(page);
  let items: TeamAutomation[] = [];
  let lastSave: TeamAutomationCommand | undefined;
  const webhookBase = "https://example.test/api/v1/team/hooks/";
  await page.route("**/rooms/chat/automations", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    if (route.request().method() === "GET") return route.fulfill({ json: { items, webhookBase } });
    const command = route.request().postDataJSON();
    const id = "report";
    if (command.kind === "save") {
      lastSave = command as TeamAutomationCommand;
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
  await expect(button("Automations")).toHaveCount(0);
  await button("Bot settings").click();
  const tab = (name: string) => page.getByRole("tab", { name });
  await tab("Automations").click();
  await button("New automation").click();
  await page.getByLabel("Name", { exact: true }).fill("Briefing");
  await page.getByLabel("Prompt", { exact: true }).fill("Summarize the board.");
  await tab("Access").click();
  await tab("Automations").click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue("Summarize the board.");
  await button("Fri").click();
  await page.getByLabel("Run at").fill("10:15");
  await expect(page.getByLabel("Callback secret", { exact: true })).toBeDisabled();
  await button("Create automation").click();
  await expect(page.getByText(/Mon, Tue, Wed, Thu at 10:15/)).toBeVisible();
  expect(lastSave).toMatchObject({ kind: "save" });
  expect(lastSave).not.toHaveProperty("callbackSecret");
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
  await chooseOption(page.getByRole("combobox", { name: "Repeat" }), "Every 30 minutes");
  await button("Save changes").click();
  // The form closes first: its select keeps a hidden native copy of the options for the form.
  await expect(page.getByRole("combobox", { name: "Repeat" })).toHaveCount(0);
  await expect(page.getByText("Every 30 minutes")).toBeVisible();
  await button("Edit").click();
  await button("Webhook").click();
  await button("Save changes").click();
  await tab("General").click();
  await expect(page.getByLabel("Authorization header", { exact: true })).toBeHidden();
  await tab("Automations").click();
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
test("bot owners can configure callbacks and see delivery receipts", async ({ page }) => {
  const button = await openBot(page);
  const webhookBase = "https://example.test/api/v1/team/hooks/";
  const callbackUrl = "https://example.test/receive";
  let item: TeamAutomation | undefined;
  const saves: TeamAutomationCommand[] = [];
  const callbackAt = "2026-12-16T20:00:00.000Z";
  let receipt: Pick<
    TeamAutomation,
    "lastCallbackAt" | "lastCallbackStatus" | "lastCallbackError" | "runs"
  > = {};
  await page.route("**/rooms/chat/automations", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    if (route.request().method() === "GET")
      return route.fulfill({ json: { items: item ? [{ ...item, ...receipt }] : [], webhookBase } });
    const command = route.request().postDataJSON() as TeamAutomationCommand;
    if (command.kind === "save") {
      saves.push(command);
      item = {
        id: "report",
        name: command.name,
        prompt: command.prompt,
        trigger: command.trigger,
        enabled: true,
        nextAt: null,
        lastError: null,
        lastAt: null,
        status: null,
        callbackUrl:
          command.callbackUrl === undefined ? (item?.callbackUrl ?? null) : command.callbackUrl,
        hasCallbackSecret:
          command.callbackSecret === undefined
            ? (item?.hasCallbackSecret ?? false)
            : !!command.callbackSecret,
      };
    }
    return route.fulfill({ json: { id: "report" } });
  });
  await button("Bot settings").click();
  await page.getByRole("tab", { name: "Automations" }).click();
  await button("New automation").click();
  await page.getByLabel("Name", { exact: true }).fill("Briefing");
  await page.getByLabel("Prompt", { exact: true }).fill("Summarize the board.");
  const urlInput = page.getByLabel("Callback URL", { exact: true });
  const secretInput = page.getByLabel("Callback secret", { exact: true });
  await urlInput.fill(callbackUrl);
  await secretInput.fill("fixture-callback-key");
  await button("Create automation").click();
  await expect(page.getByText("Callback configured", { exact: true })).toBeVisible();
  expect(saves[0]).toMatchObject({ callbackUrl, callbackSecret: "fixture-callback-key" });

  receipt = { lastCallbackAt: callbackAt, lastCallbackStatus: 204, lastCallbackError: null };
  await button("Edit").click();
  await expect(urlInput).toHaveValue(callbackUrl);
  await expect(secretInput).toHaveValue("");
  await expect(secretInput).toHaveAttribute("placeholder", "Leave blank to keep current secret");
  await button("Save changes").click();
  await expect(
    page.getByText("Callback delivered (204)", { exact: true }).locator("../.."),
  ).toHaveClass(/text-fg-secondary/);
  expect(saves[1]).not.toHaveProperty("callbackSecret");

  receipt = {
    lastCallbackAt: callbackAt,
    lastCallbackStatus: 503,
    lastCallbackError: "Callback returned HTTP 503",
    runs: [
      {
        id: "latest",
        at: callbackAt,
        status: "done",
        error: null,
        callbackStatus: 503,
        callbackError: "Delivery failed with HTTP 503",
      },
      {
        id: "prior",
        at: "2026-12-16T19:00:00Z",
        status: "failed",
        error: "Insufficient credits",
        callbackStatus: null,
      },
    ],
  };
  await button("Edit").click();
  await page.getByRole("checkbox", { name: "Clear saved secret" }).check();
  await button("Save changes").click();
  await expect(
    page.getByText("Callback failed (503)", { exact: true }).locator("../.."),
  ).toHaveClass(/text-status-danger/);
  await expect(page.getByText("Callback returned HTTP 503", { exact: true })).toBeVisible();
  expect(saves[2]).toHaveProperty("callbackSecret", null);
  const history = page.getByText("Recent runs (2)").locator("..");
  await expect(history.getByText("Insufficient credits")).toBeHidden();
  await history.locator("summary").click();
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("listitem").first()).toContainText("Completed");
  await expect(history.getByRole("listitem").first()).toContainText(
    "Delivery failed with HTTP 503",
  );
  await expect(history.getByText("Insufficient credits")).toBeVisible();

  await button("Edit").click();
  await urlInput.clear();
  await button("Save changes").click();
  await expect(button("Edit")).toBeVisible();
  await expect(page.getByText(/^Callback failed/)).toHaveCount(0);
  expect(saves[3]).toMatchObject({ callbackUrl: null, callbackSecret: null });

  const replacement = "https://other.example.test/hooks";
  await button("Edit").click();
  await urlInput.fill(callbackUrl);
  await secretInput.fill("test-key");
  await button("Save changes").click();
  await button("Edit").click();
  await urlInput.fill(replacement);
  await expect(page.getByText(/Changing the URL removes/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Clear saved secret" })).toHaveCount(0);
  await expect(secretInput).toHaveAttribute("placeholder", "Optional");
  await button("Save changes").click();
  await expect(button("Edit")).toBeVisible();
  expect(saves[5]).toMatchObject({ callbackUrl: replacement, callbackSecret: null });

  await button("Edit").click();
  await urlInput.fill(callbackUrl);
  await secretInput.fill("new-key");
  await button("Save changes").click();
  await expect(button("Edit")).toBeVisible();
  expect(saves[6]).toMatchObject({ callbackUrl, callbackSecret: "new-key" });
});

test("a shared bot does not expose owner controls", async ({ page }) => {
  const button = await openBot(page, false);
  await expect(page.getByPlaceholder("Message @chief")).toBeVisible();
  await expect(button("Automations")).toHaveCount(0);
  await expect(button("Bot model")).toHaveCount(0);
  await button("Bot settings").click();
  await expect(page.getByRole("tab", { name: "Automations" })).toHaveCount(0);
  await expect(button("Change bot model")).toHaveCount(0);
  await expect(button("Customize character")).toHaveCount(0);
  await expect(button("Edit bot")).toHaveCount(0);
  await page.getByRole("tab", { name: "Access" }).click();
  await expect(page.getByRole("combobox", { name: "Direct messages" })).toHaveCount(0);
  await expect(button("Add to channel")).toHaveCount(0);
  await expect(page.getByRole("tabpanel").getByText("Shared with you")).toBeVisible();
});
