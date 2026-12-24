import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedProject } from "./support/projects.ts";
import { closeTab, tab, tabs } from "./support/tabs.ts";

async function connect(name: string) {
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name, version: "0.0.0" },
  });
  control.subscribeWorkspace(() => undefined);
  await control.connect();
  return control;
}

/** Opens `count` chats, each in its own tab after the workspace's first, and returns their IDs. */
async function openChats(page: Page, control: DaemonConnection, directory: string, count: number) {
  const project = () => control.workspace?.projects.find((p) => p.directory === directory);
  await expect.poll(() => project()?.id).toBeTruthy();
  const known = new Set<string>();
  for (let n = 0; n < count; n += 1) {
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    // Switching from the fixture machine's previous provider can leave a second session
    // in the project. Follow the one attached to this tab, just as the sidebar does.
    const attached = () => {
      const pane = project()?.tabs[n + 1]?.nodes.find((node) => node.kind === "pane");
      return control.agents.find((agent) => agent.id === pane?.sessionId);
    };
    await expect.poll(() => attached()?.provider).toBe("codex");
    const agent = attached();
    assert(agent);
    expect(known.has(agent.id)).toBe(false);
    known.add(agent.id);
  }
  return [...known];
}

const send = (control: DaemonConnection, sessionId: string, text: string) =>
  control.requestAgent({ kind: "send", sessionId, text }, randomUUID());

async function answer(control: DaemonConnection, sessionId: string) {
  const pending = control.agents.find((a) => a.id === sessionId)?.pending[0];
  assert(pending);
  await control.requestAgent(
    { kind: "respond", sessionId, pendingId: pending.id, answers: { color: ["Blue"] } },
    randomUUID(),
  );
}

test("seven open tabs never fold, and the seventh's dot moves from folder to row and clears on open", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const first = await mkdtemp(join(tmpdir(), "concors-fold-a-"));
  const second = await mkdtemp(join(tmpdir(), "concors-fold-b-"));
  const control = await connect("sidebar folding");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Seven tabs", first);
    const nav = page.getByRole("navigation", { name: "Primary" });
    const list = nav.getByRole("list", { name: "Seven tabs tabs" });
    const opened = await openChats(page, control, first, 6);
    await expect(tabs(page)).toHaveCount(7);
    await expect(list.locator("> li[data-sidebar-row]")).toHaveCount(7);
    await expect(list.getByRole("button", { name: "Show more" })).toHaveCount(0);
    // Tab order, not activity order.
    const barIds = await tabs(page).evaluateAll((all) =>
      all.map((item) => item.getAttribute("data-tab-id")),
    );
    const rowIds = await list
      .locator("button[data-sidebar-tab-id]")
      .evaluateAll((all) => all.map((item) => item.getAttribute("data-sidebar-tab-id")));
    expect(rowIds).toEqual(barIds);

    const seventh = opened.at(-1);
    assert(seventh);
    const project = control.workspace?.projects.find((p) => p.directory === first);
    assert(project);
    await tab(page, 0).click();

    // The seventh finishes while another tab is in front.
    await send(control, seventh, "hello");
    const folderDot = page.locator(
      `[data-workspace-id="${project.id}"] [data-workspace-attention]`,
    );
    const rowState = list.locator(`button[data-agent-id="${seventh}"] [data-row-state]`);
    const tabBadge = tab(page, 6).locator("[data-agent-status-badge]");
    await expect(rowState).toHaveAttribute("data-row-state", "done");
    await expect(rowState.locator("span.bg-status-success-mark")).toBeVisible();
    await expect(tabBadge.locator("span.bg-status-success-mark")).toBeVisible();
    await expect(tab(page, 6).locator("span.rounded-full")).toHaveCount(2);
    await page.mouse.move(700, 400);

    // Expanded: the row has the dot and the folder does not.
    await expect(folderDot).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("seven-tabs-expanded.png") });
    await page
      .getByLabel("Project tabs", { exact: true })
      .screenshot({ path: test.info().outputPath("seven-tabs-tab-bar.png") });

    // Collapsed: the folder has it. Toggling the folder clears nothing.
    const folder = page.locator(`[data-workspace-id="${project.id}"]`);
    await folder.click();
    await expect(list.locator("xpath=ancestor::li[1]")).toHaveAttribute("data-collapsed", "true");
    await expect(folderDot).toHaveAttribute("data-workspace-attention", "done");
    await page.mouse.move(700, 400);
    // Hidden once its collapse has finished, so the shot shows it shut.
    await expect(list).toBeHidden();
    await page.screenshot({ path: test.info().outputPath("seven-tabs-collapsed.png") });
    expect(control.agents.find((a) => a.id === seventh)?.attention?.seen).toBe(false);
    await folder.click();
    await expect(folderDot).toHaveCount(0);
    await expect(rowState).toHaveAttribute("data-row-state", "done");

    // Leaving and coming back through the folder shows another tab, so it clears nothing either.
    await seedProject(page, "Elsewhere", second);
    await page.getByRole("button", { name: "Elsewhere", exact: true }).click();
    await expect(rowState).toHaveAttribute("data-row-state", "done");
    await folder.click();
    await expect(page.getByRole("heading", { name: "Elsewhere", exact: true })).toHaveCount(0);
    await expect(rowState).toHaveAttribute("data-row-state", "done");
    expect(control.agents.find((a) => a.id === seventh)?.attention?.seen).toBe(false);

    // Opening the chat clears the row and the tab together.
    await list.locator(`button[data-agent-id="${seventh}"]`).click();
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    await expect(rowState).toHaveCount(0);
    await expect(tabBadge).toHaveCount(0);
    await expect
      .poll(() => control.agents.find((a) => a.id === seventh)?.attention?.seen)
      .toBe(true);
  } finally {
    control.disconnect();
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});

