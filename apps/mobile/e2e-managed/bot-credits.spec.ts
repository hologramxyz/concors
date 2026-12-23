import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

test("the phone shows bot costs before sending and leaves room to choose a model", async ({
  page,
}, testInfo) => {
  await signedIn(page, undefined, undefined, { teamPilot: true });
  await managedHost(page, true);
  const team = crypto.randomUUID(),
    room = crypto.randomUUID(),
    bot = crypto.randomUUID();
  const user = "e2e-user";
  const models = [
    "deepseek/flash",
    "moonshotai/kimi",
    "z-ai/glm",
    "anthropic/claude",
    "google/gemini",
  ];
  let model = models[0];
  let sent = 0;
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
        models,
        held: 0,
        micros: 125000,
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
    if (path.endsWith("/commands")) {
      model = req.postDataJSON().model;
      return reply({ id: bot });
    }
    if (path.endsWith("/rooms/" + room)) {
      if (req.method() === "POST") sent++;
      return reply({ messages: [], turns: [], actions: [] });
    }
    return route.fulfill({ status: 404, headers });
  });
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  const button = (name: string) => ui.getByRole("button", { name, exact: true });
  await button("Open sidebar").tap();
  await ui.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await ui.getByRole("option", { name: "Studio", exact: true }).click();
  const dock = ui.getByRole("button", { name: /^Bots(: |$)/ });
  await expect(dock).toBeVisible();
  expect((await dock.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  await dock.tap();
  const add = button("New bot");
  await expect(add).toBeVisible();
  expect((await add.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  await button("chief").tap();
  const balance = button("View bot usage");
  await expect(balance).toContainText("$0.125 available $0.25 required");
  await expect(balance).toHaveAccessibleDescription("$0.125 available $0.25 required");
  const draft = ui.getByPlaceholder("Message @chief");
  await draft.fill("Keep my draft");
  await expect(button("Send message")).toBeDisabled();
  await draft.press("Enter");
  await expect(draft).toHaveValue("Keep my draft");
  await page.screenshot({ path: testInfo.outputPath("bot-balance.png") });
  await button("Bot model").tap();
  const picker = ui.getByRole("dialog", { name: "Choose a model" });
  const providers = picker.getByRole("group", { name: "Providers" });
  await expect(providers).toBeVisible();
  await expect(picker.getByRole("searchbox")).not.toBeFocused();
  expect((await providers.boundingBox())?.height).toBeLessThan(70);
  await page.screenshot({ path: testInfo.outputPath("bot-picker.png") });
  await page.setViewportSize({ width: 320, height: 380 });
  await picker.getByRole("searchbox").fill("gemini");
  const gemini = picker.getByRole("button", { name: /gemini/i });
  await expect(gemini).toBeInViewport({ ratio: 0.95 });
  await page.screenshot({ path: testInfo.outputPath("bot-search.png") });
  await gemini.tap();
  await expect(button("Bot model")).toContainText(/gemini/i);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(draft).toHaveValue("Keep my draft");
  await balance.tap();
  await expect(ui.getByRole("region", { name: "Bot credits" })).toContainText("$0.125");
  expect(sent).toBe(0);
});
