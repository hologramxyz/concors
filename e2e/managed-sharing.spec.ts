import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";
import { chooseProvider } from "./support/agents";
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

async function connect(page: Page, fixture: Fixture, person: Person) {
  await signedIn(page, person.name, undefined, {
    teamPilot: true,
    userId: person.id,
    email: person.email,
  });
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const uri = new URL(route.request().url());
    const path = uri.pathname + uri.search;
    const response = await route.fetch({
      url: fixture.url + path,
      headers: {
        authorization: "Bearer " + person.token,
        ...(route.request().postData() !== null && { "content-type": "application/json" }),
      },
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
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/?view=teams");
  await button(page, "Workspace: Personal").click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await expect(button(page, "Workspace: Studio")).toBeVisible();
}

const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });

test("a teammate watches a live coding chat, forks privately and loses access on revocation", async ({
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
  const dir = await mkdtemp(join(tmpdir(), "sharing-browser-")),
    path = join(dir, "sessions.json");
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/support/team-browser.ts", path],
    {
      cwd: server,
      stdio: "inherit",
      env: {
        ...process.env,
        BOT_JOBS_ENABLED: "true",
        BOT_JOB_CONTINUATION_ENABLED: "true",
        CHAT_SHARES_ENABLED: "true",
        CHAT_DISCOVERY_ENABLED: "true",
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
    const [owner, viewer] = fixture.users;
    const api = fixture.url + "/api/v1/team/";
    const headers = (person: Person) => ({ authorization: "Bearer " + person.token });
    const post = async (person: Person, route: string, data: object) => {
      const response = await page.request.post(api + route, { headers: headers(person), data });
      expect(response.ok(), route + " returned " + response.status()).toBe(true);
      return ((await response.json()) as { id: string }).id;
    };
    const team = await post(owner, "", { name: "Studio" });
    const command = team + "/commands";
    const invite = await post(owner, command, { kind: "invite", email: viewer.email });
    await post(viewer, "join", { id: invite });
    const bot = await post(owner, command, {
      kind: "bot",
      name: "reviewer",
      model: "fixture",
      instructions: "Check release notes",
      people: [viewer.id],
    });
    await post(owner, command, {
      kind: "room",
      type: "channel",
      name: "release",
      people: [viewer.id],
      bots: [bot],
      introduce: false,
    });
    await post(owner, command, {
      kind: "bot",
      name: "auditor",
      model: "fixture",
      instructions: "Check release notes",
      people: [],
    });
    // Personal has its own bot, which is given a chat there the way a team's bot is.
    const personal = await post(owner, "personal", {});
    await post(owner, personal + "/commands", {
      kind: "bot",
      name: "helper",
      model: "fixture",
      instructions: "Check release notes",
      people: [],
    });
    const design = await post(owner, "", { name: "Design" });
    await post(owner, design + "/commands", {
      kind: "room",
      type: "channel",
      name: "design",
      people: [],
      bots: [],
      introduce: false,
    });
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
    await Promise.all([connect(page, fixture, owner), connect(other, fixture, viewer)]);
    await mkdir(join(dir, "website"));
    await mkdir(join(dir, "viewer"));
    await seedProject(page, "Website", join(dir, "website"));
    await seedProject(other, "Viewer project", join(dir, "viewer"), {
      url: "ws://127.0.0.1:7430/ws",
    });
    await button(page, "New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("Review the release checklist");
    await button(page, "Send message").click();
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    await expect(
      page.getByRole("button", { name: /^Bots(: |$)/ }).locator('[data-bot-character="reviewer"]'),
    ).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("project.png"), animations: "disabled" });
    await button(page, "Only you").click();
    await page
      .getByRole("dialog", { name: "Chat access" })
      .getByRole("group", { name: "Channels" })
      .getByRole("button", { name: "release" })
      .click();
    await page.getByPlaceholder("What should people look at?").fill("Review this together");
    await page.screenshot({ path: testInfo.outputPath("share.png"), animations: "disabled" });
    await button(page, "Share").click();
    await expect(page.getByRole("button", { name: /^Shared in .*release$/ })).toBeVisible();

    const shares = api + team + "/chat-shares";
    const read = (route: string) => other.request.get(shares + route, { headers: headers(viewer) });
    const listing = await (await read("")).json();
    expect(listing.shares).toHaveLength(1);
    const [share] = listing.shares;
    expect(share.hostId).toBe(owner.id);
    for (const field of ["machineId", "projectId", "sessionId"])
      expect(share).not.toHaveProperty(field);
    await button(other, "release").click();
    await expect(
      other.getByRole("button", { name: /^Bots(: |$)/ }).locator('[data-bot-character="reviewer"]'),
    ).toBeVisible();
    await other.getByRole("tab", { name: "Shared chats" }).click();
    await expect(other.locator("button[data-chat-card]:visible")).toHaveCount(1);
    await other.screenshot({ path: testInfo.outputPath("chats.png"), animations: "disabled" });
    await other.getByRole("tab", { name: "Messages" }).click();
    await other.locator("button[data-chat-card]:visible").click();
    const log = other.getByRole("log", { name: "Shared messages" });
    await expect(log).toContainText("Hello from Codex", { timeout: 15000 });
    await expect(other.locator("[data-shared-chat-panel] textarea")).toHaveCount(0);
    await expect(button(other, "Stop sharing")).toHaveCount(0);
    await other
      .getByRole("complementary", { name: "Shared chat" })
      .getByRole("button", { name: "Save for later" })
      .click();
    await expect(button(other, "Remove from saved chats")).toBeVisible();
    await expect(other.locator("[data-channel-chat]")).toHaveCount(0);
    await composer.fill("Double-check the migration");
    await button(page, "Send message").click();
    await expect(log).toContainText("Double-check the migration", { timeout: 15000 });
    await other.screenshot({ path: testInfo.outputPath("viewer.png") });

    await button(other, "Fork").click();
    const fork = other.getByRole("dialog", { name: "Fork chat" });
    await fork.getByRole("combobox", { name: "Project" }).click();
    await other.getByRole("option", { name: "Viewer project" }).click();
    await other.screenshot({ path: testInfo.outputPath("fork.png"), animations: "disabled" });
    await fork.screenshot({
      path: testInfo.outputPath("fork-picker-dark.png"),
      animations: "disabled",
    });
    await fork.getByRole("button", { name: "Fork" }).click();
    const draft = other.getByRole("textbox", { name: "Message Codex" });
    await expect(draft).toHaveValue(/> Assistant\n> Hello from Codex/);
    await expect(draft).toHaveValue(/Double-check the migration/);
    await expect(button(other, "Only you")).toBeVisible();
    await other.screenshot({ path: testInfo.outputPath("private.png") });
    await other.getByRole("button", { name: /Forked from/ }).click();
    await expect(log).toContainText("Review the release checklist");
    async function change(from: string, to: string) {
      await button(page, "Workspace: " + from).click();
      await page.getByRole("menuitem", { name: to, exact: true }).click();
      await expect(button(page, "Workspace: " + to)).toBeVisible();
      await page
        .getByRole("button", { name: /^Agent status:/ })
        .first()
        .click();
      await expect(page.getByRole("log").first()).toContainText("Review the release checklist");
    }
    await change("Studio", "Design");
    await expect(button(page, "Shared in Studio / release")).toBeVisible();
    await expect(button(page, "Only you")).toHaveCount(0);
    // The chat stays live for the channel while its owner has another team or Personal open.
    await composer.fill("Sent from another team");
    await button(page, "Send message").click();
    await expect(log).toContainText("Sent from another team", { timeout: 15000 });
    await change("Design", "Personal");
    await composer.fill("Sent from Personal");
    await button(page, "Send message").click();
    await expect(log).toContainText("Sent from Personal", { timeout: 15000 });
    await button(page, "Shared in Studio / release").click();
    await button(page, "Stop sharing").click();
    await expect(button(page, "Shared in Studio / release")).toHaveCount(0);
    await test.step("give the chat to a bot from Personal", async () => {
      // The access list stays open after Stop sharing, now offering Personal's bot.
      const form = page.getByRole("dialog", { name: "Chat access" });
      await expect(form.getByRole("group", { name: "Channels" })).toHaveCount(0);
      await form
        .getByRole("group", { name: "Bots" })
        .getByRole("button", { name: "helper" })
        .click();
      await form.getByRole("textbox", { name: "Message" }).fill("Read along");
      await form.getByRole("button", { name: "Share", exact: true }).click();
      await expect(form).toHaveCount(0);
      await button(page, "Shared with helper").click();
      await page.getByRole("combobox", { name: "Access for helper" }).click();
      await page.getByRole("option", { name: "Stop sharing" }).click();
      await expect(button(page, "Only you")).toBeVisible();
    });
    await change("Personal", "Studio");
    await expect(button(page, "Only you")).toBeVisible();
    await test.step("a teammate steers the chat while its owner has another team open", async () => {
      await button(page, "Only you").click();
      const form = page.getByRole("dialog", { name: "Chat access" });
      await form
        .getByRole("group", { name: "People" })
        .getByRole("button", { name: viewer.name })
        .click();
      await form.getByRole("combobox", { name: "Access for " + viewer.name }).click();
      await page.getByRole("option", { name: "Can steer" }).click();
      await form.getByRole("button", { name: "Share", exact: true }).click();
      await expect(form).toHaveCount(0);
      const given = other.getByRole("region", { name: "Shared with you" });
      await expect(given).toContainText("Can steer", { timeout: 20000 });
      await given.getByRole("button").first().click();
      const steer = other.getByRole("textbox", { name: "Message this chat" });
      await expect(steer).toBeVisible();
      await change("Studio", "Design");
      await steer.fill("Add the rollback step");
      await other.getByRole("button", { name: "Send", exact: true }).click();
      const note = other.getByText("Sent. It appears here once the host’s machine picks it up.");
      // The owner's app names who sent it, though that team is not the one open.
      const sentBy = viewer.name + " (shared chat): Add the rollback step";
      await expect(page.getByRole("log").first()).toContainText(sentBy, { timeout: 30000 });
      await expect(other.getByRole("log", { name: "Shared messages" })).toContainText(sentBy, {
        timeout: 15000,
      });
      // The note has done its job once the message shows.
      await expect(note).toHaveCount(0);
      await change("Design", "Studio");
      await button(page, "Shared with " + viewer.name).click();
      await page.getByRole("combobox", { name: "Access for " + viewer.name }).click();
      await page.getByRole("option", { name: "Stop sharing" }).click();
      await expect(button(page, "Only you")).toBeVisible();
      await page.keyboard.press("Escape");
    });
    await expect(log).toHaveCount(0, { timeout: 10000 });
    await expect(other.locator('[data-chat-card="stopped"]')).toBeVisible();
    await expect(other.locator("[data-channel-chat]")).toHaveCount(0);
    expect((await read("/" + share.id + "/watch")).status()).toBe(404);
    await other.screenshot({ path: testInfo.outputPath("revoked.png") });
    await other
      .getByRole("list", { name: "Viewer project tabs" })
      .getByRole("button", { name: /^Agent status:.*Fork of/ })
      .click();
    await expect(draft).toHaveValue(/Double-check the migration/);
    await expect(other.getByRole("button", { name: /Forked from/ })).toHaveCount(0);

    await test.step("assign the original session privately and finish it from Tasks", async () => {
      await button(page, "Only you").click();
      const form = page.getByRole("dialog", { name: "Chat access" });
      await form.getByRole("searchbox", { name: "Add people, bots or channels" }).fill("rev");
      await form
        .getByRole("group", { name: "Bots" })
        .getByRole("button", { name: "reviewer" })
        .click();
      await form.getByRole("combobox", { name: "Access for reviewer" }).click();
      await page.getByRole("option", { name: "Can steer" }).click();
      await form
        .getByRole("textbox", { name: "Message" })
        .fill("Verify release notes against private manifest. Done when Version matches it.");
      await page.screenshot({ path: testInfo.outputPath("assign.png"), animations: "disabled" });
      await form.getByRole("button", { name: "Share", exact: true }).click();
      await expect(form).toHaveCount(0);
      await expect(page.getByRole("log").first()).toContainText(
        "Verify release notes against private manifest",
        {
          timeout: 30000,
        },
      );
      await button(page, "Tasks").click();
      const card = page
        .getByRole("region", { name: "Needs you", exact: true })
        .locator("[data-session-card]");
      await expect(card).toContainText("Assigned to reviewer", { timeout: 25000 });
      await card.getByRole("button").filter({ hasText: "Website" }).click({ timeout: 25000 });
      const review = page.getByRole("dialog", { name: "Review Needs you item" });
      await expect(review).toContainText("reviewer Needs you");
      await review.getByRole("button", { name: "Allow once" }).click();
      const readJobs = async (person: Person) =>
        (await (await page.request.get(api + "host-jobs", { headers: headers(person) })).json())
          .jobs;
      await expect
        .poll(async () => (await readJobs(owner))[0]?.status, { timeout: 30000 })
        .toBe("done");
      expect(await readJobs(viewer)).toHaveLength(0);
      expect((await readJobs(owner))[0].sessions).toHaveLength(1);
      expect(
        (await (await page.request.get(api + team + "/jobs", { headers: headers(viewer) })).json())
          .jobs,
      ).toHaveLength(0);
      await page
        .getByRole("button", { name: /^Agent status:/ })
        .first()
        .click();
      await expect(button(page, "reviewer Done")).toBeVisible({ timeout: 12000 });
      await expect(page.getByRole("log").first()).toContainText("Review the release checklist");
      await expect(page.getByRole("log").first()).toContainText(
        "Verify release notes against private manifest",
      );
    });

    await test.step("run a bounded coding request from the channel thread", async () => {
      await button(page, "release").click();
      const post = page.getByRole("article").filter({ hasText: "Review this together" });
      await post.hover();
      await post.getByRole("button", { name: "Reply in thread" }).click();
      await expect(button(page, "Ask a bot")).toBeVisible();
      await expect(button(page, "Create shared chat")).toHaveCount(0);
      await button(page, "Ask a bot").click();
      const dialog = page.getByRole("dialog", { name: "Ask a bot" });
      await dialog.getByRole("textbox", { name: "Goal" }).fill("Verify release notes");
      await dialog.getByRole("textbox", { name: "Done when" }).fill("Version matches");
      await dialog.getByRole("combobox", { name: "Coding agent" }).click();
      await page.getByRole("option", { name: "Codex", exact: true }).click();
      await dialog.getByRole("combobox", { name: "Automatic follow-ups" }).click();
      await page.getByRole("option", { name: "Up to 1" }).click();
      await page.screenshot({ path: testInfo.outputPath("ask.png"), animations: "disabled" });
      // The daemon can show a pending approval before the next host jobs poll.
      // Keep the old index visible until the task dialog has opened.
      const stale = "**/api/v1/team/host-jobs";
      await page.route(stale, (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ json: { jobs: [] } })
          : route.fallback(),
      );
      await dialog.getByRole("button", { name: "Start request" }).click();
      await expect(page.locator("[data-bot-task]")).toContainText("Step 1 of 2");
      // The fixture's "approve" trigger produces a pending echo test command.
      // Only the requester can resolve the decision, even in a shared thread.
      await Promise.all([button(page, "Tasks").click(), button(other, "Tasks").click()]);
      const pending = (p: Page) => p.getByRole("region", { name: "Needs you", exact: true });
      const decision = pending(page).locator("[data-session-card]");
      await expect(decision).toHaveCount(1, { timeout: 20000 });
      await expect(other.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
      await expect(pending(other).locator("[data-session-card]")).toHaveCount(0);
      await button(other, "release").click();
      await other.locator("[data-team-thread-summary]").click();
      const job = other.locator("[data-bot-task]");
      await expect(job).toContainText("Step 1 of 2");
      await expect(job.getByRole("button")).toHaveCount(0);
      await decision.getByRole("button").filter({ hasText: "Website" }).click();
      const review = page.getByRole("dialog", { name: "Review Needs you item" });
      await expect(review).toContainText("echo test");
      await expect(review.getByRole("button", { name: "Assign to bot" })).toHaveCount(0);
      await page.unroute(stale);
      await expect(review).toContainText("reviewer Needs you", { timeout: 15000 });
      await page.screenshot({ path: testInfo.outputPath("decision.png") });
      await review.getByRole("button", { name: "Allow once" }).click();
      await expect(decision).toHaveCount(0);
      // A finished task's card says how it ended; its steps are in the API's answer below.
      await expect(job).toContainText("Done condition met", { timeout: 30000 });
      await expect(other.locator("[data-team-page]")).not.toContainText(
        "matches the package version",
      );
      await other.screenshot({ path: testInfo.outputPath("job.png") });
      const result = await other.request.get(api + team + "/jobs", { headers: headers(viewer) });
      const { jobs } = await result.json();
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({ status: "done", steps: 2, hostId: owner.id });
      for (const field of ["machineId", "projectId", "sessions"])
        expect(jobs[0]).not.toHaveProperty(field);
    });

    await test.step("a chat the bot started is its owner's to share, like their own", async () => {
      await button(page, "release").click();
      await page
        .getByLabel("Message", { exact: true })
        .fill("@reviewer start a QA session and create the release checklist");
      await button(page, "Send message").click();
      // The chat the bot started shows as its task's card, which opens it.
      const started = page.getByRole("group", { name: "Team QA", exact: true });
      await expect(started).toContainText("Done", { timeout: 30000 });
      await started.getByRole("button", { name: "Open Team QA", exact: true }).click();
      const pane = page.locator("[data-pane-id]");
      await expect(pane.getByRole("img", { name: "Started by reviewer" })).toBeVisible();
      await pane.getByRole("button", { name: "Only you", exact: true }).click();
      const access = page.getByRole("dialog", { name: "Chat access" });
      await expect(access.getByRole("group", { name: "Who has access" })).toContainText("Owner");
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await page.screenshot({
          path: testInfo.outputPath("bot-started-" + colorScheme + ".png"),
          animations: "disabled",
        });
      }
      // Not only the channel that asked for it: a teammate gets it the same way.
      await access
        .getByRole("group", { name: "People" })
        .getByRole("button", { name: viewer.name })
        .click();
      await access.getByRole("button", { name: "Share", exact: true }).click();
      await expect(access).toHaveCount(0);
      await expect(button(page, "Shared with " + viewer.name)).toBeVisible();
      await expect(other.getByRole("region", { name: "Shared with you" })).toContainText(
        "Can read",
        { timeout: 20000 },
      );
      // Another bot working in the chat does not take the place of the one that started it.
      const starter = pane.getByRole("img", { name: "Started by reviewer" });
      await pane.getByRole("button", { name: /^Shared with/ }).click();
      await access
        .getByRole("group", { name: "Bots" })
        .getByRole("button", { name: "auditor" })
        .click();
      await access.getByRole("combobox", { name: "Access for auditor" }).click();
      await page.getByRole("option", { name: "Can steer" }).click();
      await access.getByRole("textbox", { name: "Message" }).fill("Check the list");
      await access.getByRole("button", { name: "Share", exact: true }).click();
      await expect(access).toHaveCount(0);
      await expect(pane.getByRole("button", { name: /^auditor / })).toBeVisible({ timeout: 20000 });
      await expect(starter).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("bot-started-other-bot.png") });
      await pane.getByRole("button", { name: /^Shared with/ }).click();
      await page.getByRole("combobox", { name: "Access for auditor" }).click();
      await page.getByRole("option", { name: "Stop sharing" }).click();
      await expect(pane.getByRole("button", { name: "auditor Stopped" })).toBeVisible({
        timeout: 20000,
      });
      await expect(starter).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("bot-started-other-bot-stopped.png") });
    });
  } finally {
    // Both apps keep polling; stop forwarding before the control plane goes away.
    if (!page.isClosed()) await page.unrouteAll({ behavior: "ignoreErrors" });
    for (const viewer of peer.pages()) await viewer.unrouteAll({ behavior: "ignoreErrors" });
    await peer.close();
    child.kill("SIGTERM");
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