test("idle chats leave the sidebar and a new question brings just its chat back", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-fold-closed-"));
  const control = await connect("sidebar closed folding");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Closed tabs", directory);
    const list = page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("list", { name: "Closed tabs tabs" });
    const opened = await openChats(page, control, directory, 6);
    // Finish each turn in view so the chats close with nothing unread.
    for (const [index, id] of opened.entries()) {
      await tab(page, index + 1).click();
      await send(control, id, "hello");
      await expect.poll(() => control.agents.find((a) => a.id === id)?.attention?.seen).toBe(true);
    }
    await tab(page, 0).click();
    for (let n = 0; n < 5; n += 1) await closeTab(page, 1).click();
    await expect(tabs(page)).toHaveCount(2);
    await page.mouse.move(700, 400);

    const closed = list.locator("button[data-agent-closed]");
    await expect(list.locator("> li")).toHaveCount(2);
    await expect(closed).toHaveCount(0);
    await expect(list.getByRole("button", { name: "Closed", exact: true })).toHaveCount(0);

    // Even while hovering, an incoming question is visible below the existing rows.
    const oldest = opened[0];
    assert(oldest);
    await list.hover();
    await send(control, oldest, "question");
    // Not the row of the tab it was, while that closes.
    const surfaced = list.locator(`li:not([inert]) button[data-agent-id="${oldest}"]`);
    await expect(surfaced.locator('[data-row-state="attention"]')).toBeVisible();
    await expect(closed).toHaveCount(1);

    // The button has its full dimensions while the arriving row still clips it.
    await expect(surfaced).toBeInViewport({ ratio: 1 });
    await surfaced.click();
    await expect(surfaced).toHaveAttribute("aria-current", "true");
    await expect
      .poll(() => control.agents.find((a) => a.id === oldest)?.attention?.seen)
      .toBe(true);
    // Close the chat that actually reopened. Its unanswered question must resurface.
    const active = tabs(page).filter({ has: page.locator('button[aria-pressed="true"]') });
    await active.getByRole("button", { name: /^Close .* tab$/ }).click();
    await expect(surfaced).toHaveAttribute("data-agent-closed", "true");
    await expect(surfaced.locator('[data-row-state="attention"]')).toBeVisible();
    await answer(control, oldest);
    await expect(list.locator('[data-row-state="attention"]')).toHaveCount(0);
  } finally {
    control.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a question keeps its yellow dot after its chat is opened, until it is answered", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-question-"));
  const control = await connect("question dot");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Question", directory);
    const list = page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("list", { name: "Question tabs" });
    const [id] = await openChats(page, control, directory, 1);
    assert(id);
    const project = control.workspace?.projects.find((p) => p.directory === directory);
    assert(project);
    await tab(page, 0).click();
    await send(control, id, "question");

    const row = list.locator(`button[data-agent-id="${id}"]`);
    const rowDot = row.locator('[data-row-state="attention"] span.bg-attention-mark');
    const tabDot = tab(page, 1).locator("[data-agent-status-badge] span.bg-attention-mark");
    const folder = page.locator(`[data-workspace-id="${project.id}"]`);
    const folderDot = folder.locator('[data-workspace-attention="needs_input"]');
    await expect(rowDot).toBeVisible();
    await expect(tabDot).toBeVisible();
    const mark = await row.locator('[data-row-state="attention"]').boundingBox();
    const dot = await rowDot.boundingBox();
    assert(mark && dot);
    // A pending reply replaces the resting logo, centered in the same slot.
    expect(dot.x + dot.width / 2).toBeCloseTo(mark.x + mark.width / 2);
    expect(dot.y + dot.height / 2).toBeCloseTo(mark.y + mark.height / 2);

    await row.hover();
    await expect(row.locator("[data-provider-icon]")).toHaveCSS("opacity", "1");
    const badge = await rowDot.boundingBox();
    assert(badge);
    expect(badge.x + badge.width / 2).toBeGreaterThan(mark.x + mark.width / 2);
    expect(badge.y + badge.height / 2).toBeGreaterThan(mark.y + mark.height / 2);

    // Opened, it has been seen, and is still unanswered.
    await row.click();
    await expect.poll(() => control.agents.find((a) => a.id === id)?.attention?.seen).toBe(true);
    await expect(rowDot).toBeVisible();
    await expect(tabDot).toBeVisible();
    await folder.click();
    await expect(folderDot).toBeVisible();
    await folder.click();
    await expect(folderDot).toHaveCount(0);

    await answer(control, id);
    await expect(row.locator('[data-row-state="attention"]')).toHaveCount(0);
    await expect(
      tab(page, 1).locator("[data-agent-status-badge] span.bg-attention-mark"),
    ).toHaveCount(0);
  } finally {
    control.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a terminal agent's finished turn is marked until viewed, and its question until answered", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-cli-dot-"));
  const control = await connect("terminal dot");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "CLI dot", directory);
    const shell = page.getByRole("region", { name: "Terminal pane", exact: true });
    const output = shell.getByLabel("Terminal output").filter({ visible: true });
    await expect(output).toContainText("$");
    await shell.locator(".xterm-helper-textarea").focus();
    await page.keyboard.type("codex");
    await page.keyboard.press("Enter");
    await expect(output).toContainText("CODEX_TERMINAL_READY");
    const project = control.workspace?.projects.find((p) => p.directory === directory);
    assert(project);
    const list = await control.requestTerminal({ kind: "list" }, randomUUID());
    assert(list.outcome.status === "ok" && "sessions" in list.outcome);
    const id = list.outcome.sessions.find((t) => t.projectId === project.id)?.id;
    assert(id);
    // Attached, this client can take control to type while the tab is behind another.
    await control.requestTerminal({ kind: "attach", sessionId: id }, randomUUID());
    const session = () => control.terminals.find((t) => t.id === id);
    await expect.poll(() => session()?.detectedAgent).toBe("codex");
    const tabId = await tabs(page).first().getAttribute("data-tab-id");
    const row = page.locator(`button[data-sidebar-tab-id="${tabId}"]`);
    const rowDot = (state: string, color: string) =>
      row.locator(`[data-row-state="${state}"] span.${color}`);
    const tabDot = (color: string) =>
      tab(page, 0).locator(`[data-agent-status-badge] span.${color}`);
    // Viewing the tab hands control back to the page, so each command claims it first.
    const type = async (command: string) => {
      await control.requestTerminal(
        { kind: "claim", sessionId: id, cols: 80, rows: 24 },
        randomUUID(),
      );
      control.sendTerminalInput(id, `${command}\r`);
    };
    await type("test-working");
    await expect.poll(() => session()?.agentActivity).toBe("working");

    // It finishes behind another tab: both places say so until the tab is viewed.
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    await expect(shell).toBeHidden();
    await type("test-idle");
    await expect(rowDot("done", "bg-status-success-mark")).toBeVisible();
    await expect(tabDot("bg-status-success-mark")).toBeVisible();
    await tab(page, 0).click();
    await expect(row.locator("[data-row-state]")).toHaveCount(0);
    await expect(tab(page, 0).locator("[data-agent-status-badge]")).toHaveCount(0);

    // Its next turn is news again.
    await type("test-working");
    await expect.poll(() => session()?.agentActivity).toBe("working");
    await tab(page, 1).click();
    await expect(shell).toBeHidden();
    await type("test-idle");
    await expect(rowDot("done", "bg-status-success-mark")).toBeVisible();

    // An unanswered question keeps its indicator while being viewed.
    await type("test-approval");
    await expect(rowDot("attention", "bg-attention-mark")).toBeVisible();
    await tab(page, 0).click();
    await expect(shell).toBeVisible();
    await expect(rowDot("attention", "bg-attention-mark")).toBeVisible();
    await expect(tabDot("bg-attention-mark")).toBeVisible();
    await type("test-working");
    await expect(row.locator('[data-row-state="attention"]')).toHaveCount(0);
  } finally {
    control.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
