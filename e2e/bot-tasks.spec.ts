import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "./signed-in";
import { connect, startControlPlane } from "./support/control-plane";
import { mockMessage, mockTask, openMockTeam, openRoom } from "./support/mock-team";
import { seedProject } from "./support/projects";

test("a task is one message whose thread fits a narrow window and answers without an @", async ({
  page,
}, testInfo) => {
  await openMockTeam(
    page,
    {
      design: [
        mockMessage("ask", { userId: "e2e-user" }, "@scout prepare the release checklist", 9),
        mockMessage("work", { botId: "scout" }, "Prepare a release checklist", 8),
        mockMessage("reply", { userId: "e2e-user" }, "Skip the Linux packages.", 7, "work"),
      ],
      scout: [],
    },
    "public",
    [mockTask()],
  );
  await openRoom(page, "design");
  const log = page.getByRole("log").first();
  const element = log.locator('[data-bot-task="task"]');
  await expect(element).toHaveCount(1);
  await expect(element.getByRole("status")).toHaveText("Working");
  await expect(element).toContainText("Step 2 of 4");
  // The controls stay out of the channel.
  await expect(element.getByRole("button", { name: "Pause" })).toHaveCount(0);
  await log.locator("[data-team-thread-summary]").click();
  const panel = page.locator("[data-team-thread-panel]");
  const pinned = panel.locator('[data-bot-task="task"]');
  await expect(pinned).toHaveCount(1);
  await expect(pinned.getByRole("button", { name: "Pause" })).toBeVisible();
  const back = panel.getByRole("button", { name: "Back to conversation" });
  await expect(back).toHaveCount(0);

  const reply = panel.getByLabel("Thread reply", { exact: true });
  await expect(reply).toHaveAttribute("placeholder", "Reply to scout");
  await reply.fill("Also check the Windows installer");
  await expect(panel.locator("[data-goes-to]")).toHaveText(/Goes to scout/);
  await reply.fill("@Samantha can you check?");
  await expect(panel.locator("[data-goes-to]")).toHaveCount(0);
  await reply.fill("");
  await page.screenshot({ path: testInfo.outputPath("thread-wide.png") });

  await page.setViewportSize({ width: 820, height: 800 });
  await expect(back).toBeVisible();
  await expect(pinned.getByRole("button", { name: "Stop" })).toBeInViewport();
  await expect(reply).toBeInViewport();
  // Once the panel has finished moving.
  await expect
    .poll(() =>
      panel.evaluate((node) => {
        const edge = node.getBoundingClientRect().right + 1;
        return [...node.querySelectorAll("*")].filter(
          (item) => item.getBoundingClientRect().right > edge,
        ).length;
      }),
    )
    .toBe(0);
  await page.screenshot({ path: testInfo.outputPath("thread-narrow.png") });
  await back.click();
  await expect(panel).toHaveCount(0);
  await expect(element).toBeVisible();
});

