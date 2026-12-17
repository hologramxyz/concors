import { tmpdir } from "node:os";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";
import { expect, signedIn, test } from "./signed-in";

test("a personal bot runs independently of coding projects while team bots stay managed", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const writes: string[] = [];
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    if (req.method() !== "GET") {
      writes.push(new URL(req.url()).pathname);
      return route.fulfill({ status: 400, json: { message: "No managed turns in this test" } });
    }
    return route.fulfill({
      json: new URL(req.url()).pathname.endsWith("/team/")
        ? {
            personalSpaceId: null,
            privateBotWorkspaces: true,
            teams: [
              { id: "497141d7-7756-46ad-a1f7-5af3dc35bc70", name: "Studio", owner: "e2e-user" },
            ],
            invitations: [],
            models: ["fixture"],
            held: 0,
            spent: 0,
            micros: 0,
            turnReserve: 250000,
            ledger: [],
          }
        : { members: [], bots: [], rooms: [], tasks: [], artifacts: [], pulls: [] },
    });
  });
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
  await button("Workspace: Personal").click();
  await item("Studio").click();
  await button("New bot").click();
  await expect(item("Personal bot")).toHaveText("Personal");
  await expect(item("Team bot")).toHaveText("Team");
  for (const choice of ["Personal bot", "Team bot"]) {
    expect(
      await item(choice).evaluate(
        (el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).whiteSpace === "nowrap",
      ),
    ).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath("menu.png"), animations: "disabled" });
  await item("Personal bot").click();
  const own = page.getByRole("radio", { name: "Your agent" });
  await expect(own).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Agent", exact: true })).toContainText(
    /Codex|Claude|OpenCode/,
  );
  await expect(page.getByRole("combobox", { name: "Project", exact: true })).toHaveCount(0);
  await page.getByLabel("Bot name").fill("scribe");
  await page.getByText("Role and responsibilities (optional)").click();
  await page.getByRole("textbox", { name: "Role", exact: true }).fill("Editor");
  await page
    .getByRole("textbox", { name: "Responsibilities", exact: true })
    .fill("Turn release notes into clear announcements.");
  await page.screenshot({ path: testInfo.outputPath("personal-bot.png") });
  await page.getByText("Concors Managed", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Concors Managed" })).toBeChecked();
  await expect(page.getByLabel("Bot name")).toHaveValue("scribe");
  await page.screenshot({ path: testInfo.outputPath("managed-bot.png") });
  await page.getByText("Your agent", { exact: true }).click();
  await page.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await button("Create bot").click();
  await expect(button("Workspace: Studio")).toBeVisible();
  await expect(button("Open in project")).toHaveCount(0);
  const prompt = page.getByPlaceholder("Message @scribe");
  await expect(prompt).toBeInViewport();
  await expect(page.getByRole("log", { name: "Conversation" })).toBeVisible();
  await expect(button("Send message")).toBeVisible();
  await expect(button("Bot model")).toBeVisible();
  await expect(button("Summarize the latest team notes")).toHaveCount(0);
  await expect(page.getByText("Only me", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Uses your Codex account/)).toHaveCount(0);
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("workspace-bot.png") });
  await prompt.fill("Draft the announcement.");
  await prompt.press("Enter");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible({ timeout: 15000 });
  await prompt.press("ArrowUp");
  await expect(prompt).toHaveValue("Draft the announcement.");
  await prompt.fill("");
  await page.reload();
  await button("scribe").click();
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  await button("Bot settings").click();
  await expect(page.getByRole("textbox", { name: "Responsibilities", exact: true })).toHaveValue(
    "Turn release notes into clear announcements.",
  );
  await button("Cancel").click();
  // A task is a separate coding chat. The bot never opens a project tab of its own.
  await button("Website").click();
  await button("New tab options").click();
  await item("New chat").click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  await button("Tasks").click();
  const done = page.getByRole("region", { name: "Done", exact: true });
  await expect(done).toContainText("Website");
  await button("Open bot chats").click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await dock.getByRole("button", { name: /scribe/ }).click();
  await expect(dock.getByRole("log")).toContainText("Draft the announcement.");
  await dock.getByPlaceholder("Message @scribe").fill("Shorten this draft");
  await dock.getByPlaceholder("Message @scribe").press("Enter");
  await expect(dock.getByRole("log")).toContainText("Shorten this draft");
  await button("Open full chat").click();
  await expect(page.getByRole("log")).toContainText("Shorten this draft");
  await button("New bot").click();
  await item("Team bot").click();
  await expect(page.getByText(/Concors Managed runs team bots/)).toBeVisible();
  await expect(own).toHaveCount(0);
  await button("Cancel").click();
  await button("Workspace: Studio").click();
  await item("Personal").click();
  await expect(button("scribe")).toHaveCount(0);
  await button("Workspace: Personal").click();
  await item("Studio").click();
  await button("scribe").click();
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("scribe")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("a user outside Teams can create a bot on a machine with no projects", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/team/")) requests.push(request.method());
  });
  await page.goto("/");

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("New bot").click();
  await expect(page.getByRole("radio", { name: "Your agent" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Concors Managed" })).toBeDisabled();
  await page.getByLabel("Bot name").fill("solo");
  await expect(page.getByLabel("Responsibilities", { exact: true })).toBeHidden();
  await button("Create bot").click();
  await expect(page.getByPlaceholder("Message @solo")).toBeInViewport();
  await button("Bot settings").click();
  await page
    .getByRole("textbox", { name: "Responsibilities" })
    .fill("Update the release checklist.");
  await button("Save changes").click();
  await expect(page.getByText("Update the release checklist.", { exact: true })).toBeInViewport();
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("solo")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("personal bots respect Queue, recover after Stop and can stop a pending question", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signedIn(page);
  await page.addInitScript(() => localStorage.setItem("concors.follow-ups", "queue"));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("New bot").click();
  await page.getByLabel("Bot name").fill("writer");
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @writer");
  async function send(text: string) {
    await prompt.fill(text);
    await prompt.press("Enter");
    await expect(prompt).toHaveValue("");
  }
  await send("hold");
  await expect(button("Stop response")).toBeVisible();
  await prompt.fill("steer this turn");
  await prompt.press("ControlOrMeta+Enter");
  await expect(page.getByRole("log")).toContainText("steer this turn");
  await expect(button("Remove queued message: steer this turn")).toHaveCount(0);
  await send("discard this");
  await button("Remove queued message: discard this").click();
  await expect(button("Remove queued message: discard this")).toHaveCount(0);
  await send("do this next");
  await expect(button("Remove queued message: do this next")).toBeVisible();
  await button("Stop response").click();
  await expect(page.getByText("Queue paused", { exact: true })).toBeVisible();
  await button("Resume queue").click();
  await expect(page.getByRole("log")).toContainText("do this next");
  await expect(button("Stop response")).toHaveCount(0);
  await send("primitive-form");
  const question = page.getByRole("checkbox", { name: "Unit tests Run the focused suite" });
  await expect(question).toBeVisible();
  await button("Stop response").click();
  await expect(question).toHaveCount(0);
  // This bot lives outside projects, so the shared daemon's project cleanup cannot remove it.
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("writer")).toHaveCount(0);
});

test("retrying a queued bot command with a different shortcut reuses its receipt", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const ids: string[] = [];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (
        request.type === "agent.request" &&
        request.operation.kind === "queue-add" &&
        request.operation.text === "/review"
      )
        ids.push(request.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      // The machine accepts the first request, but its receipt never reaches this client.
      if (ids.length === 1 && event.type === "agent.result" && event.requestId === ids[0]) return;
      socket.send(raw);
    });
  });
  await signedIn(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("New bot").click();
  await page.getByLabel("Bot name").fill("retrybot");
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @retrybot");
  await prompt.fill("hold");
  await prompt.press("Enter");
  await expect(button("Stop response")).toBeVisible();
  await prompt.fill("/review");
  await page.evaluate(() => {
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 35_000) return schedule(callback, delay, ...args);
      window.setTimeout = schedule;
      return schedule(callback, 250, ...args);
    };
  });
  await prompt.press("ControlOrMeta+Enter");
  const remove = button("Remove queued message: /review");
  await expect(remove).toBeVisible();
  await expect(prompt).toHaveValue("/review");
  await prompt.press("Enter");
  await expect.poll(() => ids.length).toBe(2);
  expect(ids[1]).toBe(ids[0]);
  await expect(prompt).toHaveValue("");
  await expect(remove).toHaveCount(1);
  await remove.click();
  await expect(remove).toHaveCount(0);
  await button("Stop response").click();
  await expect(button("Stop response")).toHaveCount(0);
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("retrybot")).toHaveCount(0);
});
