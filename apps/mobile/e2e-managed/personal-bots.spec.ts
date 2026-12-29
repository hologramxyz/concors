import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

test("the phone provisions a private space once for a first bot and its channel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page, undefined, undefined, { teamPilot: true });
  await managedHost(page, true);
  const space = crypto.randomUUID(),
    bot = crypto.randomUUID(),
    room = crypto.randomUUID(),
    channel = crypto.randomUUID();
  let created = 0;
  let hasBot = false;
  let hasRoom = false;
  let hasChannel = false;
  const owner = "e2e-user";
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "http://localhost:8088",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path.endsWith("/team/")) {
      expect(request.method()).toBe("GET");
      return route.fulfill({
        headers,
        json: {
          personalSpaceId: created ? space : null,
          teams: [],
          invitations: [],
          models: ["fixture"],
          held: 0,
          spent: 0,
          turnReserve: 250000,
          micros: 10000000,
          ledger: [],
        },
      });
    }
    if (path.endsWith("/personal")) {
      expect(request.method()).toBe("POST");
      expect(request.postDataJSON()).toEqual({});
      created++;
      return route.fulfill({ headers, json: { id: space } });
    }
    if (path.endsWith("/" + space))
      return route.fulfill({
        headers,
        json: {
          members: [{ id: owner, name: "E2E User" }],
          rooms: [
            ...(hasRoom
              ? [{ id: room, name: "reviewer", kind: "dm", people: [owner], bots: [bot] }]
              : []),
            ...(hasChannel
              ? [
                  {
                    id: channel,
                    name: "drafts",
                    kind: "channel",
                    visibility: "private",
                    people: [owner],
                    bots: [bot],
                  },
                ]
              : []),
          ],
          bots: hasBot
            ? [{ id: bot, name: "reviewer", owner, model: "fixture", sharedWith: [], canDm: true }]
            : [],
          tasks: [],
          artifacts: [],
          pulls: [],
        },
      });
    if (path.endsWith("/" + space + "/commands")) {
      const command = request.postDataJSON();
      if (command.kind === "bot") {
        expect(command).toMatchObject({
          name: "reviewer",
          role: "Code reviewer",
          people: [],
          appearance: expect.objectContaining({ material: expect.any(String) }),
        });
        hasBot = true;
        return route.fulfill({ headers, json: { id: bot } });
      }
      expect(command).toMatchObject({ kind: "room", people: [], bots: [bot] });
      if (command.type === "channel") {
        expect(command).toMatchObject({ name: "drafts", visibility: "private" });
        hasChannel = true;
        return route.fulfill({ headers, json: { id: channel } });
      }
      expect(command.type).toBe("dm");
      hasRoom = true;
      return route.fulfill({ headers, json: { id: room } });
    }
    if (path.endsWith("/rooms/" + room) || path.endsWith("/rooms/" + channel))
      return route.fulfill({ headers, json: { messages: [], turns: [], actions: [] } });
    return route.fulfill({ headers, status: 404, json: { message: "Unexpected request" } });
  });
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  const button = (name: string) => ui.getByRole("button", { name, exact: true });
  await ui.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await button("New bot").click();
  const dialog = ui.locator("[data-new-bot]");
  await dialog.getByLabel("Bot settings", { exact: true }).click();
  const runtime = dialog.getByRole("combobox", { name: "Runs on" });
  await runtime.click();
  await ui.getByRole("option", { name: "Second machine", exact: true }).click();
  await expect(runtime).toContainText("Second machine");
  await runtime.click();
  await ui.getByRole("option", { name: "Concors Cloud", exact: true }).click();
  await button("Done").click();
  await button("Reviewer").click();
  await expect(button("Edit avatar")).toBeVisible();
  await button("Create bot").click();
  await expect(ui.getByPlaceholder("Message @reviewer")).toBeVisible();
  await button("Open sidebar").click();
  await button("New channel").click();
  const option = ui.getByRole("menuitem", { name: "Channel with my bots" });
  await expect(option.or(ui.getByLabel("Channel name"))).toBeVisible();
  if (await option.isVisible()) await option.click();
  await ui.getByLabel("Channel name").fill("drafts");
  await ui.getByLabel("@reviewer", { exact: true }).check();
  await button("Create channel").click();
  const composer = ui.getByRole("textbox", { name: "Message", exact: true });
  await expect(composer).toBeVisible();
  await expect(composer).toHaveAccessibleDescription("Message private channel drafts");
  expect(created).toBe(1);
});