test("a reply names the task above it, and a task without a model opens its bot’s settings", async ({
  page,
}, testInfo) => {
  const design = [
    mockMessage("work", { botId: "scout" }, "Prepare a release checklist", 8),
    mockMessage("notes", { botId: "scout" }, "Draft the notes", 7, "work"),
    mockMessage("stuck", { botId: "scout" }, "Fix the nightly build", 6),
  ];
  const tasks = [
    mockTask({ status: "needs_input", waiting: null, progress: "Review the chat." }),
    mockTask({
      id: "notes",
      messageId: "notes",
      name: "Draft the notes",
      createdAt: new Date().toISOString(),
    }),
    mockTask({
      id: "stuck",
      messageId: "stuck",
      threadId: "stuck",
      name: "Fix the nightly build",
      status: "stuck",
      error: "model_unavailable",
      progress: "This model is unavailable. Choose another model in bot settings.",
    }),
  ];
  await openMockTeam(page, { design, scout: [] }, "public", tasks);
  await openRoom(page, "design");
  const log = page.getByRole("log").first();
  await log.locator("[data-team-thread-summary]").click();
  const panel = page.locator("[data-team-thread-panel]");
  const reply = panel.getByLabel("Thread reply", { exact: true });
  await reply.fill("Keep it short");
  // Neither leaving the channel nor a newer task in the thread changes who the draft is for.
  await openRoom(page, "scout");
  design.push(mockMessage("third", { botId: "scout" }, "Check the links", 1, "work"));
  tasks.push(
    mockTask({
      id: "third",
      messageId: "third",
      name: "Check the links",
      createdAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  );
  await openRoom(page, "design");
  // The bot's chat floats over the thread's reply box until it is closed.
  await page
    .getByRole("complementary", { name: "Bot chats" })
    .getByRole("button", { name: "Close bot chats", exact: true })
    .click();
  await log.locator("[data-team-thread-summary]").click();
  await expect(panel).toContainText("Check the links");
  await expect(reply).toHaveValue("Keep it short");
  const sent = page.waitForRequest(
    (request) => request.method() === "POST" && request.url().endsWith("/rooms/design"),
  );
  await panel.getByRole("button", { name: "Send reply" }).click();
  // The newer of the two when it was written.
  expect((await sent).postDataJSON()).toMatchObject({ threadId: "notes" });

  await log.getByRole("button", { name: "Bot settings" }).click();
  const settings = page.getByRole("dialog");
  await expect(settings).toBeVisible();
  await expect(settings).toContainText("scout");
  await page.screenshot({ path: testInfo.outputPath("bot-settings.png") });
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(log.locator('[data-bot-task="stuck"]')).toBeVisible();
});

test("a task runs, asks, takes plain replies and recovers from an expired login", async ({
  page,
}, testInfo) => {
  const server = process.env["CONCORS_TEAM_SERVER_DIR"],
    database = process.env["TEST_TEAM_DATABASE_URL"];
  test.skip(
    !server || !database,
    "Set the control-plane checkout and a disposable PostgreSQL URL for this cross-repository test.",
  );
  if (!server || !database) return;
  test.setTimeout(180000);
  page.setDefaultTimeout(20000);
  const dir = await mkdtemp(join(tmpdir(), "bot-tasks-"));
  const plane = startControlPlane(server, database, dir);
  // Long enough to read each step when the run is recorded.
  const rest = (ms: number) =>
    process.env["CONCORS_RECORD_TASKS"] ? page.waitForTimeout(ms) : Promise.resolve();
  try {
    const fixture = await plane.ready();
    const [owner] = fixture.users;
    const send = async (path: string, data: object) => {
      const response = await page.request.post(fixture.url + "/api/v1/team/" + path, {
        headers: { authorization: "Bearer " + owner.token },
        data,
      });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as { id: string };
    };
    const { id: team } = await send("", { name: "Hologram" });
    const { id: bot } = await send(team + "/commands", {
      kind: "bot",
      name: "scout",
      model: "fixture",
      instructions: "Prepare releases",
      people: [],
    });
    await send(team + "/commands", {
      kind: "room",
      type: "channel",
      name: "release",
      visibility: "public",
      people: [],
      bots: [bot],
    });
    await connect(page, fixture, owner);
    await mkdir(join(dir, "app"));
    await seedProject(page, "Release app", join(dir, "app"));
    await page.getByRole("button", { name: "Workspace: Personal" }).click();
    await page.getByRole("menuitem", { name: "Hologram", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "release", exact: true })
      .click();
    const log = page.getByRole("log").first();
    const composer = page.getByLabel("Message", { exact: true });
    const tasks = log.locator("[data-bot-task]");
    const element = tasks.first();
    const status = element.getByRole("status");
    await composer.fill("@scout prepare the release checklist for 0.21");
    await rest(800);
    await composer.press("Enter");

    // One message, from its start to its result.
    await expect(status).toHaveText("Working");
    await expect(element).toContainText("Step 2 of 4", { timeout: 30000 });
    await expect(element).toContainText("Reading files");
    await expect(log.locator("[data-team-message]")).toHaveCount(2);
    await rest(1200);
    await page.screenshot({ path: testInfo.outputPath("working.png") });

    // A plain reply reaches the bot, and the task goes on. It is started before the question comes,
    // so it is not taken as the answer even when the question arrives before it is sent.
    await log.locator("[data-team-message]").nth(1).hover();
    await log
      .locator("[data-team-message]")
      .nth(1)
      .getByRole("button", { name: "Reply in thread" })
      .click();
    const panel = page.locator("[data-team-thread-panel]");
    const reply = panel.getByLabel("Thread reply", { exact: true });
    await reply.pressSequentially("Skip the Linux packages", {
      delay: process.env["CONCORS_RECORD_TASKS"] ? 40 : 0,
    });
    await expect(panel.locator("[data-goes-to]")).toHaveText(/Goes to scout/);
    if (process.env["CONCORS_RECORD_TASKS"]) await rest(800);
    else
      await expect(panel.locator("[data-bot-task]").getByRole("status")).toHaveText("Needs you", {
        timeout: 30000,
      });
    await reply.press("Enter");
    await expect(panel).toContainText("Got it, passing that on.");

    // Its question shows on the task. The answer is a plain reply too.
    const pinned = panel.locator("[data-bot-task]");
    await expect(pinned.getByRole("status")).toHaveText("Needs you", { timeout: 30000 });
    await expect(pinned).toContainText("Should the Windows runner failure block the release?");
    await rest(1500);
    await page.screenshot({ path: testInfo.outputPath("needs-you.png") });
    await reply.pressSequentially("No, ship without it", {
      delay: process.env["CONCORS_RECORD_TASKS"] ? 40 : 0,
    });
    await rest(500);
    await reply.press("Enter");
    await expect(pinned.getByRole("status")).toHaveText("Working");
    await expect(pinned).toContainText("Step 4 of 4");
    await expect(pinned.getByRole("status")).toHaveText("Done", { timeout: 40000 });
    await expect(pinned).toContainText("Checklist is ready: 8 items, Linux left out");
    await rest(1500);
    await panel.getByRole("button", { name: "Close thread" }).click();
    await expect(log.locator("[data-team-message]")).toHaveCount(2);

    // An expired login says so, and Try again uses the same message.
    await composer.fill("@scout fix the nightly build");
    await composer.press("Enter");
    const second = tasks.nth(1);
    await expect(second.getByRole("status")).toHaveText("Stuck", { timeout: 30000 });
    await expect(second).toContainText("Codex is signed out");
    await expect(second.getByRole("button", { name: "Sign in" })).toBeVisible();
    await rest(2000);
    await page.screenshot({ path: testInfo.outputPath("signed-out.png") });
    await second.getByRole("button", { name: "Try again" }).click();
    await expect(second.getByRole("status")).toHaveText("Done", { timeout: 30000 });
    await expect(second).toContainText("The nightly build passes again");
    await expect(tasks).toHaveCount(2);
    await expect(log.locator("[data-team-message]")).toHaveCount(4);
    await page.screenshot({ path: testInfo.outputPath("done.png") });
    await rest(1500);

    // Stop can land after the machine has taken a retry and before its chat has started on it. The
    // task says so until that turn has ended too, and never that it finished.
    await composer.fill("@scout fix the nightly build again");
    await composer.press("Enter");
    const third = tasks.nth(2);
    await expect(third.getByRole("status")).toHaveText("Stuck", { timeout: 30000 });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/v1/team/actions/*", async (route) => {
      const { state } = (route.request().postDataJSON() ?? {}) as { state?: string };
      if (state !== "claimed") return route.fallback();
      const response = await route.fetch({
        url: fixture.url + new URL(route.request().url()).pathname,
        headers: { authorization: "Bearer " + owner.token, "content-type": "application/json" },
      });
      await held;
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          "access-control-allow-origin": new URL(page.url()).origin,
          "access-control-allow-credentials": "true",
        },
      });
    });
    const claimed = page.waitForRequest(
      (request) => request.postDataJSON()?.state === "claimed" && /\/actions\//.test(request.url()),
    );
    const ended = page.waitForRequest((request) => request.url().endsWith("/completion"));
    await third.getByRole("button", { name: "Try again" }).click();
    await claimed;
    await expect(third.getByRole("status")).toHaveText("Working");
    await log.locator("[data-team-message]").nth(5).hover();
    await log
      .locator("[data-team-message]")
      .nth(5)
      .getByRole("button", { name: "Reply in thread" })
      .click();
    await pinned.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(pinned.getByRole("status")).toHaveText("Stopping");
    await page.screenshot({ path: testInfo.outputPath("stopping.png") });
    release();
    expect((await ended).postDataJSON()).toMatchObject({ status: "interrupted" });
    await expect(pinned.getByRole("status")).toHaveText("Stopped");
    await expect(pinned).toContainText("Stopped by Maya");
    await panel.getByRole("button", { name: "Close thread" }).click();
    await rest(1500);

    // Open is the task's own chat.
    await element.getByRole("button", { name: "Open Prepare a release checklist" }).click();
    await expect(log.locator("[data-bot-task]")).toHaveCount(0);
    await expect(page.getByText("Checklist is ready: 8 items").first()).toBeVisible();
    await rest(2500);
  } finally {
    await page.close();
    await plane.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
