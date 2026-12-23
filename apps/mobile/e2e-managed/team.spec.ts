import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

test("the phone keeps Tasks personal while team channels still work", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page, undefined, undefined, { teamPilot: true });
  await managedHost(page, true);
  const team = crypto.randomUUID(),
    room = crypto.randomUUID(),
    task = crypto.randomUUID();
  const messages: { id: string; userId: string; botId: null; text: string; createdAt: string }[] =
    [];
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "http://localhost:8088",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path.endsWith("/rooms/" + room)) {
      if (request.method() === "POST") {
        const body = request.postDataJSON() as { id: string; text: string; binding: null };
        expect(body.binding).toBeNull();
        messages.push({
          id: body.id,
          text: body.text,
          userId: "e2e-user",
          botId: null,
          createdAt: new Date().toISOString(),
        });
        return route.fulfill({ json: { id: body.id }, headers });
      }
      return route.fulfill({ json: { messages, turns: [], actions: [] }, headers });
    }
    if (path.endsWith("/" + team))
      return route.fulfill({
        headers,
        json: {
          members: [{ id: "e2e-user", name: "E2E User" }],
          rooms: [{ id: room, name: "shipping", kind: "channel", people: ["e2e-user"], bots: [] }],
          bots: [],
          tasks: [
            { id: task, title: "Check the build", stage: "review", description: null, botId: null },
          ],
          artifacts: [],
          pulls: [],
        },
      });
    return route.fulfill({
      headers,
      json: {
        teams: [{ id: team, name: "Studio", owner: "e2e-user" }],
        invitations: [],
        models: [],
        held: 0,
        spent: 0,
        turnReserve: 250000,
        micros: 0,
        ledger: [],
      },
    });
  });
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  const sidebar = ui.getByRole("button", { name: "Open sidebar", exact: true });
  await sidebar.click();
  await ui.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(ui.getByRole("group", { name: "Personal task view" })).toBeVisible();
  await expect(ui.getByRole("button", { name: /^Task board:|^New task$/ })).toHaveCount(0);
  await expect(ui.getByText("Check the build", { exact: true })).toHaveCount(0);
  await sidebar.click();
  await ui.getByRole("button", { name: "Artifacts", exact: true }).click();
  // Level 1 is the phone header's title; the page keeps its own for screen readers.
  await expect(ui.getByRole("heading", { level: 1, name: "Artifacts", exact: true })).toBeVisible();
  await expect(ui.getByLabel("Filter artifacts")).toHaveText("All");
  await expect(ui.getByRole("button", { name: /^Artifacts:/ })).toHaveCount(0);
  await sidebar.click();
  await ui.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await expect(ui.getByRole("dialog")).toContainText(
    "Switching workspaces changes bots and channels.",
  );
  await ui.getByRole("option", { name: "Studio", exact: true }).click();
  await ui.getByLabel("Filter artifacts").click();
  await ui.getByRole("option", { name: "Team", exact: true }).click();
  await expect(ui.getByRole("button", { name: /^Artifacts:/ })).toHaveCount(0);
  await sidebar.click();
  await ui.getByRole("button", { name: "shipping", exact: true }).click();
  await ui.getByRole("textbox", { name: "Message", exact: true }).fill("Phone review complete");
  await ui.getByRole("button", { name: "Send message" }).click();
  await expect(ui.getByRole("log", { name: "Conversation" })).toContainText(
    "Phone review complete",
  );
  await ui.getByRole("button", { name: "Search conversation" }).click();
  await ui.getByLabel("Search messages").fill("Phone review");
  await expect(ui.locator("[data-team-search]")).toContainText("1 match");
  await ui.getByRole("button", { name: "Close search" }).click();
  await ui.getByRole("button", { name: "Channel settings", exact: true }).click();
  await expect(ui.locator("[data-team-channel-settings]")).toBeVisible();
  await ui
    .locator("[data-team-channel-settings]")
    .getByRole("button", { name: "Close", exact: true })
    .first()
    .click();
  await ui.getByRole("button", { name: "Message actions" }).click();
  await expect(ui.getByRole("menuitem", { name: "React with 👍" })).toBeVisible();
  await expect(ui.getByRole("menuitem", { name: "Create task" })).toHaveCount(0);
  await expect(ui.getByRole("menuitem", { name: "Edit message" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("phone-actions.png") });
  await ui.getByRole("menuitem", { name: "Reply in thread" }).click();
  await expect(ui.getByLabel("Thread reply", { exact: true })).toBeVisible();
  const thread = ui
    .locator("[data-team-thread-panel]")
    .getByRole("heading", { name: "Thread", exact: true });
  const title = await thread.boundingBox(),
    menu = await sidebar.boundingBox();
  if (!title || !menu) throw new Error("The thread title or sidebar control is missing");
  expect(title.y).toBeGreaterThanOrEqual(menu.y + menu.height);
  await page.screenshot({ path: testInfo.outputPath("phone-thread.png") });
});
