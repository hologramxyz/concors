import { expect, test } from "@playwright/test";
import type { TeamAutomation } from "@concors/api-client";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

test("a bot owner can schedule a prompt, pause it and switch to a webhook on a phone", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { teamPilot: true });
  await managedHost(page, true);
  const team = crypto.randomUUID(),
    room = crypto.randomUUID(),
    bot = crypto.randomUUID(),
    id = crypto.randomUUID();
  const user = "e2e-user",
    model = "deepseek/test";
  let items: TeamAutomation[] = [];
  const webhookBase = "https://example.test/hooks/";
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const headers = {
      "access-control-allow-origin": req.headers()["origin"] ?? "http://localhost:8088",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    const reply = (json: unknown) => route.fulfill({ headers, json });
    if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    if (path.endsWith("/team/"))
      return reply({
        teams: [{ id: team, name: "Studio", owner: user }],
        invitations: [],
        models: [model],
        held: 0,
        micros: 1000000,
        turnReserve: 250000,
        spent: 0,
        ledger: [],
      });
    if (path.endsWith("/" + team))
      return reply({
        members: [{ id: user, name: "Owner" }],
        rooms: [{ id: room, name: "chief", kind: "dm", people: [user], bots: [bot] }],
        bots: [
          {
            id: bot,
            name: "chief",
            role: "",
            owner: user,
            model,
            instructions: "Coordinate QA",
            sharedWith: [],
            canDm: true,
          },
        ],
        tasks: [],
        artifacts: [],
        pulls: [],
      });
    if (path.endsWith("/rooms/" + room)) return reply({ messages: [], turns: [], actions: [] });
    if (path.endsWith("/" + team + "/rooms/" + room + "/automations")) {
      if (req.method() === "GET") return reply({ items, webhookBase });
      const command = req.postDataJSON();
      if (command.kind === "save") {
        items = [
          {
            id,
            name: command.name,
            prompt: command.prompt,
            trigger: command.trigger,
            enabled: true,
            nextAt: null,
            lastAt: null,
            lastError: null,
            status: null,
          },
        ];
        return reply({ id, token: command.trigger.kind === "webhook" ? "once" : undefined });
      }
      expect(command.id).toBe(id);
      if (command.kind === "enable")
        items = items.map((item) => ({ ...item, enabled: command.enabled }));
      if (command.kind === "delete") items = [];
      return reply({ id });
    }
    return route.fulfill({ headers, status: 404 });
  });
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  const tap = (name: string) => ui.getByRole("button", { name, exact: true }).tap();
  await tap("Open sidebar");
  await ui.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await ui.getByRole("option", { name: "Studio", exact: true }).click();
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await tap("chief");
  await tap("Bot settings");
  await ui.getByRole("tab", { name: "Automations" }).tap();
  await tap("New automation");
  await ui.getByLabel("Name", { exact: true }).fill("Briefing");
  await ui.getByLabel("Prompt", { exact: true }).fill("Summarize the board.");
  await tap("Create automation");
  await expect(ui.getByText("Briefing", { exact: true })).toBeVisible();
  expect(items[0]?.trigger.kind).toBe("weekly");
  await tap("Pause");
  await expect(ui.getByText("Paused", { exact: true })).toBeVisible();
  await tap("Edit");
  await tap("Webhook");
  await tap("Save changes");
  await expect(ui.getByLabel("Authorization header", { exact: true })).toHaveValue("Bearer once");
  await expect(ui.getByLabel("POST URL", { exact: true })).toHaveValue(webhookBase + id);
  await tap("Done");
  await tap("Delete Briefing");
  await tap("Delete automation");
  await expect(ui.getByText("No automations yet")).toBeVisible();
});
