import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { needsYouCount, overviewNav } from "./support/overview.ts";
import { chooseProvider } from "./support/agents.ts";
import { mockDictation } from "./support/dictation.ts";
import { reportNonMac } from "./support/platform.ts";
import { seedProject } from "./support/projects.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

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
  await overviewNav(page).click();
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
    await overviewNav(page).click();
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
    await overviewNav(page).click();
    await supervisor.getByRole("link", { name: `${directory}/src/main.ts:1`, exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Overview's sidebar row counts the Supervisor's own question, wherever the person is", async ({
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
    // Its own question counts on Overview's row from any page, in the Needs you colour.
    await schedules.click();
    await send("question");
    await expect.poll(count, { timeout: 20000 }).toBe(before + 1);
    await expect(overviewNav(page).locator("[data-needs-you-count]")).toHaveClass(/bg-warning/);
    await page.screenshot({ path: test.info().outputPath("overview-needs-you-count.png") });
    await overviewNav(page).click();
    await expect(overviewNav(page)).toHaveAttribute("aria-current", "page");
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
    const run = supervisor.getByRole("article", { name: "Tool calls", exact: true }).last();
    await expect(run).toContainText("Used 7 tools");
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-/;
    await expect(run).not.toContainText(uuid);
    await run.getByRole("button").first().click();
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

test("a run of one chat's Finished rows folds to the latest, under one line for the rest", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "finished runs", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const log = page.getByTestId("supervisor-page").getByRole("log");
    const rows = log
      .getByRole("article", { name: "Release editor finished" })
      .filter({ hasText: "Release notes reviewed" });
    // The specs share one Supervisor chat, where other specs' bots fold their rows too: this
    // chat's fold is the newest.
    const fold = log.getByRole("article", { name: "Earlier results", exact: true }).last();
    const summary = fold.getByRole("button").first();
    const send = async (text: string) => {
      const sent = await control.requestAgent(
        { kind: "send", sessionId: cleanup.notes, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
    };
    // A failed turn ends a run and stays in view. The specs share one Supervisor chat, and the
    // fixture's own work for this chat may have just finished, so the run starts after one.
    const failures = log.getByRole("article", { name: "Release editor failed" });
    const fail = async (count: number) => {
      await send("fail now");
      await expect(failures).toHaveCount(count, { timeout: 15_000 });
    };
    await fail(1);
    const finish = async (turns: number) => {
      await send(`long-reply ${turns}`);
      // Two in a row stay as they are; from three, the earlier ones fold above the latest.
      if (turns < 3) await expect(rows).toHaveCount(turns, { timeout: 15_000 });
      else
        await expect(summary).toHaveText(`${turns - 1} earlier results Release editor`, {
          timeout: 15_000,
        });
    };
    for (let turns = 1; turns <= 9; turns++) await finish(turns);
    await expect(fold).toHaveCount(1);
    await expect(rows).toHaveCount(1);
    await expect(summary).toHaveAttribute("aria-expanded", "false");
    // The fold sits directly above the latest row.
    const [foldBox, rowBox] = await Promise.all([fold.boundingBox(), rows.boundingBox()]);
    expect(foldBox?.y ?? Infinity).toBeLessThan(rowBox?.y ?? -Infinity);

    // Opening the latest row, then a new arrival: it joins the fold still open, and the count rises.
    const latest = rows.last();
    await latest.getByRole("button", { name: "Finished", exact: true }).press("Enter");
    await finish(10);
    await expect(rows).toHaveCount(1);
    await summary.click();
    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await expect(rows).toHaveCount(10);
    const toggles = rows.getByRole("button", { name: "Finished", exact: true });
    await expect(toggles.nth(8)).toHaveAttribute("aria-expanded", "true");
    for (const i of [0, 7, 9])
      await expect(toggles.nth(i)).toHaveAttribute("aria-expanded", "false");
    // Each earlier row is as it was, its link and copy button still there.
    await expect(
      rows.first().getByRole("button", { name: "Copy quote", exact: true }),
    ).toBeVisible();
    await expect(
      rows.first().getByRole("button", { name: "Release editor", exact: true }),
    ).toBeVisible();

    // Another arrival keeps the open fold open and joins it.
    await finish(11);
    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await expect(rows).toHaveCount(11);
    // Closed by keyboard, as a run of steps is.
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(summary).toHaveAttribute("aria-expanded", "false");
    await expect(rows).toHaveCount(1);

    // A failed turn ends the run; the two after it stay as they are.
    await fail(2);
    for (const turn of [12, 13]) {
      await send(`long-reply ${turn}`);
      await expect(rows).toHaveCount(turn - 10, { timeout: 15_000 });
    }
    await expect(fold).toHaveCount(1);
    await expect(summary).toHaveText("10 earlier results Release editor");
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("result rows of several chats fold together, up to one that waits on the person", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "mixed results", version: "0.0.0" },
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
    const ui = () => control.agents.find((a) => a.id === cleanup.ui);
    const unqueue = () =>
      run({ kind: "queue-remove", sessionId: cleanup.ui, id: ui()?.queue?.[0]?.id ?? "" });
    const fold = log.getByRole("article", { name: "Earlier results", exact: true });
    const summary = fold.getByRole("button").first();
    const finish = (text: string) => run({ kind: "send", sessionId: cleanup.notes, text });
    const finished = log
      .getByRole("article", { name: "Release editor finished" })
      .filter({ hasText: "Release notes reviewed" });
    // HUD polish holds a turn with nothing queued behind it; a failed turn starts a fresh run.
    await expect.poll(() => ui()?.queue?.length).toBe(1);
    await unqueue();
    await finish("fail now");
    await expect(log.getByRole("article", { name: "Release editor failed" })).toHaveCount(1);
    await finish("long-reply 1");
    await expect(finished).toHaveCount(1);
    await run({ kind: "interrupt", sessionId: cleanup.ui, turnId: ui()?.turnId ?? "" });
    await expect(log.getByRole("article", { name: "HUD polish stopped" })).toHaveCount(1);
    await expect(fold).toHaveCount(0);
    await finish("long-reply 2");
    await expect(summary).toHaveText("2 earlier results Release editor, HUD polish");
    await summary.click();
    await expect(fold.getByRole("article")).toHaveCount(2);

    // A paused queue to review ends the run: the two results after it stay as they are.
    await run({ kind: "send", sessionId: cleanup.ui, text: "hold for feedback" });
    await expect.poll(() => ui()?.status).toBe("working");
    await run({ kind: "queue-pause", sessionId: cleanup.ui, paused: true });
    await run({ kind: "queue-add", sessionId: cleanup.ui, text: "Then check the pause menu" });
    const review = log.getByRole("article", { name: "HUD polish queue paused", exact: true });
    await expect(review.getByRole("button", { name: "Review queue" })).toBeVisible();
    for (const turn of [3, 4]) {
      await finish(`long-reply ${turn}`);
      await expect(finished).toHaveCount(turn);
    }
    await expect(summary).toHaveText("2 earlier results Release editor, HUD polish");

    // Once nothing waits in it, its quiet row joins the run, and the open fold stays open.
    await unqueue();
    await expect(summary).toHaveText("5 earlier results Release editor, HUD polish");
    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await expect(
      fold.getByRole("article", { name: "HUD polish 1 instruction paused" }),
    ).toBeVisible();

    // On one line however narrow: the names give way, the count does not.
    await page.setViewportSize({ width: 900, height: 800 });
    const line = await summary.boundingBox();
    expect(line?.height).toBeLessThan(30);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("an answered request joins the fold of results around it, once answered", async ({ page }) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "answered results", version: "0.0.0" },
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
    const send = (sessionId: string, text: string) => run({ kind: "send", sessionId, text });
    const tests = () => control.agents.find((a) => a.id === cleanup.tests);
    const stop = () =>
      run({ kind: "interrupt", sessionId: cleanup.tests, turnId: tests()?.turnId ?? "" });
    const stopped = log.getByRole("article", { name: "Game QA stopped" });
    const finished = log
      .getByRole("article", { name: "Release editor finished" })
      .filter({ hasText: "Release notes reviewed" });
    const fold = log.getByRole("article", { name: "Earlier results", exact: true }).last();
    const summary = fold.getByRole("button").first();
    // The fixture's own request goes first; a failed turn starts a fresh run.
    await expect.poll(() => tests()?.status).toBe("needs_input");
    await stop();
    await expect(stopped).toHaveCount(1);
    await send(cleanup.notes, "fail now");
    await expect(log.getByRole("article", { name: "Release editor failed" })).toHaveCount(1);
    await send(cleanup.notes, "long-reply 1");
    await expect(finished).toHaveCount(1);
    // An open request ends the run: the results around it stay as they are.
    await send(cleanup.tests, "Please approve the test command");
    const waiting = log.getByRole("article", { name: "Game QA needs your approval" });
    await expect(waiting.getByRole("button", { name: "Allow once" })).toBeVisible();
    // In the words its Overview row and the Needs you dialog use, the command behind its details.
    await expect(waiting.locator("[data-pending-action]")).toHaveText("Wants to run a command");
    for (const turn of [2, 3]) {
      await send(cleanup.notes, `long-reply ${turn}`);
      await expect(finished).toHaveCount(turn);
    }
    // No longer waiting, it folds in its place with them.
    await stop();
    await expect(waiting).toHaveCount(0);
    await expect(summary).toHaveText("4 earlier results Release editor, Game QA");
    await summary.click();
    await expect(fold.getByText("Answered", { exact: true })).toBeVisible();
    // The answered request in plain words, not its command in monospace; the command opens under it.
    const answered = fold.locator("article[data-answered]");
    await expect(answered).toContainText("Run a command");
    // Two lines: the chat and how it was answered, then what it asked, muted, under the chat.
    const [chatLine, actionLine] = await answered.evaluate((row) => [
      row.querySelector(":scope > div")?.getBoundingClientRect().top,
      [...row.querySelectorAll("span")]
        .find((line) => line.textContent?.trim() === "Run a command")
        ?.getBoundingClientRect().top,
    ]);
    expect((actionLine ?? 0) - (chatLine ?? 0)).toBeGreaterThan(10);
    await expect(answered).not.toContainText("pnpm test");
    await expect(answered.locator(".font-mono")).toHaveCount(0);
    // Its toggle lies under the row, the chat's link above it: opened from the keyboard.
    await answered.locator("button[aria-expanded]").focus();
    await page.keyboard.press("Enter");
    await expect(answered).toContainText("pnpm test");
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
    const worked = log.getByText(/^Worked for/);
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
    const liveLine = log.locator("[data-live-line]");
    // The voice line: the chat's own words while the turn has no step to name.
    await composer.fill("hold the voice line");
    await composer.press("Enter");
    await expect(liveLine).toContainText(/\w…/);
    await expect(liveLine).not.toContainText("Running");
    expect(await overflow()).toBe(0);
    await interrupt.click();
    await expect(liveLine).toHaveCount(0);
    // The step line: a command running.
    await composer.fill("rich hold");
    await composer.press("Enter");
    await expect(liveLine).toContainText("Running a command");
    expect(await overflow()).toBe(0);
  } finally {
    // The Supervisor outlives each spec's cleanup; a turn left holding would refuse the next one.
    if (await interrupt.count()) await interrupt.click();
    await cleanup();
  }
});

test("the app opens on Overview, first in the sidebar", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await expect(overviewNav(page)).toHaveAttribute("aria-current", "page");
  // First, above Schedules; the Supervisor has no row of its own.
  const rows = await sidebar.getByRole("button").allTextContents();
  expect(rows.findIndex((text) => text.startsWith("Overview"))).toBeLessThan(
    rows.findIndex((text) => text === "Schedules"),
  );
  await expect(sidebar.getByRole("button", { name: "Supervisor", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("region", { name: "Bots" })).toHaveCount(0);
  await expect(page.locator("[data-overview-list]")).toBeVisible();
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  // Leaving and coming back lands on it again.
  await page.getByRole("button", { name: "Schedules", exact: true }).click();
  await overviewNav(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
});

test("the Supervisor's quick chat floats over Overview, opens, closes and is remembered", async ({
  page,
}) => {
  test.setTimeout(60_000);
  // Closed to begin with, once: a reload keeps whatever the test leaves.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("quick-chat-spec")) {
      sessionStorage.setItem("quick-chat-spec", "1");
      localStorage.setItem("concors.supervisor-open", "closed");
    }
  });
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const button = page.locator("[data-supervisor-button]");
  const popup = page.getByRole("region", { name: "Supervisor", exact: true });
  const page_ = page.locator("[data-overview-page]");
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(popup).toBeHidden();
  // At the page's bottom right, round, on the elevated surface, its eyes blinking.
  const [area, round] = [await page_.boundingBox(), await button.boundingBox()];
  if (!area || !round) throw new Error("Missing Overview or its button");
  for (const gap of [
    area.x + area.width - (round.x + round.width),
    area.y + area.height - (round.y + round.height),
  ]) {
    expect(gap).toBeGreaterThan(8);
    expect(gap).toBeLessThan(24);
  }
  await expect(button).toHaveCSS("border-radius", /px/);
  await expect(button).toHaveClass(/bg-popover/);
  await expect(button).not.toHaveCSS("box-shadow", "none");
  await expect(button.locator("[data-bot-eyes] [data-blink]")).toHaveCount(1, { timeout: 8000 });

  // Open: about 400 by 600, above the button and on its right edge, with its header.
  await button.click();
  await expect(popup).toBeVisible();
  // Under its header, the timeline fades in, as the chat's does into its composer.
  await expect(popup.locator("[data-supervisor-top-fade]")).toHaveClass(/from-popover/);
  // Its first item sits at the chat page's top spacing, with no empty band under the header while
  // there is no message list button to clear.
  const timeline = popup.getByRole("log", { name: "Chat timeline" });
  if (await timeline.count())
    expect(
      (await timeline.evaluate((el) =>
        el.parentElement?.querySelector(".message-list-trigger")
          ? null
          : getComputedStyle(el).paddingTop,
      )) ?? "16px",
    ).toBe("16px");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  // Measured once its short zoom in has settled.
  await expect.poll(async () => Math.round((await popup.boundingBox())?.width ?? 0)).toBe(400);
  const box = await popup.boundingBox();
  if (!box) throw new Error("Missing popup");
  expect(box.width).toBeCloseTo(400, 0);
  expect(box.height).toBeCloseTo(600, 0);
  expect(box.y + box.height).toBeLessThan(round.y);
  expect(box.x + box.width).toBeCloseTo(round.x + round.width, 0);
  await expect(popup).toHaveClass(/bg-popover/);
  await expect(popup.getByRole("heading", { name: "Supervisor" })).toBeVisible();
  await expect(popup.locator("[data-supervisor-header] svg[data-bot-mark]")).toBeVisible();
  await expect(popup.getByTestId("supervisor-page")).toBeVisible();
  await chooseProvider(popup);
  await expect(popup.getByRole("button", { name: "Supervisor actions" })).toBeVisible();
  // The page stays live under it: clicking the list leaves it open.
  await page.locator("[data-overview-list]").click({ position: { x: 8, y: 8 } });
  await expect(popup).toBeVisible();
  await expect(page.locator("[data-slot=dialog-overlay]")).toHaveCount(0);

  // Its close button, the button again, and Escape each close it.
  await popup.getByRole("button", { name: "Close Supervisor" }).click();
  await expect(popup).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await expect(popup).toBeVisible();
  await button.click();
  await expect(popup).toBeHidden();
  await button.click();
  const field = popup.getByRole("textbox", { name: "Message Codex", exact: true });
  await field.focus();
  // With a likely next message in the box, the first Escape dismisses only that.
  if (await field.getAttribute("data-suggestion")) {
    await page.keyboard.press("Escape");
    await expect(field).not.toHaveAttribute("data-suggestion", /./);
    await expect(popup).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(button).toBeFocused();

  // Remembered on this device, open or closed.
  await button.click();
  await page.reload();
  await expect(popup).toBeVisible();
  await button.click();
  await page.reload();
  await expect(button).toBeVisible();
  await expect(popup).toBeHidden();

  // Never taller than the window allows.
  await page.setViewportSize({ width: 1100, height: 520 });
  await button.click();
  const short = await popup.boundingBox();
  const shortArea = await page_.boundingBox();
  expect(short && shortArea && short.y).toBeGreaterThanOrEqual(shortArea?.y ?? Infinity);
  await button.click();
});

test("the Supervisor's popup reads as Overview: plain updates, even edges and its list in the header", async ({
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
    const popup = page.locator("[data-supervisor-popup]");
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
    await expect(waiting).toBeVisible({ timeout: 20_000 });
    const finished = popup.locator("[data-notice]").filter({ hasText: "Finished" }).last();
    await expect(finished).toBeVisible({ timeout: 20_000 });
    await page.mouse.move(0, 0);

    // Updates in the body size and the small one only, with no folder icons or thread lines.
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
    expect(looks.sizes.every((size) => ["12px", "13px"].includes(size))).toBe(true);
    expect(looks.rules).toBe(0);
    await expect(notices.locator("img, [data-project-image]")).toHaveCount(0);

    // A waiting item as an open Overview row: no state label or details toggle, what it asks shown
    // at once, and its answers in the outline style.
    await expect(waiting).not.toContainText("Needs your approval");
    await expect(
      waiting.getByRole("button", { name: /Review request details|Details/ }),
    ).toHaveCount(0);
    await expect(waiting.locator("pre")).toHaveText("pnpm test");
    // The Supervisor's pick has the subtle emphasis; the other answer stays outline.
    await expect(waiting.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    await expect(waiting.getByRole("button", { name: "Decline", exact: true })).toHaveAttribute(
      "data-variant",
      "outline",
    );
    await expect(popup.locator("[data-notice] [data-variant=default]")).toHaveCount(0);

    // A reply's copy button shows only while its update is hovered.
    const copy = finished.locator("[data-notice-copy]");
    await expect(copy).toHaveCSS("opacity", "0");
    // The chat follows the Supervisor's reply as it streams in, which can move the row out from
    // under the pointer; point at it again until it stays.
    await expect(async () => {
      await finished.hover();
      await expect(copy).toHaveCSS("opacity", "1", { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.mouse.move(0, 0);

    // Everything in it starts at the header's logo and ends as far from the right edge.
    const box = await popup.boundingBox();
    const logo = await popup.locator("[data-supervisor-header] svg").first().boundingBox();
    if (!box || !logo) throw new Error("Popup has no box");
    for (const item of await log.locator("[data-message-id]").all()) {
      const edge = await item.boundingBox();
      if (!edge) continue;
      expect(Math.abs(edge.x - logo.x)).toBeLessThan(1);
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

    // The message list opens from the header, with no button floating over the messages.
    await expect(popup.locator(".message-list-trigger")).toHaveCount(0);
    const list = popup.locator("[data-supervisor-header]").getByRole("button", {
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
