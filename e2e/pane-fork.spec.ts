import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentControlsSchema, type AgentInfo } from "../packages/protocol/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("a chat pane's menu forks the whole chat; a sidebar row only forks a tab of one chat", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-pane-fork-"));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The test provider cannot fork, so the chat is told it can, and the request is only recorded.
  const forkable = (agent?: AgentInfo) => {
    if (agent) agent.controls = AgentControlsSchema.parse({ ...agent.controls, fork: true });
  };
  const forks: unknown[] = [];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "agent.request" && message.operation?.kind === "fork-session")
        forks.push(message.operation);
      else server.send(raw);
    });
    server.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "agent.state") forkable(message.agent);
      if (message.type === "agent.list") message.agents.forEach(forkable);
      if (message.type === "agent.result") forkable(message.outcome.conversation?.agent);
      socket.send(JSON.stringify(message));
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Fork from the pane", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("Something worth forking");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from");

    await page.getByRole("button", { name: "Pane actions", exact: true }).click();
    const fork = page.getByRole("menuitem", { name: "Fork chat", exact: true });
    await expect(fork).toBeEnabled();
    await page.screenshot({ path: test.info().outputPath("pane-menu-fork.png") });
    await fork.click();
    // The whole chat: no turn, unlike a reply's own "Fork from here".
    await expect.poll(() => forks).toHaveLength(1);
    expect(forks[0]).toMatchObject({ kind: "fork-session", sessionId: expect.any(String) });
    expect(forks[0]).not.toHaveProperty("turnId");

    // The sidebar row forks its tab's chat while the tab holds just the one.
    const rowActions = page.getByRole("button", { name: /^Actions for Something worth forking/ });
    await page.mouse.move(700, 500);
    await expect(rowActions).toHaveCSS("opacity", "0");
    const tabRow = page
      .locator("button[data-sidebar-tab-id]")
      .filter({ hasText: "Something worth forking" });
    await tabRow.hover();
    await expect(rowActions).toHaveCSS("opacity", "1");
    await tabRow.click();
    await page.mouse.move(700, 500);
    await expect(rowActions).toHaveCSS("opacity", "0");
    // Opening the tab hands the focus to its composer.
    await expect(composer).toBeFocused();
    await tabRow.focus();
    await page.keyboard.press("Tab");
    await expect(rowActions).toBeFocused();
    await expect(rowActions).toHaveCSS("opacity", "1");
    await rowActions.click();
    await expect(page.getByRole("menuitem", { name: "Fork chat", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    const titleX = () => tabRow.locator(".truncate").evaluate((el) => el.getBoundingClientRect().x);
    const singleX = await titleX();
    // Split, the tab holds two chats: the row cannot tell which, so each pane's menu does it.
    await page.getByRole("button", { name: "Pane actions", exact: true }).first().click();
    await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
    await expect(page.locator("[data-pane-id]").filter({ visible: true })).toHaveCount(2);
    const expand = page.getByRole("button", {
      name: /^Expand sessions in Something worth forking/,
    });
    await expect(expand).toBeAttached();
    await expect.poll(titleX).toBe(singleX);
    const projects = page.getByRole("region", { name: "Projects", exact: true });
    const folder = projects.locator("[data-project-icon]").first();
    const centerX = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.left + box.width / 2;
    };
    await expand.hover();
    const arrow = expand.locator("svg.lucide-chevron-right");
    await expect(arrow).toBeVisible();
    const folderX = await folder.evaluate(centerX);
    expect(await expand.evaluate(centerX)).toBeCloseTo(folderX);
    expect(await arrow.evaluate(centerX)).toBeCloseTo(folderX);
    await projects.screenshot({
      path: test.info().outputPath("split-arrow.png"),
      animations: "disabled",
    });
    await expand.click();
    const children = page.locator("[data-sidebar-session]");
    await expect(children).toHaveCount(2);
    await expect(children.first()).toHaveAttribute("data-provider", "codex");
    // A split chat's sessions step down by the same amount as the chat under its project.
    const steps = () =>
      page
        .getByRole("navigation", { name: "Primary" })
        .locator("[data-project-chat-list]", { has: page.locator("[data-sidebar-session]") })
        .locator("[data-tab-row]")
        .evaluateAll((rows) => {
          const tops = rows.map((row) => row.getBoundingClientRect().top);
          return [...new Set(tops.slice(1).map((top, index) => top - (tops[index] ?? 0)))];
        });
    await expect.poll(steps).toEqual([38]);
    await expect(children.first()).toContainText("Something worth forking");
    await children.first().hover();
    await expect(rowActions).toHaveCSS("opacity", "0");
    await expect(
      children
        .first()
        .getByRole("img", { name: /^Agent status:/ })
        .locator("svg")
        .first(),
    ).toBeVisible();
    const splitInput = page.getByRole("textbox", { name: "Message Codex" }).last();
    await splitInput.fill("hold this stream");
    await splitInput.press("Enter");
    await expect(children.last().locator("[data-provider] [data-row-working]")).toBeVisible();
    const collapse = page.getByRole("button", {
      name: /^Collapse sessions in Something worth forking/,
    });
    const tabSpinner = collapse.locator("[data-row-working]");
    await expect(tabSpinner).toBeVisible();
    await tabRow.hover();
    await expect(tabSpinner).toBeHidden();
    await expect(collapse.locator("svg.lucide-chevron-right")).toBeVisible();
    await children.first().click();
    await page
      .getByRole("button", { name: /^Collapse sessions in Something worth forking/ })
      .click();
    await expect(children).toHaveCount(0);
    await rowActions.click();
    await expect(page.getByRole("menuitem", { name: "Pin", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Fork chat", exact: true })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("split-row-menu.png") });
    await page.keyboard.press("Escape");
    expect(errors).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
