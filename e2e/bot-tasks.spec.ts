import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "./signed-in";
import { connect, startControlPlane } from "./support/control-plane";
import { mockMessage, openMockTeam, openRoom } from "./support/mock-team";
import { seedProject } from "./support/projects";

const now = new Date().toISOString();
const task = {
  id: "task",
  origin: "mention",
  messageId: "work",
  threadId: "work",
  botId: "scout",
  hostId: "e2e-user",
  turnId: "turn",
  name: "Prepare a release checklist",
  status: "working",
  progress: "Reading files.",
  waiting: null,
  error: null,
  offline: false,
  activity: "reading",
  step: { now: 2, total: 4 },
  provider: "codex",
  createdAt: now,
  updatedAt: now,
  actions: [],
};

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
    [task],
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

  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(back).toBeVisible();
    await expect(pinned.getByRole("button", { name: "Stop" })).toBeInViewport();
    await expect(reply).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`debug-${width}.png`) });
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
    await page.screenshot({ path: testInfo.outputPath(`thread-${width}.png`) });
  }
  await back.click();
  await expect(panel).toHaveCount(0);
  await expect(element).toBeVisible();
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

    // A plain reply reaches the bot, and the task goes on.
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
    await rest(800);
    await reply.press("Enter");
    await expect(panel).toContainText("Got it, passing that on.");
    await expect(status).not.toHaveText("Paused");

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
    await rest(2000);
  } finally {
    await page.close();
    await plane.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
