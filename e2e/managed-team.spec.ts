import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";
import { seedProject } from "./support/projects";
interface Person {
  id: string;
  name: string;
  email: string;
  token: string;
}
interface Fixture {
  url: string;
  users: [Person, Person];
}

async function expectDialogFits(dialog: Locator) {
  // Changing width can remount the 3D character previews. Allow the same
  // rendering time as other interactions before judging the settled layout.
  await expect
    .poll(
      () =>
        dialog.evaluate((root) =>
          [root, ...root.querySelectorAll("*")].every(
            (area) =>
              (area !== root && getComputedStyle(area).overflowY !== "auto") ||
              area.scrollWidth <= area.clientWidth,
          ),
        ),
      { timeout: 15000 },
    )
    .toBe(true);
}
async function connect(page: Page, fixture: Fixture, person: Person) {
  await signedIn(page, person.name, undefined, {
    teamPilot: true,
    userId: person.id,
    email: person.email,
  });
  await page.route("https://profiles.example.test/*", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="23" fill="teal"/></svg>',
    }),
  );
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const uri = new URL(route.request().url());
    const path = uri.pathname + uri.search;
    const response = await route.fetch({
      url: fixture.url + path,
      headers: { authorization: "Bearer " + person.token, "content-type": "application/json" },
    });
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "access-control-allow-origin":
          route.request().headers()["origin"] ?? new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
    });
  });
  await page.goto("/");
}
test("two teammates share a board and a bot runs the sender's work on their own machine", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const server = process.env["CONCORS_TEAM_SERVER_DIR"],
    database = process.env["TEST_TEAM_DATABASE_URL"];
  test.skip(
    !server || !database,
    "Set the control-plane checkout and a disposable PostgreSQL URL for this cross-repository test.",
  );
  if (!server || !database) return;
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const dir = await mkdtemp(join(tmpdir(), "team-browser-")),
    path = join(dir, "sessions.json");
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/support/team-browser.ts", path],
    {
      cwd: server,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATABASE_URL: database,
        PUBLIC_API_URL: "http://localhost:3000",
        CORS_ORIGINS: "http://localhost:1420",
      },
    },
  );
  const closed = new Promise((resolve) => child.once("close", resolve));
  const peer = await browser.newContext({ baseURL });
  try {
    await expect
      .poll(
        async () => {
          if (child.exitCode !== null) throw new Error("Control plane exited");
          return readFile(path, "utf8").then(
            () => true,
            () => false,
          );
        },
        { timeout: 20000 },
      )
      .toBe(true);
    const fixture: Fixture = JSON.parse(await readFile(path, "utf8"));
    const [owner, caller] = fixture.users;
    await connect(page, fixture, owner);
    const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
    // Start alone and keep the same private bot and room after joining a team.
    await button(page, "Artifacts").click();
    await expect(page.getByText("Previews running on this machine.")).toBeVisible();
    await expect(page.getByText("From the team")).toHaveCount(0);
    await expect(page.getByText("Yours", { exact: true })).toHaveCount(0);
    await button(page, "New bot").click();
    await expect(page.getByRole("heading", { name: "New personal bot" })).toBeVisible();
    await page.getByText("Concors Managed", { exact: true }).click();
    await page.getByLabel("Bot name").fill("editor");
    await page.getByLabel("Responsibilities", { exact: true }).fill("Draft release notes");
    await button(page, "Create bot").click();
    await expect(page.getByRole("heading", { name: "editor", exact: true })).toBeVisible();
    await button(page, "New channel").click();
    await page.getByRole("menuitem", { name: "Channel with my bots" }).click();
    await expect(page.getByText("Visibility", { exact: true })).toHaveCount(0);
    await page.getByLabel("Channel name").fill("drafts");
    await page.getByLabel("@editor", { exact: true }).check();
    await button(page, "Create channel").click();
    await expect(button(page, "drafts")).toHaveAttribute("aria-current", "page");
    await button(page, "Tasks").click();
    await expect(button(page, "Task board: Personal")).toHaveCount(0);
    await button(page, "Artifacts").click();
    await expect(page.getByText("From the team")).toHaveCount(0);
    // The managed bot creates the checklist itself. Its coding agent must also be
    // able to update that same private board, before a team has ever been selected.
    await mkdir(join(dir, "private"));
    await seedProject(page, "Private workspace", join(dir, "private"));
    await button(page, "editor").click();
    await page
      .getByPlaceholder("Message @editor")
      .fill("Start a QA session and create the release checklist");
    await button(page, "Send message").click();
    await expect(page.locator('[data-team-action="start_session"]')).toContainText("Done", {
      timeout: 20000,
    });
    await button(page, "Tasks").click();
    await button(page, "Task board: Personal").click();
    await page.getByRole("menuitemradio", { name: /^Bot tasks/ }).click();
    await expect(page.getByText("Release checklist", { exact: true })).toBeVisible();
    await expect(page.getByText("Check onboarding", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    // The team lives in Settings; the account menu leads there.
    await page.getByRole("button", { name: "Account: " + owner.name }).click();
    await page.getByRole("menuitem", { name: "Create a team" }).click();
    await page.getByLabel("Team name").fill("Hologram");
    await button(page, "Create team").click();
    const recipient = page.getByLabel("Teammate’s email");
    await recipient.fill(caller.email);
    await button(page, "Send invite").click();
    await expect(page.getByRole("status")).toContainText("Invitation emailed to " + caller.email);
    const invite = page.locator("[data-team-invite]");
    await expect(invite).toContainText(caller.email);
    await expect(invite).toContainText("Pending");
    const delivery = async () =>
      JSON.parse(await readFile(path + ".email", "utf8")) as {
        id: string;
        email: string;
        team: string;
      };
    const first = await delivery();
    expect(first).toMatchObject({ email: caller.email, team: "Hologram" });
    await button(page, "Resend invitation to " + caller.email).click();
    await expect(invite.getByRole("status")).toHaveText("Email resent");
    expect((await delivery()).id).not.toBe(first.id);
    const other = await peer.newPage();
    other.setDefaultTimeout(15000);
    // The two clients each have their own local daemon and independent provider settings.
    await other.addInitScript(() => {
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(String(url).includes(":7429/ws") ? "ws://127.0.0.1:7430/ws" : url, protocols);
        }
      };
    });
    await connect(other, fixture, caller);
    await mkdir(join(dir, "qa"));
    await seedProject(other, "Personal QA", join(dir, "qa"), { url: "ws://127.0.0.1:7430/ws" });
    await button(other, "Join Hologram").click();
    const settings = other.getByRole("region", { name: "Team", exact: true });
    await settings.getByRole("button", { name: "Join Hologram", exact: true }).click();
    await expect(other.getByRole("navigation", { name: "Primary" })).toContainText("Channels");
    await expect(page.locator("[data-team-invite]")).toHaveCount(0, { timeout: 20000 });
    await button(page, "Back to app").click();
    await expect(button(other, "editor")).toHaveCount(0);
    await expect(button(other, "drafts")).toHaveCount(0);
    await expect(button(page, "editor")).toBeVisible();
    await expect(button(page, "drafts")).toBeVisible();
    await button(page, "New bot").click();
    await page.getByRole("menuitem", { name: "Team bot", exact: true }).click();
    await page.getByLabel("Bot name").fill("qa-lead");
    await page.getByRole("textbox", { name: "Role", exact: true }).fill("QA lead");
    await page.getByLabel("Responsibilities", { exact: true }).fill("Coordinate QA");
    await page.getByLabel(caller.name, { exact: true }).check();
    await button(page, "Create bot").click();
    await expect(page.getByRole("heading", { name: "qa-lead", exact: true })).toBeVisible();
    await button(page, "Bot settings").click();
    const general = page.getByRole("tabpanel", { name: "General" });
    await expect(general).toContainText("QA lead");
    // Exercise the real server contract without waiting for or paying for a turn.
    await page.getByRole("tab", { name: "Automations" }).click();
    await button(page, "New automation").click();
    const automations = page.getByRole("tabpanel", { name: "Automations" });
    await automations.getByLabel("Name", { exact: true }).fill("QA report");
    await automations.getByLabel("Prompt", { exact: true }).fill("Check the board for blockers.");
    await button(page, "Create automation").click();
    await expect(automations.getByText(/Next run/)).toBeVisible();
    await button(page, "Pause").click();
    await expect(automations.getByText("Paused")).toBeVisible();
    await page.keyboard.press("Escape");
    await button(page, "Bot settings").click();
    await page.getByRole("tab", { name: "Automations" }).click();
    await button(page, "Delete QA report").click();
    await button(page, "Delete automation").click();
    await expect(automations.getByText("No automations yet")).toBeVisible();
    await page.getByRole("tab", { name: "General" }).click();
    // Save the character without leaving the bot's settings.
    await button(page, "Customize character").click();
    const customizeDialog = page.locator("[data-team-bot-customize]");
    await expect(customizeDialog).toBeVisible();
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 750 });
    await expectDialogFits(customizeDialog);
    if (desktop) await page.setViewportSize(desktop);
    await expect(customizeDialog.getByRole("radio", { name: "Flat" })).toBeChecked();
    const glass = customizeDialog.getByRole("radio", { name: "Glass" });
    await glass.press("Space");
    await customizeDialog.getByRole("button", { name: "Save character" }).click();
    await expect(customizeDialog).toHaveCount(0);
    // Renaming changes the handle teammates use below and keeps the saved character.
    await button(page, "Edit bot").click();
    const profile = page.getByRole("dialog", { name: "Edit bot" });
    await expect(profile.getByRole("textbox", { name: "Role" })).toHaveValue("QA lead");
    await profile.getByLabel("Bot name").fill("chief");
    await profile.getByLabel("Responsibilities").fill("Coordinate QA and report release blockers.");
    await button(page, "Save changes").click();
    await expect(general).toContainText("report release blockers");
    await button(page, "Customize character").click();
    await expect(glass).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(customizeDialog).toHaveCount(0);
    await button(page, "Close bot settings").click();
    await expect(page.getByRole("heading", { name: "chief", exact: true })).toBeVisible();
    // A paid bot and a human may have the same handle.
    await button(page, "New bot").click();
    await page.getByRole("menuitem", { name: "Team bot", exact: true }).click();
    await page.getByLabel("Bot name").fill("maya");
    await page.getByLabel("Responsibilities", { exact: true }).fill("Help with design");
    await button(page, "Create bot").click();
    await expect(page.getByRole("heading", { name: "maya", exact: true })).toBeVisible();
    await button(page, "New channel").click();
    await page.getByRole("menuitem", { name: "Team channel", exact: true }).click();
    await page.getByLabel("Channel name").fill("shipping");
    await page.getByLabel(caller.name, { exact: true }).check();
    await page.getByLabel("@chief", { exact: true }).check();
    await page.getByLabel("@maya", { exact: true }).check();
    await button(page, "Create channel").click();
    const primary = other.getByRole("navigation", { name: "Primary" });
    for (const gone of ["Supervisor", "Schedules", "Webhooks", "Previews"])
      await expect(primary.getByRole("button", { name: gone, exact: true })).toHaveCount(0);
    await expect(primary).toContainText("Bots");
    await expect(primary).not.toContainText("Direct messages");
    await expect(button(page, "New direct message")).toHaveCount(0);
    await expect(primary.getByRole("button", { name: "chief", exact: true })).toBeVisible();
    await button(other, "shipping").click();
    await expect(other.getByLabel("Bot workspace")).toHaveCount(0);
    await other
      .getByLabel("Message", { exact: true })
      .fill("@chief start a QA session and create the release checklist");
    const typing = page.locator("[data-team-typing]").first();
    await expect(typing).toContainText("Leo is typing", { timeout: 7500 });
    await expect(other.locator("[data-team-typing]").first()).toBeEmpty();
    await button(other, "Send message").click();
    await expect(typing).toBeEmpty({ timeout: 7500 });
    // The session starts on the sender's own machine by itself; only the sender sees it.
    const action = other.locator('[data-team-action="start_session"]');
    await expect(action).toContainText("Codex session “Team QA”", { timeout: 20000 });
    await expect(action).toContainText("Done", { timeout: 20000 });
    await expect(
      other.getByRole("navigation", { name: "Primary" }).getByText("Team QA"),
    ).toBeVisible();
    await action.getByRole("button", { name: "Result" }).click();
    await expect(action).toContainText("Started Team QA in Personal QA");
    await expect(page.getByRole("log")).toContainText("Made the release checklist");
    await expect(page.locator('[data-team-action="start_session"]')).toHaveCount(0);
    await expect(page.getByRole("log")).not.toContainText("Started Team QA");
    await expect(
      page.getByRole("navigation", { name: "Primary" }).getByText("Personal QA"),
    ).toHaveCount(0);
    // Slack-style reactions and threads in the channel.
    const firstMsg = page.locator("[data-team-message]").first();
    const photo = firstMsg.locator("[data-team-avatar] img");
    await expect(photo).toHaveAttribute("src", "https://profiles.example.test/Leo.svg");
    await expect(photo).toHaveJSProperty("naturalWidth", 48);
    const avatar = await photo.boundingBox();
    const heading = await firstMsg.locator("header").boundingBox();
    const body = await firstMsg.locator("[data-team-text]").boundingBox();
    if (!avatar || !heading || !body) throw new Error("The message layout is incomplete");
    expect(avatar.width).toBe(36);
    expect(Math.abs(avatar.y - heading.y)).toBeLessThanOrEqual(3);
    expect(body.x).toBe(heading.x);
    expect(heading.x - (avatar.x + avatar.width)).toBeGreaterThanOrEqual(6);
    await firstMsg.hover();
    await firstMsg.getByRole("button", { name: "React with 👍" }).click();
    await expect(firstMsg.locator("[data-team-reactions]")).toContainText("👍");
    const peerFirst = other.locator("[data-team-message]").first();
    await expect(peerFirst.locator("[data-team-reactions]")).toContainText("👍", {
      timeout: 10000,
    });
    await peerFirst.locator("[data-team-reactions] button").click();
    await expect(firstMsg.locator("[data-team-reactions]")).toContainText("2", { timeout: 10000 });
    await firstMsg.hover();
    await firstMsg.getByRole("button", { name: "Save for later" }).click();
    await button(page, "Star conversation").click();
    await expect(button(page, "Unstar conversation")).toBeVisible();
    await expect(firstMsg.getByText("Saved", { exact: true })).toBeVisible();
    await expect(peerFirst.getByText("Saved", { exact: true })).toHaveCount(0);
    await firstMsg.hover();
    await firstMsg.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Pin message" }).click();
    await expect(peerFirst.getByText("Pinned", { exact: true })).toBeVisible({ timeout: 10000 });
    await firstMsg.hover();
    await firstMsg.getByRole("button", { name: "Reply in thread" }).click();
    const threadPanel = page.locator("[data-team-thread-panel]");
    await expect(threadPanel).toBeVisible();
    await threadPanel.getByLabel("Thread reply", { exact: true }).fill("Looks good @Leo!");
    await threadPanel.getByRole("button", { name: "Send reply", exact: true }).click();
    await expect(threadPanel).toContainText("Looks good @Leo!");
    await expect(other.locator("[data-team-thread-summary]").first()).toContainText("1 reply", {
      timeout: 20000,
    });
    const reply = threadPanel.getByLabel("Thread reply", { exact: true });
    await reply.fill("Unsent release question");
    await button(page, "Close thread").click();
    const second = page.getByRole("log").locator("[data-team-message]").nth(1);
    await second.hover();
    await second.getByRole("button", { name: "Reply in thread" }).click();
    await expect(reply).toHaveValue("");
    await button(page, "Close thread").click();
    await firstMsg.locator("[data-team-thread-summary]").click();
    await expect(reply).toHaveValue("Unsent release question");
    await button(page, "Close thread").click();
    await firstMsg.hover();
    await page.screenshot({
      path: testInfo.outputPath("team-channel.png"),
      animations: "disabled",
    });
    // Channel settings (topic) and in-chat search.
    await page.getByRole("button", { name: "Channel settings", exact: true }).click();
    const settingsDialog = page.locator("[data-team-channel-settings]");
    await expect(settingsDialog).toBeVisible();
    await expectDialogFits(settingsDialog);
    await settingsDialog.getByRole("tab", { name: /Members/ }).click();
    await expectDialogFits(settingsDialog);
    await settingsDialog.getByRole("tab", { name: "About" }).click();
    await settingsDialog.getByLabel("Topic").fill("Shipping v1 checklist");
    await settingsDialog.getByRole("button", { name: "Save changes" }).click();
    await expect(settingsDialog.getByRole("status")).toContainText("Saved");
    await settingsDialog.getByRole("button", { name: "Close", exact: true }).first().click();
    const header = page.locator("header").filter({ has: button(page, "Channel settings") });
    await expect(header).not.toContainText("Shipping v1 checklist");
    await expect(header.getByRole("button").last()).toHaveAccessibleName("Channel settings");
    await header.getByRole("heading", { name: "shipping", exact: true }).click();
    await expect(settingsDialog).toHaveCount(0);
    await button(page, "Channel settings").click();
    await expect(settingsDialog.getByLabel("Topic")).toHaveValue("Shipping v1 checklist");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Search conversation", exact: true }).click();
    await page.getByLabel("Search messages").fill("Looks good");
    await expect(page.locator("[data-team-search]")).toContainText("1 match");
    await expect(page.locator("[data-team-search]")).toContainText("in thread");
    await page.getByRole("button", { name: "Close search", exact: true }).click();
    await other.getByLabel("Message", { exact: true }).fill("@chief ready for review");
    await button(other, "Send message").click();
    // What the agent did arrives as small links: the task, now in review, and the shared PR.
    const log = other.getByRole("log");
    await expect(log).toContainText("Moved the checklist to review");
    await expect(log.locator('[data-team-card="task"]').last()).toContainText("In review");
    await expect(log.locator('[data-team-card="pr"]')).toContainText(
      "Show pull requests in workspaces",
    );
    const input = other.getByLabel("Message", { exact: true });
    await expect(input).toHaveValue("");
    await input.pressSequentially("@may");
    await expect(other.getByRole("option", { name: /@bot:maya/ })).toBeVisible();
    await other.getByRole("option", { name: /Maya Teammate/ }).click();
    await expect(input).toHaveValue("@Maya ");
    await input.pressSequentially("can you check?");
    await expect(input).toHaveValue("@Maya can you check?");
    const sent = other.waitForRequest(
      (req) => req.method() === "POST" && req.url().includes("/rooms/"),
    );
    await button(other, "Send message").click();
    expect((await sent).postDataJSON()).toMatchObject({ binding: null });
    await expect(page.getByRole("log")).toContainText("can you check?");
    await button(other, "Tasks").click();
    await button(other, "Task board: Personal").click();
    await other.getByRole("menuitemradio", { name: /^Hologram/ }).click();
    await expect(other.getByRole("region", { name: "In review" })).toContainText(
      "Release checklist",
    );
    // The coding session used the real loopback MCP, through the initiating client.
    await expect(other.getByText("Check onboarding", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    await button(other, "List").click();
    await button(other, "Board").click();
    await other.screenshot({ path: testInfo.outputPath("team-board.png") });
    await other.getByText("Check onboarding", { exact: true }).click();
    await button(other, "Edit task").click();
    await other.getByLabel("Task title").fill("Verify first login");
    await other.getByLabel("Assignee").selectOption({ label: owner.name });
    await other.getByRole("combobox", { name: "Priority", exact: true }).selectOption("high");
    await other.getByLabel("Due date", { exact: true }).fill("2027-01-08");
    await other.getByLabel("Labels", { exact: true }).fill("Design, QA");
    await other.getByLabel("Estimate", { exact: true }).fill("3");
    await button(other, "Save changes").click();
    await expect(other.getByRole("complementary", { name: "Task" })).toContainText(
      "Verify first login",
    );
    const panel = other.getByRole("complementary", { name: "Task" });
    await panel
      .getByLabel("Add a comment")
      .fill("The new onboarding flow is ready for a second look.");
    await button(other, "Post comment").click();
    await expect(panel.getByLabel("Add a comment")).toHaveValue("");
    await expect(panel).toContainText("second look");
    await button(other, "Add subtask").click();
    await other.getByLabel("Task title").fill("Check mobile sign-in");
    await button(other, "Create task").click();
    await expect(panel).toContainText("Check mobile sign-in");
    await panel.getByRole("button", { name: /Verify first login/ }).click();
    await expect(panel).toContainText("second look");
    await other.screenshot({ path: testInfo.outputPath("task-detail.png") });
    await button(other, "Close task").click();
    await button(page, "Tasks").click();
    await button(page, "Task board: Personal").click();
    await page.getByRole("menuitemradio", { name: /^Hologram/ }).click();
    await expect(page.getByText("Verify first login", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    const handoff = page.getByText("Verify first login", { exact: true });
    const doneColumn = page.getByRole("region", { name: "Done", exact: true });
    await handoff.dragTo(doneColumn);
    await expect(doneColumn).toContainText("Verify first login");
    await expect(other.getByRole("region", { name: "Done", exact: true })).toContainText(
      "Verify first login",
      { timeout: 15000 },
    );
    await button(page, "Assigned to me").click();
    await expect(handoff).toBeVisible();
    await expect(page.getByText("Release checklist", { exact: true })).toHaveCount(0);
    await button(page, "Assigned to me").click();
    await other.getByLabel("Search tasks").fill("QA");
    await expect(other.getByText("Verify first login", { exact: true })).toBeVisible();
    await other.getByLabel("Search tasks").fill("");
    await button(other, "Display").click();
    await other.getByRole("menuitem", { name: "Assignee", exact: true }).click();
    await expect(other.getByRole("region", { name: owner.name })).toContainText(
      "Verify first login",
    );
    await button(other, "Display").click();
    await other.getByRole("menuitem", { name: "Status", exact: true }).click();
    await other.screenshot({ path: testInfo.outputPath("team-assigned.png") });
    await button(other, "Artifacts").click();
    await expect(other.getByText("QA notes", { exact: true })).toHaveCount(0);
    await button(other, "Artifacts: Personal").click();
    await other.getByRole("menuitemradio", { name: /^Hologram/ }).click();
    await expect(other.getByText("From the team", { exact: true })).toBeVisible();
    await expect(other.getByText("QA notes", { exact: true })).toBeVisible();
    // Publish the personal bot's note from before the owner joined the team.
    await button(page, "Artifacts").click();
    await button(page, "Actions for QA notes").click();
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    await page.getByRole("dialog").getByRole("textbox", { name: "Title" }).fill("Onboarding draft");
    await button(page, "Save changes").click();
    await button(page, "Actions for Onboarding draft").click();
    await page.getByRole("menuitem", { name: "Share with team…" }).click();
    await expect(page.getByRole("dialog").getByRole("combobox")).toContainText("Hologram");
    await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).click();
    await expect(page.getByText("Shared with Hologram", { exact: true })).toBeVisible();
    await button(other, "Actions for Onboarding draft").click();
    await other.getByRole("menuitem", { name: "Edit…" }).click();
    await other
      .getByRole("dialog")
      .getByRole("textbox", { name: "Note", exact: true })
      .fill("Check mobile onboarding.");
    await button(other, "Save changes").click();
    await expect(other.getByText("Check mobile onboarding.", { exact: true })).toBeVisible();
    await button(other, "Actions for Onboarding draft").click();
    await other.getByRole("menuitem", { name: "Delete…" }).click();
    await button(other, "Delete").click();
    await expect(other.getByText("Onboarding draft", { exact: true })).toHaveCount(0);
    await button(page, "Read").click();
    await expect(
      page.getByText("Check the onboarding flow.", { exact: true }).last(),
    ).toBeVisible();
    await expect(page.getByText("Check mobile onboarding.", { exact: true })).toHaveCount(0);
    // Exercise human messaging and drafts in a private channel without adding a bot.
    await button(page, "New channel").click();
    await page.getByRole("menuitem", { name: "Team channel", exact: true }).click();
    await page.getByLabel("Channel name").fill("testing");
    await button(page, "Private").click();
    await page.getByLabel(caller.name, { exact: true }).check();
    await button(page, "Create channel").click();
    const compose = page.getByLabel("Message", { exact: true });
    await expect(page.getByLabel("Bot workspace")).toHaveCount(0);
    await compose.fill("Have you tried the latest build?");
    let release!: () => void;
    const delay = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/rooms/*", async (route) => {
      if (route.request().method() === "POST") await delay;
      await route.fallback();
    });
    await button(page, "Send message").click();
    await compose.fill("Second message draft");
    release();
    await expect(page.getByRole("log")).toContainText("Have you tried");
    await expect(compose).toHaveValue("Second message draft");
    await button(page, "shipping").click();
    await expect(compose).toHaveValue("");
    await button(page, "testing").click();
    await expect(compose).toHaveValue("Second message draft");
    await button(other, "testing").click();
    await expect(other.getByRole("log")).toContainText("Have you tried");
    await expect(other.getByRole("log").locator("[data-team-avatar] img").first()).toHaveAttribute(
      "src",
      "https://profiles.example.test/Maya.svg",
    );
    await other.getByLabel("Message", { exact: true }).fill("Yes, it works here.");
    await expect(typing).toContainText("Leo is typing", { timeout: 7500 });
    await button(other, "Send message").click();
    await expect(page.getByRole("log")).toContainText("Yes, it works here.");
    const privateReply = other.getByRole("log").locator("[data-team-message]").last();
    await privateReply.hover();
    await privateReply.getByRole("button", { name: "More actions" }).click();
    await other.getByRole("menuitem", { name: "Edit message" }).click();
    await other.getByLabel("Edit message text").fill("Yes, it works here. Ready to ship!");
    await button(other, "Save edit").click();
    await expect(page.getByRole("log")).toContainText("Ready to ship!", { timeout: 10000 });
    await privateReply.hover();
    await privateReply.getByRole("button", { name: "Add reaction" }).click();
    await other.getByLabel("Search emoji").fill("rocket");
    await button(other, "🚀").click();
    await expect(page.locator("[data-team-reactions]")).toContainText("🚀", { timeout: 10000 });
    await privateReply.hover();
    await privateReply.getByRole("button", { name: "More actions" }).click();
    await other.getByRole("menuitem", { name: "Create task" }).click();
    await expect(other.getByRole("dialog")).toContainText("Visible to everyone");
    await other.getByLabel("Task title").fill("Publish release notes");
    const description = other
      .getByRole("dialog")
      .getByRole("textbox", { name: "Description", exact: true });
    await expect(description).toHaveValue("Yes, it works here. Ready to ship!");
    await description.fill("Share the approved release notes with the team.");
    await other.getByRole("combobox", { name: "Priority", exact: true }).selectOption("urgent");
    await other.getByLabel("Labels", { exact: true }).fill("Launch");
    await button(other, "Create task").click();
    await expect(panel).toContainText("Publish release notes");
    await button(other, "Close task").click();
    for (const [title, status, priority, labels] of [
      ["Refresh project templates", "backlog", "low", "Design"],
      ["Polish the invite flow", "working", "high", "Product"],
      ["Test channel notifications", "working", "medium", "QA, Mobile"],
      ["Update the changelog", "review", "medium", "Launch"],
    ] as const) {
      await button(other, "New task").click();
      await other.getByLabel("Task title").fill(title);
      await other.getByRole("combobox", { name: "Status", exact: true }).selectOption(status);
      await other.getByRole("combobox", { name: "Priority", exact: true }).selectOption(priority);
      await other.getByLabel("Labels", { exact: true }).fill(labels);
      await other.getByLabel("Assignee").selectOption({ label: caller.name });
      await button(other, "Create task").click();
      await expect(panel).toContainText(title);
      await button(other, "Close task").click();
    }
    await other.mouse.move(1, 1);
    await other.screenshot({
      path: testInfo.outputPath("launch-board.png"),
      animations: "disabled",
    });
    await button(other, "testing").click();
    await expect(privateReply).toContainText("Ready to ship!");
    await privateReply.hover();
    await other.screenshot({
      path: testInfo.outputPath("team-private-channel.png"),
      animations: "disabled",
    });
    await privateReply.getByRole("button", { name: "More actions" }).click();
    await other.getByRole("menuitem", { name: "Delete message" }).click();
    await other.getByRole("dialog").getByRole("button", { name: "Delete message" }).click();
    await expect(page.getByRole("log")).toContainText("Message deleted", { timeout: 10000 });
    await expect(page.getByRole("log")).not.toContainText("Ready to ship!");
    await button(other, "chief").click();
    await expect(other.getByLabel("Bot workspace")).toHaveCount(0);
    await button(other, "What’s in review?").click();
    await expect(other.getByPlaceholder("Message @chief")).toHaveValue("What’s in review?");
    await other.getByPlaceholder("Message @chief").fill("What is ready for review?");
    await button(other, "Send message").click();
    await expect(other.getByRole("log")).toContainText("Moved the checklist to review");
    const botReply = other.getByRole("log").locator("[data-team-message]").last();
    await botReply.hover();
    await botReply.getByRole("button", { name: "React with 👍" }).click();
    await expect(botReply.locator("[data-team-reactions]")).toContainText("👍");
    await botReply.getByRole("button", { name: "Reply in thread" }).click();
    await expect(other.getByLabel("Thread reply", { exact: true })).toBeVisible();
    await button(other, "Close thread").click();
    await expect(page.getByRole("log")).not.toContainText("What is ready for review?");
    await other.getByRole("button", { name: "Account: " + caller.name }).click();
    await other.getByRole("menuitem", { name: "Invite people" }).click();
    await button(other, "Usage").click();
    const credits = other.getByRole("region", { name: "Bot credits" });
    await expect(credits).toContainText("$9.967");
    await expect(credits).toContainText("$0.033");
    await expect(
      other.getByRole("region", { name: "Recent activity" }).getByRole("listitem"),
    ).toHaveCount(3);
    await other.screenshot({ path: testInfo.outputPath("usage.png") });

    // A board request reaches the same private bot and uses the sender's machine. The
    // fixture bot starts a real agent via the action runner, as it did from the channel.
    await button(other, "Back to app").click();
    await button(other, "Tasks").click();
    await button(other, "Task board: Personal").click();
    await other.getByRole("menuitemradio", { name: /^Hologram/ }).click();
    await other.getByText("Publish release notes", { exact: true }).click();
    await button(other, "Ask a bot").click();
    await other.getByLabel("Bot request").fill("@chief Start a QA session for this task");
    const request = other.waitForRequest(
      (req) => req.method() === "POST" && req.url().includes("/rooms/"),
    );
    await button(other, "Send to @chief").click();
    expect((await request).postDataJSON()).toMatchObject({
      text: expect.stringContaining("board task ID"),
      binding: { daemonId: expect.any(String) },
    });
    await button(other, "Open bot chat").click();
    await expect(other.getByRole("log")).toContainText("Start a QA session for this task");
    await expect(action).toContainText("Done", { timeout: 20000 });
    await expect(page.getByRole("log")).not.toContainText("Start a QA session for this task");
  } finally {
    // Both apps keep polling; stop forwarding before the control plane goes away.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await peer.close();
    child.kill("SIGTERM");
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
