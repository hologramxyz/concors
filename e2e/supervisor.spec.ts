import type { Locator } from "@playwright/test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { needsYouCount, overviewNav, supervisorNav } from "./support/overview.ts";
import { chooseProvider, openStepRuns } from "./support/agents.ts";
import { mockDictation } from "./support/dictation.ts";
import { reportNonMac } from "./support/platform.ts";
import { seedProject } from "./support/projects.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

/**
 * Opens every "earlier results" fold in a Supervisor conversation, until `row` shows: the
 * Supervisor's update rows always sit in one.
 */
async function openFolds(log: Locator, row: Locator) {
  await expect(async () => {
    await log
      .locator('article[aria-label="Earlier results"] > button[aria-expanded="false"]')
      .evaluateAll((toggles) => toggles.forEach((toggle) => (toggle as HTMLElement).click()));
    await expect(row.first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

test("Supervisor uses the unified chat and retains its selected harness after navigation and reload", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  await chooseProvider(page);
  await page
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Find context across my workspaces");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Hello from");
  // Specs share the Supervisor's conversation, so earlier ones may have left replies in it.
  const hello = page.getByRole("log").getByText("Hello from Codex", { exact: true });
  await expect(hello.last()).toBeVisible();
  const replies = await hello.count();
  await page.screenshot({ path: test.info().outputPath("supervisor-desktop.png") });
  await page.getByRole("button", { name: "Agent and model", exact: true }).click();
  await page.getByRole("button", { name: "Back to providers", exact: true }).click();
  await page.getByRole("option", { name: /^Claude Code( |$)/ }).click();
  await page.getByRole("option").first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Start new conversation", exact: true })
    .click();
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  await page
    .getByRole("textbox", { name: "Message Claude Code", exact: true })
    .fill("Coordinate two projects");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Coordinate two projects");
  await page.getByRole("button", { name: "Schedules", exact: true }).click();
  await supervisorNav(page).click();
  await expect(
    page.getByRole("textbox", { name: "Message Claude Code", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Message Claude Code", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Agent and model", exact: true }).click();
  await page.getByRole("button", { name: "Back to providers", exact: true }).click();
  await page.getByRole("option", { name: /^Codex( |$)/ }).click();
  await page.getByRole("option").first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Switch to Codex", exact: true })
    .click();
  await expect(page.getByRole("log")).toContainText("Find context across my workspaces");
  await expect(page.getByRole("log")).not.toContainText("Coordinate two projects");
  // Verify the restored session can continue. Supervisor survives workspace cleanup, so leave
  // Codex as the most recently used harness for the following specs on this shared daemon.
  await page
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Continue the original conversation");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Continue the original conversation");
  await expect(hello).toHaveCount(replies + 1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the user can opt in to approval delegation and revoke it after reload", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await chooseProvider(page);
  const permissions = page.getByLabel("Permission mode", { exact: true });
  const allow = page.getByRole("option", { name: /Allow Supervisor to set approvals/ });
  const revoke = page.getByRole("option", { name: /Stop delegating approvals/ });
  await permissions.click();
  await allow.click();
  try {
    await expect(permissions).toBeEnabled();
    await page.reload();
    await permissions.click();
    await expect(revoke).toBeVisible();
  } finally {
    if (!(await revoke.isVisible())) await permissions.click();
    await revoke.click();
  }
  await permissions.click();
  await expect(allow).toBeVisible();
});

test("Escape stops the Supervisor's running turn and the dictation shortcut works in its composer", async ({
  page,
  context,
}) => {
  await reportNonMac(context);
  await mockDictation(page);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const supervisor = page.getByTestId("supervisor-page");
  await expect(supervisor).toBeVisible();
  await chooseProvider(page);
  const composer = supervisor.getByRole("textbox", { name: "Message Codex", exact: true });
  const interrupt = supervisor.getByRole("button", { name: "Interrupt agent", exact: true });
  try {
    await composer.fill("hold this Supervisor turn");
    await composer.press("Enter");
    await expect(interrupt).toBeEnabled();
    await composer.fill("Unsent draft");
    await page.keyboard.press("Escape");
    await expect(interrupt).toHaveCount(0);
    await expect(composer).toHaveValue("Unsent draft");
    await composer.focus();
    await page.keyboard.press("Control+d");
    await expect(supervisor.getByRole("group", { name: "Dictation", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(supervisor.getByRole("group", { name: "Dictation" })).toHaveCount(0);
    await expect(composer).toHaveValue("Unsent draft");
    await composer.fill("");
  } finally {
    // The Supervisor outlives each spec's cleanup; a turn left holding would refuse the next one.
    if (await interrupt.count()) await interrupt.click();
  }
});

test("a file the Supervisor names inside an open workspace opens in that workspace", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-supervisor-files-"));
  await mkdir(join(directory, "notes"));
  await mkdir(join(directory, "src"));
  await writeFile(join(directory, "notes", "plan.md"), "# Release plan\n");
  await writeFile(join(directory, "src", "main.ts"), "export const answer = 42;\n");
  // The fixture agent always says the same thing, so its reply is rewritten on the way in, both
  // as it streams and as the chat reads it back when it is shown again.
  const reply = `See [the plan](${directory}/notes/plan.md), then ${directory}/src/main.ts:1. Not [the readme](README.md) or /tmp/elsewhere.png.`;
  const rewritten = new Set<string>();
  let armed = false;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      const items: { id: string; kind: string; text: string }[] =
        message.type === "agent.item"
          ? [message.item]
          : (message.outcome?.conversation?.items ?? []);
      for (const item of items) {
        if (armed && message.type === "agent.item" && item.kind === "assistant")
          rewritten.add(item.id);
        if (rewritten.has(item.id)) item.text = reply;
      }
      socket.send(JSON.stringify(message));
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Supervisor files", directory);
    await supervisorNav(page).click();
    const supervisor = page.getByTestId("supervisor-page");
    await chooseProvider(page);
    armed = true;
    const composer = supervisor.getByRole("textbox", { name: "Message Codex", exact: true });
    await composer.fill("Where is the release plan?");
    await composer.press("Enter");
    const plan = supervisor.getByRole("link", { name: "the plan", exact: true });
    await expect(plan).toBeVisible();
    armed = false;
    // Neither a relative link nor a path outside every workspace has anywhere to open.
    await expect(supervisor.getByRole("link", { name: "the readme" })).toHaveCount(0);
    await expect(supervisor.getByText("the readme", { exact: true })).toHaveAttribute(
      "title",
      "Outside this project: README.md",
    );
    await expect(supervisor.getByRole("link", { name: "/tmp/elsewhere.png" })).toHaveCount(0);
    await plan.click();
    await expect(supervisor).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Supervisor files", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "File notes/plan.md" })).toContainText(
      "Release plan",
    );
    // A path named in plain text opens the same way.
    await supervisorNav(page).click();
    await supervisor.getByRole("link", { name: `${directory}/src/main.ts:1`, exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the Supervisor's sidebar row counts its own question, wherever the person is", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "supervisor marks", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  const sessionId = () =>
    control.workspace?.supervisor?.tabs[0]?.nodes.find((node) => node.kind === "pane")?.sessionId ??
    "";
  try {
    await control.connect();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const supervisor = page.getByTestId("supervisor-page");
    await expect(supervisor).toBeVisible();
    await chooseProvider(page);
    await expect(supervisor.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect.poll(sessionId).not.toBe("");
    const send = async (text: string) => {
      const result = await control.requestAgent(
        { kind: "send", sessionId: sessionId(), text },
        crypto.randomUUID(),
      );
      expect(result.outcome.status).toBe("ok");
    };
    const count = needsYouCount(page);
    const schedules = page.getByRole("button", { name: "Schedules", exact: true });
    const before = await count();
    // Its own question counts on the Supervisor's row from any page, in the Needs you colour.
    await schedules.click();
    await send("question");
    await expect.poll(count, { timeout: 20000 }).toBe(before + 1);
    await expect(page.locator("[data-supervisor-nav] [data-needs-you-count]")).toHaveClass(
      /bg-warning/,
    );
    await page.screenshot({ path: test.info().outputPath("overview-needs-you-count.png") });
    await supervisorNav(page).click();
    await expect(supervisorNav(page)).toHaveAttribute("aria-current", "page");
    await supervisor.getByRole("radio", { name: "Blue Use blue", exact: true }).click();
    await supervisor.getByRole("button", { name: "Submit answer", exact: true }).click();
    // Answered, it leaves the count. Other specs' chats on the shared daemon may move it too, so
    // only its own step down is checked.
    await expect(supervisor.locator("[data-pending-input]")).toHaveCount(0);
    await expect.poll(count).toBeLessThanOrEqual(before);
  } finally {
    // The Supervisor outlives each spec's cleanup; a turn left going would refuse the next one.
    const agent = control.agents.find((item) => item.id === sessionId());
    if (agent?.turnId && ["working", "needs_input"].includes(agent.status))
      await control.requestAgent(
        { kind: "interrupt", sessionId: agent.id, turnId: agent.turnId },
        crypto.randomUUID(),
      );
    off();
    control.disconnect();
  }
});

test("the Supervisor's MCP servers open from its header's menu, as a chat's do from its pane", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  await chooseProvider(page);
  await expect(page.getByRole("textbox", { name: "Message Codex", exact: true })).toBeEnabled();
  // At the narrowest window, the open menu sits inside it with its label whole.
  await page.setViewportSize({ width: 960, height: 700 });
  await page.getByRole("button", { name: "Supervisor actions", exact: true }).click();
  const item = page.getByRole("menuitem", { name: "MCP servers" });
  await expect(item).toBeVisible();
  const fit = await item.evaluate((el) => {
    const menu = el.closest<HTMLElement>('[role="menu"]');
    const label = el.querySelector("span");
    return {
      menuRight: menu?.getBoundingClientRect().right ?? Infinity,
      labelRight: label?.getBoundingClientRect().right ?? Infinity,
      itemRight: el.getBoundingClientRect().right,
      clipped:
        el.scrollWidth > el.clientWidth + 1 || (!!menu && menu.scrollWidth > menu.clientWidth + 1),
    };
  });
  expect(fit.clipped).toBe(false);
  expect(fit.menuRight).toBeLessThanOrEqual(960);
  expect(fit.labelRight).toBeLessThan(fit.itemRight);
  await item.click();
  const status = page.getByRole("list", { name: "MCP server status" });
  await expect(status.getByRole("listitem")).toHaveText([
    /Concors schedules \(built in\)\s*Connected/,
    /github\s*Needs sign-in/,
  ]);
  await expect(status.getByRole("button", { name: "Sign in to github" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(status).toHaveCount(0);
  // Elsewhere there is no Supervisor menu.
  await page.getByRole("button", { name: "Schedules", exact: true }).click();
  await expect(page.getByRole("button", { name: "Supervisor actions" })).toHaveCount(0);
});

test("a notification from the Supervisor names it as the place, and opens it", async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    class TestNotification {
      static permission = "granted";
      static requestPermission = async () => "granted";
      static records: TestNotification[] = [];
      onclick: (() => void) | null = null;
      constructor(public title: string) {
        TestNotification.records.push(this);
      }
      close() {
        return undefined;
      }
    }
    Object.defineProperty(window, "Notification", { value: TestNotification });
  });
  const titles = () =>
    page.evaluate(() =>
      (Notification as unknown as { records: { title: string }[] }).records.map((r) => r.title),
    );
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "supervisor notifications", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const supervisor = page.getByTestId("supervisor-page");
    await expect(supervisor).toBeVisible();
    await chooseProvider(page);
    await expect(supervisor.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    const sessionId =
      control.workspace?.supervisor?.tabs[0]?.nodes.find((node) => node.kind === "pane")
        ?.sessionId ?? "";
    expect(sessionId).not.toBe("");
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await page.getByLabel("Desktop notifications", { exact: true }).check();
    await page.getByRole("button", { name: "Back to app", exact: true }).click();
    await page.getByRole("button", { name: "Schedules", exact: true }).click();
    const result = await control.requestAgent(
      { kind: "send", sessionId, text: "report back when you are done" },
      crypto.randomUUID(),
    );
    expect(result.outcome.status).toBe("ok");
    await expect.poll(titles).toEqual(["Agent finished in Supervisor"]);
    // No card in the app: the banner opens the chat.
    await expect(page.getByRole("complementary", { name: "Agent notifications" })).toHaveCount(0);
    await page.evaluate(() =>
      (
        Notification as unknown as { records: { onclick: (() => void) | null }[] }
      ).records[0]?.onclick?.(),
    );
    await expect(supervisor.getByRole("log")).toContainText("report back when you are done");
    await expect
      .poll(() => control.agents.find((agent) => agent.id === sessionId)?.attention?.seen)
      .toBe(true);
  } finally {
    off();
    control.disconnect();
  }
});

test("the Supervisor's own tool calls say what they did to which chat, never its ID", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  try {
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const supervisor = page.getByTestId("supervisor-page");
    await expect(supervisor).toBeVisible();
    await chooseProvider(page);
    await supervisor
      .getByRole("textbox", { name: "Message Codex", exact: true })
      .fill("primitive-control-run");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(supervisor.getByRole("log")).toContainText("Both chats are on it.");
    const run = supervisor.getByRole("article", { name: "Turn activity", exact: true }).last();
    await expect(run.getByRole("button").first()).toHaveText(
      /^(?:Worked for|Ran|Read|Created|Edited|Searched|Used) .+$/,
    );
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-/;
    await expect(run).not.toContainText(uuid);
    await run.getByRole("button").first().click();
    await openStepRuns(run);
    // The chats are named from the Supervisor's mention list.
    for (const line of [
      /Searched chats for\s*touch targets/,
      /Sent instructions to\s*HUD polish/,
      /Started\s*Level QA/,
      /Steered\s*Game QA/,
      /Waited on\s*Game QA and HUD polish/,
      /Checked\s*agents and permissions/,
      /Read\s*Release editor/,
    ])
      await expect(run).toContainText(line);
    await expect(run).not.toContainText("Concors control");
    await expect(run).not.toContainText(uuid);
    // Opening a call still shows everything it was given.
    const send = run.getByRole("article", { name: "Tool call", exact: true }).nth(1);
    await send.getByRole("button").first().click();
    await expect(send).toContainText("Check touch targets on the pause menu too");
    await expect(send).toContainText(uuid);
  } finally {
    await cleanup();
  }
});

test("a finished chat's reply folds to three lines in Supervisor, and opens in place", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  // Supervisor sends the fixture's chats their work, and so watches them from then on.
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "finished rows", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const sent = await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "long-reply please" },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    const steps = Array.from({ length: 10 }, (_, i) => `${i + 1}. Checked step ${i + 1}.`);
    const reply = `Release notes reviewed:\n\n${steps.join("\n")}\n\nAll ten steps pass.`;
    const row = page
      .getByRole("article", { name: "Release editor finished" })
      .filter({ hasText: "Release notes reviewed" });
    const quote = row.locator("[data-finished-quote]");
    const toggle = row.getByRole("button", { name: "Finished", exact: true });
    await openFolds(page.getByTestId("supervisor-page").getByRole("log"), row);
    // Folded: three lines of the reply's text, its list read as lines, ending where it is cut.
    await expect(quote).toContainText("Release notes reviewed:");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(row.getByRole("list")).toHaveCount(0);
    const lines = await quote.evaluate((el) => {
      const style = getComputedStyle(el);
      const line = parseFloat(getComputedStyle(el.querySelector("p") ?? el).lineHeight);
      const inner =
        el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      return Math.round(inner / line);
    });
    expect(lines).toBe(3);
    await page.screenshot({ path: test.info().outputPath("finished-row-folded.png") });
    // Its text opens the reply in place, as written; the chevron's toggle closes it again.
    await quote.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(row.getByRole("list")).toBeVisible();
    await expect(row).toContainText("All ten steps pass.");
    // The chat's name lies over the middle of the narrow column's line: pressed from the keyboard.
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(row.getByRole("list")).toHaveCount(0);
    // Copy gives the whole reply, folded or not.
    await row.getByRole("button", { name: "Copy quote", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(reply);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("every update row sits in an earlier results fold, or alone as a line: finished, failed, stopped, waiting and answered", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "folded results", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const log = page.getByTestId("supervisor-page").getByRole("log");
    const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
      const sent = await control.requestAgent(operation, crypto.randomUUID());
      expect(sent.outcome.status).toBe("ok");
    };
    const tests = () => control.agents.find((a) => a.id === cleanup.tests);
    // The fixture's own request is answered in its chat; then a failure, a reply, and a new request.
    await expect.poll(() => tests()?.status).toBe("needs_input");
    await run({
      kind: "respond",
      sessionId: cleanup.tests,
      pendingId: tests()?.pending[0]?.id ?? "",
      decision: "decline",
    });
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail now" });
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status)
      .toBe("failed");
    await run({ kind: "send", sessionId: cleanup.notes, text: "long-reply 1" });
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status, { timeout: 15_000 })
      .not.toBe("working");
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await expect.poll(() => tests()?.status).toBe("needs_input");
    const waiting = log.getByRole("article", { name: "Game QA needs your approval" });
    const failed = log.getByRole("article", { name: "Release editor failed" });
    const finished = log
      .getByRole("article", { name: "Release editor finished" })
      .filter({ hasText: "Release notes reviewed" });
    // Not one update row outside a fold, but one alone, which has no fold of one: drawn as a line,
    // as in a fold, with no answers of its own.
    const outside = () =>
      log.evaluate(
        (root) =>
          [...root.querySelectorAll("article[aria-label]")].filter(
            (row) =>
              /(needs your (approval|input)|finished|failed|stopped|queue paused)$/.test(
                row.getAttribute("aria-label") ?? "",
              ) &&
              !row.closest('[aria-label="Earlier results"]') &&
              !row.closest("[data-lone-result]"),
          ).length,
      );
    await expect.poll(outside, { timeout: 20_000 }).toBe(0);
    await expect(
      log.locator("[data-lone-result]").getByRole("button", { name: /^(Allow once|Decline)$/ }),
    ).toHaveCount(0);
    const fold = log.getByRole("article", { name: "Earlier results", exact: true }).last();
    await expect(fold.getByRole("button").first()).toHaveText(/^\d+ earlier results? .*Game QA/);
    // Opened, the rows themselves, as they always were; a waiting one has no answers here.
    await openFolds(log, waiting);
    await expect(waiting.last().getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
    await expect(failed.last()).toBeVisible();
    await expect(finished.last()).toBeVisible();
    await expect(log.locator('article[data-answered="Declined"]').last()).toBeVisible();
    expect(await outside()).toBe(0);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the Supervisor's chat column never overflows, whatever the live line says", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const supervisor = page.getByTestId("supervisor-page");
  const interrupt = supervisor.getByRole("button", { name: "Interrupt agent", exact: true });
  try {
    await page.setViewportSize({ width: 1262, height: 800 });
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    await expect(supervisor).toBeVisible();
    const composer = supervisor.getByRole("textbox", { name: "Message Codex", exact: true });
    const log = supervisor.getByRole("log");
    const worked = log.getByRole("button", { name: "Copy message", exact: true });
    let turns = await worked.count();
    // Long enough that the list scrolls, with a user bubble that holds a mention.
    for (const text of ["long-reply one", "long-reply two", "long-reply three"]) {
      await composer.fill(text);
      await composer.press("Enter");
      await expect(worked).toHaveCount(++turns, { timeout: 15_000 });
    }
    await composer.fill("Ask @ga");
    await page
      .getByRole("listbox", { name: "Mention" })
      .getByRole("option", { name: /Game QA/ })
      .click();
    await composer.pressSequentially("to rerun the tests");
    await composer.press("Enter");
    await expect(worked).toHaveCount(++turns, { timeout: 15_000 });
    await expect(log.locator("[data-mention]").last()).toBeVisible();
    expect(await log.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    // The column holds the list and the composer, and its own scrollbar is a real one: any
    // overflow (a hidden screen-reader copy left below the list, say) narrows both by its width.
    const column = supervisor.locator(".agent-conversation");
    const overflow = () => column.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(await overflow()).toBe(0);
    // Under its last message, in its timeline, not above the composer.
    const liveLine = supervisor
      .getByRole("log", { name: "Chat timeline" })
      .locator("[data-live-line]");
    // The Supervisor's own line is plain words: "Thinking" while its turn has no step to name.
    await composer.fill("hold the voice line");
    await composer.press("Enter");
    await expect(liveLine.getByRole("status")).toHaveText("Thinking");
    expect(await overflow()).toBe(0);
    await interrupt.click();
    await expect(liveLine).toHaveCount(0);
    // A step that is not its own tool reads as "Working", never the tool or the command.
    await composer.fill("rich hold");
    await composer.press("Enter");
    await expect(liveLine.getByRole("status")).toHaveText("Working");
    expect(await overflow()).toBe(0);
  } finally {
    // The Supervisor outlives each spec's cleanup; a turn left holding would refuse the next one.
    if (await interrupt.count()) await interrupt.click();
    await cleanup();
  }
});

test("the app opens on Overview, first in the sidebar, with the Supervisor's row under it", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("concors.supervisor-open", "closed"));
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await expect(overviewNav(page)).toHaveAttribute("aria-current", "page");
  // First, then the Supervisor's row, above Schedules.
  // Each row by its words, or by its name where its words are not in it (the Supervisor's row).
  const rows = await sidebar
    .getByRole("button")
    .evaluateAll((all) =>
      all.map((b) => b.textContent?.trim() || b.getAttribute("aria-label") || ""),
    );
  const overview = rows.findIndex((text) => text.startsWith("Overview"));
  const supervisor = rows.findIndex((text) => text.startsWith("Supervisor"));
  expect(supervisor).toBe(overview + 1);
  expect(supervisor).toBeLessThan(rows.findIndex((text) => text === "Schedules"));
  await expect(sidebar.getByRole("region", { name: "Bots" })).toHaveCount(0);
  await expect(page.locator("[data-overview-list]")).toBeVisible();
  // No floating Supervisor on a desktop: its chat is its own page.
  await expect(page.locator("[data-supervisor-button]")).toHaveCount(0);
  await expect(page.getByTestId("supervisor-page")).toBeHidden();
  // Leaving and coming back lands on it again.
  await page.getByRole("button", { name: "Schedules", exact: true }).click();
  await overviewNav(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
});

test("the Supervisor's sidebar row opens its page, and its count circle opens the review", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "supervisor row", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    const sent = await control.requestAgent(
      { kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    await expect
      .poll(() => control.agents.find((agent) => agent.id === cleanup.tests)?.status)
      .toBe("needs_input");
    await page.addInitScript(() => localStorage.setItem("concors.supervisor-open", "closed"));
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const row = page.locator("[data-supervisor-nav]");
    const circle = row.locator("[data-needs-you-circle]");
    // The count is the Supervisor row's, in a circle in the Needs you colour at the row's right end,
    // on one line with the name; Overview's row has none.
    await expect(circle).toHaveAccessibleName(/^Needs you \d+$/);
    await expect(circle.locator("[data-needs-you-count]")).toHaveClass(/bg-warning/);
    await expect(circle.locator("[data-needs-you-count]")).toHaveText(/^\d+$/);
    const waiting = (await circle.getAttribute("aria-label")) ?? "";
    const [nameBox, circleBox] = await Promise.all([
      row.locator("[data-supervisor-nav-name]").boundingBox(),
      circle.boundingBox(),
    ]);
    expect(Math.abs((nameBox?.y ?? 0) - (circleBox?.y ?? 0))).toBeLessThan(4);
    await expect(overviewNav(page).locator("[data-needs-you-count]")).toHaveCount(0);
    // The circle opens the Needs you dialog on the first waiting item.
    await circle.click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog.getByRole("status")).toHaveText(/^Needs you 1 of \d+$/);
    await page.keyboard.press("Escape");
    // The row opens the Supervisor's page: its avatar, its name, the same label, its chat, and
    // its composer asking to message it.
    await supervisorNav(page).click();
    await expect(supervisorNav(page)).toHaveAttribute("aria-current", "page");
    const main = page.locator("[data-supervisor-main]");
    await expect(
      main.locator('[data-supervisor-header] [data-bot-character="supervisor"]'),
    ).toBeVisible();
    await expect(main.getByRole("heading", { name: "Supervisor" })).toBeVisible();
    await expect(main.locator("[data-supervisor-header] [data-needs-you-label]")).toHaveText(
      waiting,
    );
    await expect(main.getByTestId("supervisor-page")).toBeVisible();
    // Across the chat's column, a solid backing in the page's colour runs from the top to below
    // the lowest of the avatar, its name and the label, so no message reads behind them.
    const backing = await main.evaluate((el) => {
      const box = el.querySelector("[data-supervisor-backing]");
      const lowest = Math.max(
        ...["svg[data-bot-mark]", "[data-bot-name]", "[data-needs-you-label]"].map(
          (selector) =>
            el.querySelector(`[data-supervisor-header] ${selector}`)?.getBoundingClientRect()
              .bottom ?? 0,
        ),
      );
      return box
        ? {
            below: box.getBoundingClientRect().bottom > lowest,
            colour: getComputedStyle(box).backgroundColor,
            page: getComputedStyle(document.body).backgroundColor,
          }
        : null;
    });
    expect(backing?.below).toBe(true);
    expect(backing?.colour).toBe(backing?.page);
    // Its composer asks to message it; once the safe request's pick is in, the box offers the
    // suggestion to allow it instead, which may come first.
    await expect(main.getByRole("textbox", { name: /^Message / })).toHaveAttribute(
      "placeholder",
      /^(?:Message Supervisor|Allow the safe request)$/,
    );
    // The label on its page opens the dialog too, over the page.
    await main.locator("[data-supervisor-header] [data-needs-you-label]").click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    // No floating button on a desktop.
    await expect(page.locator("[data-supervisor-button]")).toHaveCount(0);
    // The circle's tooltip says what it counts.
    await expect(async () => {
      await page.mouse.move(0, 0);
      await circle.hover();
      await expect(page.getByRole("tooltip")).toHaveText(waiting, { timeout: 1500 });
    }).toPass();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the Supervisor's page reads as Overview: plain updates, even edges and its list at the top", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Supervisor sends the fixture's chats their work, and so watches them from then on.
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "popup polish", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "open"));
    await page.reload();
    const popup = page.locator("[data-supervisor-main]");
    const log = popup.getByRole("log", { name: "Chat timeline" });
    // A message of the person's, so the message list has something to list.
    const composer = popup.getByRole("textbox", { name: /Message|Reply/ }).first();
    await composer.fill("How are the chats doing?");
    await composer.press("Enter");
    // The Supervisor's one conversation holds earlier specs' messages too.
    await expect(log.locator("[data-user-message]").last()).toContainText(
      "How are the chats doing?",
    );
    // A finished chat with a reply, and one waiting on an approval.
    await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "Please tidy the notes" },
      crypto.randomUUID(),
    );
    await control.requestAgent(
      { kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" },
      crypto.randomUUID(),
    );
    const waiting = popup.getByRole("article", { name: /Game QA needs your approval/ }).last();
    const finished = popup
      .locator("[data-notice]")
      .filter({ hasText: "Finished" })
      .filter({ visible: true })
      .last();
    // The updates sit in the "earlier results" folds, opened here.
    await openFolds(log, waiting);
    await openFolds(log, finished);
    await page.mouse.move(0, 0);

    // Updates in the type scale's small sizes and the chat's body size only, with no folder icons
    // or thread lines.
    const notices = popup.locator("[data-notice]");
    const looks = await notices.evaluateAll((all) => {
      const sizes = new Set<string>();
      let rules = 0;
      for (const notice of all)
        for (const node of [notice, ...notice.querySelectorAll("*")]) {
          const style = getComputedStyle(node);
          if (
            [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim())
          )
            sizes.add(style.fontSize);
          // A thread line: a rule down one side only.
          if (parseFloat(style.borderLeftWidth) > 0 && parseFloat(style.borderTopWidth) === 0)
            rules++;
        }
      return { sizes: [...sizes].sort(), rules };
    });
    expect(looks.sizes.every((size) => ["12px", "13px", "14px"].includes(size))).toBe(true);
    expect(looks.rules).toBe(0);
    await expect(notices.locator("img, [data-project-image]")).toHaveCount(0);

    // A waiting item in a fold: what it waits for, and no answers of its own (its card, the
    // reply box's suggestion and Overview have them).
    await expect(waiting.getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
    await expect(popup.locator("[data-notice] [data-variant=default]")).toHaveCount(0);

    // A reply's copy button shows only while its update is hovered.
    const copy = finished.locator("[data-notice-copy]");
    await expect(copy).toHaveCSS("opacity", "0");
    // The chat follows the Supervisor's reply as it streams in, which can move the row out from
    // under the pointer; point at it again until it stays.
    await expect(async () => {
      // Scrolled by hand first, so the chat stops following its latest message, then clear of
      // the reply box, which sits over the timeline's foot.
      await log.hover();
      await page.mouse.wheel(0, -60);
      await finished.evaluate((row) => row.scrollIntoView({ block: "center" }));
      await finished.hover();
      await expect(copy).toHaveCSS("opacity", "1", { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.mouse.move(0, 0);

    // Everything in its column starts at one edge and ends as far from the right one.
    const box = await popup.locator(":scope > div.mx-auto").boundingBox();
    if (!box) throw new Error("Page has no column");
    const lefts = new Set<number>();
    for (const item of await log.locator("[data-message-id]").all()) {
      const edge = await item.boundingBox();
      if (!edge) continue;
      lefts.add(Math.round(edge.x));
      expect(Math.abs(box.x + box.width - (edge.x + edge.width) - (edge.x - box.x))).toBeLessThan(
        1,
      );
    }
    // The reply box sits as far from the popup's sides as from its foot.
    const reply = await composer.evaluate((el) => {
      let node: HTMLElement | null = el;
      while (node && !(parseFloat(getComputedStyle(node).borderTopWidth) > 0))
        node = node.parentElement;
      const rect = node?.getBoundingClientRect();
      return rect && { x: rect.x, right: rect.right, bottom: rect.bottom };
    });
    if (!reply) throw new Error("Reply box has no border");
    const gaps = [
      reply.x - box.x,
      box.x + box.width - reply.right,
      box.y + box.height - reply.bottom,
    ];
    for (const gap of gaps) expect(Math.abs(gap - (gaps[0] ?? 0))).toBeLessThan(1);

    expect(lefts.size).toBeLessThanOrEqual(1);
    // The message list opens from the page's top right, with no button floating over the messages.
    await expect(popup.locator(".message-list-trigger")).toHaveCount(0);
    const list = popup.getByRole("button", {
      name: "Browse your messages",
    });
    await list.click();
    await expect(page.getByText("Your messages", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /How are the chats doing/ }).first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("a chat Supervisor asked for an approval explains it as Supervisor's instruction", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  try {
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const supervisor = page.getByTestId("supervisor-page");
    await expect(supervisor).toBeVisible();
    await chooseProvider(page);
    await supervisor
      .getByRole("textbox", { name: "Message Codex", exact: true })
      .fill("Send the explained approval");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(supervisor.getByRole("log")).toContainText("I asked Game QA to run the tests.");
    // Overview's Board opens a Needs you item's review in its dialog.
    await page.getByRole("navigation", { name: "Primary" }).locator("[data-overview-nav]").click();
    await page
      .getByRole("tablist", { name: "Overview view" })
      .getByRole("tab", { name: "Board" })
      .click();
    await page
      .locator('[data-board-column="Needs you"]')
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    // The trigger the model was given is Supervisor's instruction, labelled as such.
    // The pick follows as the body's last sentence.
    await expect(card.locator("[data-overview-review-explanation]")).toHaveText(
      /^Game QA needs your approval, as Supervisor asked\.( My pick: allow)?$/,
    );
    await expect(card.locator("[data-overview-review-message]")).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Allow once" })).toBeVisible();
  } finally {
    await cleanup();
  }
});

// From main: the Supervisor chat's empty replies.
test("an empty reply is not shown in the Supervisor's chat, nor its copy button", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "empty reply", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const log = page.getByTestId("supervisor-page").getByRole("log");
    const send = async (text: string) => {
      const sent = await control.requestAgent(
        { kind: "send", sessionId: cleanup.supervisor, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
      await expect
        .poll(() => control.agents.find((a) => a.id === cleanup.supervisor)?.status)
        .toBe("done");
    };
    await send("primitive-empty-reply");
    // The reply after it shows, so the empty one had its chance to.
    await send("long-reply after");
    await expect(log.locator("[data-message-id]").last()).toContainText("All ten steps pass.");
    const rows = log.locator("[data-message-id]");
    await expect(rows.nth(-3)).toContainText("primitive-empty-reply");
    await expect(rows.nth(-2)).toContainText("long-reply after");
    await expect(log).not.toContainText(/no response requested/i);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the Supervisor's page shows no scroll bar, and still scrolls by wheel and keys and jumps to the latest", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.addInitScript(() => localStorage.setItem("concors.supervisor-open", "closed"));
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await supervisorNav(page).click();
  const main = page.locator("[data-supervisor-main]");
  const composer = main.getByRole("textbox", { name: /^Message / });
  const log = main.getByRole("log", { name: "Chat timeline" });
  // Enough conversation to scroll.
  for (let turn = 0; turn < 8; turn += 1) {
    if ((await log.evaluate((el) => el.scrollHeight - el.clientHeight)) > 400) break;
    await composer.fill("long-summary");
    await composer.press("Enter");
    await expect(main.getByRole("button", { name: "Interrupt agent" })).toHaveCount(0, {
      timeout: 15_000,
    });
  }
  const top = () => log.evaluate((el) => el.scrollTop);
  // No bar: neither the browser's own nor the chat's floating thumb.
  await expect(main.locator("[data-overlay-scrollbar]")).toHaveCount(0);
  expect(await log.evaluate((el) => el.offsetWidth - el.clientWidth)).toBe(0);
  // The wheel scrolls it, and the Latest button brings it back to the end.
  const box = await log.boundingBox();
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 200);
  const end = await top();
  await page.mouse.wheel(0, -500);
  await expect.poll(top).toBeLessThan(end - 100);
  await expect(main.locator("[data-overlay-scrollbar]")).toHaveCount(0);
  await main.getByRole("button", { name: "Latest" }).click();
  await expect
    .poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThan(2);
  // So do the keys, from the timeline.
  await log.focus();
  const before = await top();
  await page.keyboard.press("PageUp");
  await expect.poll(top).toBeLessThan(before - 100);
  await page.keyboard.press("End");
  await expect
    .poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThan(2);
});
