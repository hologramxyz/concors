import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { mockMessage, mockTask, mockTeam } from "../../../e2e/support/mock-team.ts";

test("a bot task fits the phone, and its thread answers without an @", async ({
  page,
}, testInfo) => {
  // Long enough to read each state when the run is recorded.
  const rest = (ms: number) =>
    process.env["CONCORS_RECORD_TASKS"] ? page.waitForTimeout(ms) : Promise.resolve();
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page, "Riley Park", undefined, { teamPilot: true });
  await managedHost(page, true);
  const ids = {
    team: crypto.randomUUID(),
    design: crypto.randomUUID(),
    scout: crypto.randomUUID(),
    work: crypto.randomUUID(),
    task: crypto.randomUUID(),
  };
  const working = (change: object = {}) =>
    mockTask({ id: ids.task, messageId: ids.work, threadId: ids.work, ...change });
  const tasks: object[] = [working()];
  const design = [
    mockMessage("ask", { userId: "e2e-user" }, "@scout prepare the release checklist", 9),
    mockMessage(ids.work, { botId: "scout" }, "Prepare a release checklist", 8),
    mockMessage("reply", { botId: "scout" }, "On it.", 7, ids.work),
  ];
  await mockTeam(page, { design, scout: [] }, "public", tasks, ids);
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  const sidebar = ui.getByRole("button", { name: "Open sidebar", exact: true });
  await sidebar.click();
  await ui.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await ui.getByRole("option", { name: "Northwind", exact: true }).click();
  await sidebar.click();
  await ui.getByRole("button", { name: "design", exact: true }).click();

  const log = ui.getByRole("log", { name: "Conversation" });
  const element = log.locator(`[data-bot-task="${ids.task}"]`);
  await expect(element.getByRole("status")).toHaveText("Working");
  await expect(element).toContainText("Step 2 of 4");
  await expect(element.getByText("Open", { exact: true })).toBeInViewport();
  await rest(2000);
  await page.screenshot({ path: testInfo.outputPath("phone-channel.png") });

  // A new state changes the same message.
  tasks[0] = working({
    status: "stuck",
    error: "signed_out",
    progress: "The coding agent is signed out.",
    activity: null,
    step: null,
  });
  await expect(element.getByRole("status")).toHaveText("Stuck", { timeout: 15000 });
  await expect(element).toContainText("Codex is signed out");
  await expect(element.getByRole("button", { name: "Try again" })).toBeInViewport();
  await rest(2000);
  await page.screenshot({ path: testInfo.outputPath("phone-stuck.png") });

  tasks[0] = working({ activity: "editing", step: { now: 3, total: 4 } });
  await expect(element.getByRole("status")).toHaveText("Working", { timeout: 15000 });
  await log.locator("[data-team-thread-summary]").click();
  const panel = ui.locator("[data-team-thread-panel]");
  const pinned = panel.locator(`[data-bot-task="${ids.task}"]`);
  for (const name of ["Pause", "Done", "Stop"])
    await expect(pinned.getByRole("button", { name, exact: true })).toBeInViewport();
  const reply = panel.getByLabel("Thread reply", { exact: true });
  await expect(reply).toHaveAttribute("placeholder", "Reply to scout");
  await reply.pressSequentially("Skip the Linux packages", {
    delay: process.env["CONCORS_RECORD_TASKS"] ? 40 : 0,
  });
  await expect(panel.locator("[data-goes-to]")).toHaveText(/Goes to scout/);
  await expect(panel.getByRole("button", { name: "Send reply" })).toBeInViewport();
  await rest(1000);
  await page.screenshot({ path: testInfo.outputPath("phone-thread.png") });
  const paused = page.waitForRequest((request) => request.url().endsWith("/tasks/" + ids.task));
  await pinned.getByRole("button", { name: "Pause", exact: true }).click();
  expect((await paused).postDataJSON()).toEqual({ kind: "pause" });
  const sent = page.waitForRequest(
    (request) => request.method() === "POST" && request.url().endsWith("/rooms/" + ids.design),
  );
  await panel.getByRole("button", { name: "Send reply" }).click();
  expect((await sent).postDataJSON()).toMatchObject({
    text: "Skip the Linux packages",
    threadId: ids.work,
  });
  design.push(
    mockMessage("skip", { userId: "e2e-user" }, "Skip the Linux packages", 2, ids.work),
    mockMessage("got", { botId: "scout" }, "Got it, passing that on.", 1, ids.work),
  );
  await expect(panel).toContainText("Got it, passing that on.", { timeout: 15000 });
  tasks[0] = working({
    status: "done",
    progress: "Checklist is ready: 8 items, Linux left out.",
    activity: null,
    step: null,
  });
  await expect(pinned.getByRole("status")).toHaveText("Done", { timeout: 15000 });
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(reply).toHaveText("");
  await rest(2000);
  await page.screenshot({ path: testInfo.outputPath("phone-done.png") });
});
