import { test, expect, WITH_STRIP } from "./fixtures";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { chooseProvider } from "../../../e2e/support/agents.ts";

test("flat mobile tabs stay synced with desktop nested splits without flattening their saved layout", async ({
  page,
}) => {
  // The strip is what this is about, and a phone has none: its tabs are the sidebar's.
  await page.setViewportSize(WITH_STRIP);
  test.setTimeout(180_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-mobile-flat-tabs-"));
  const desktop = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "desktop", name: "flat-tabs-acceptance", version: "0.1.0" },
  });
  const unsubscribe = desktop.subscribeWorkspace(() => undefined);
  const projectId = crypto.randomUUID(),
    tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const second = crypto.randomUUID(),
    third = crypto.randomUUID();
  const notesTab = crypto.randomUUID(),
    notesPane = crypto.randomUUID();
  const snapshot = () => {
    const current = desktop.workspace;
    if (!current) throw new Error("Missing desktop project");
    return current;
  };
  const project = () => {
    const current = desktop.workspace?.projects.find((item) => item.id === projectId);
    if (!current) throw new Error("Missing flat tabs project");
    return current;
  };
  const splitTab = () => {
    const current = project().tabs.find((tab) => tab.id === tabId);
    if (!current) throw new Error("Missing split desktop tab");
    return current;
  };
  const execute = async (operation: WorkspaceOperation) => {
    const result = await desktop.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: snapshot().epoch,
      operation,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  // Session attachment is allowed when opening a view; layout, IDs, profiles and order are not rewritten.
  const layout = () =>
    project().tabs.map((tab) => ({
      ...tab,
      nodes: tab.nodes.map((node) => (node.kind === "pane" ? { ...node, sessionId: null } : node)),
    }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await desktop.connect();
    await expect.poll(() => desktop.workspace).toBeTruthy();
    await execute({ kind: "project.add", projectId, name: "Flat tabs acceptance", directory });
    await execute({
      kind: "tab.create",
      projectId,
      expectedVersion: project().version,
      tabId,
      paneId,
      name: "Development",
      profile: "chat",
    });
    await execute({
      kind: "pane.split",
      projectId,
      expectedVersion: project().version,
      tabId,
      paneId,
      newPaneId: second,
      splitId: crypto.randomUUID(),
      axis: "horizontal",
      profile: "shell",
    });
    await execute({
      kind: "pane.split",
      projectId,
      expectedVersion: project().version,
      tabId,
      paneId: second,
      newPaneId: third,
      splitId: crypto.randomUUID(),
      axis: "vertical",
      profile: "shell",
    });
    await execute({
      kind: "tab.create",
      projectId,
      expectedVersion: project().version,
      tabId: notesTab,
      paneId: notesPane,
      name: "Notes",
      profile: "chat",
    });
    await execute({ kind: "selection.set", projectId, tabId });
    await page.goto("/?view=workspaces");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors project"]');
    await expect(ui.getByRole("heading", { name: "Choose an agent" })).toHaveCount(0);
    await chooseProvider(ui);
    const input = ui.getByRole("textbox", { name: "Message Codex" });
    await input.fill("Keep this draft while switching tabs");
    // The strip under the header, and its current tab.
    const strip = ui.getByRole("group", { name: "Tabs", exact: true });
    // Typing raises the keyboard, which takes the strip's room; it hides only once its 260ms slide
    // ends, so asserting on it straight after typing passes on a fast machine and fails on CI.
    // Dismissing the keyboard brings it back.
    await expect(strip).toBeHidden();
    await ui.getByRole("log", { name: "Chat timeline" }).click({ position: { x: 200, y: 300 } });
    await expect(ui.locator('.mobile-composer[data-expanded="true"]')).toHaveCount(0);
    const picker = ui.locator('.mobile-tab-strip [data-pane-choice][aria-pressed="true"]');
    const tab = (value: string) =>
      ui.locator(`.mobile-tab-strip [data-pane-choice][data-value="${value}"]`);
    const actions = (value: string) =>
      ui
        .locator(`.mobile-tab-strip [data-tab-id="${value}"]`)
        .getByRole("button", { name: /^More actions for / })
        .press("Enter");
    const before = layout();
    const selection = { ...snapshot().selection };
    // Each leaf by name alone, as the sidebar names tabs.
    await expect(strip.locator("[data-pane-choice]")).toHaveText([
      "Development 1",
      "Development 2",
      "Development 3",
      "Notes",
    ]);
    for (const value of [
      `${tabId}:${second}`,
      `${tabId}:${third}`,
      `${notesTab}:${notesPane}`,
      `${tabId}:${paneId}`,
    ]) {
      await picker.press("Control+Shift+t");
      await picker.press("ArrowRight");
      await expect(picker).toHaveAttribute("data-value", value);
    }
    await expect(input).toHaveValue("Keep this draft while switching tabs");
    expect(layout()).toEqual(before);
    expect(snapshot().selection).toEqual(selection);
    const session = splitTab().nodes.find((node) => node.id === paneId);
    expect(session?.kind === "pane" && session.sessionId).toBeTruthy();

    // The strip updates at once when desktop changes its existing layout.
    await execute({
      kind: "tab.rename",
      projectId,
      expectedVersion: project().version,
      tabId,
      name: "Renamed on desktop",
    });
    await expect(strip.locator("[data-pane-choice]").first()).toContainText("Renamed on desktop 1");
    const fourth = crypto.randomUUID();
    await execute({
      kind: "pane.split",
      projectId,
      expectedVersion: project().version,
      tabId: notesTab,
      paneId: notesPane,
      newPaneId: fourth,
      splitId: crypto.randomUUID(),
      axis: "horizontal",
      profile: "shell",
    });
    await expect(strip.locator("[data-pane-choice]")).toHaveCount(5);
    await execute({
      kind: "pane.close",
      projectId,
      expectedVersion: project().version,
      tabId: notesTab,
      paneId: fourth,
    });
    await expect(strip.locator("[data-pane-choice]")).toHaveCount(4);

    // New mobile tabs are single-pane desktop tabs, not additional splits.
    const originalLayout = layout();
    await strip.getByRole("button", { name: "New tab", exact: true }).click();
    const create = ui.getByRole("dialog", { name: "New tab", exact: true });
    await expect(create.getByRole("button", { name: /Add pane/ })).toHaveCount(0);
    await create.getByRole("button", { name: "New chat", exact: true }).click();
    await expect.poll(() => project().tabs.length).toBe(3);
    const added = project().tabs[2];
    if (!added) throw new Error("Missing newly created tab");
    expect(added.name).toBe("Tab 3");
    expect(added.nodes).toHaveLength(1);
    expect(layout().slice(0, 2)).toEqual(originalLayout);
    await expect(picker).toHaveAttribute("data-value", `${added.id}:${added.root}`);
    await actions(`${added.id}:${added.root}`);
    await ui.getByRole("menuitem", { name: "Rename", exact: true }).click();
    await ui.getByLabel("Name", { exact: true }).fill("Mobile review");
    await ui.getByRole("button", { name: "Save", exact: true }).click();
    // As desktop's sidebar does, a tab nobody named is renamed by its pane, and keeps its own name.
    const paneName = (tabId: string, paneId: string) => {
      const node = project()
        .tabs.find((tab) => tab.id === tabId)
        ?.nodes.find((node) => node.id === paneId);
      return node?.kind === "pane" ? node.name : null;
    };
    await expect.poll(() => paneName(added.id, added.root)).toBe("Mobile review");
    expect(project().tabs.find((tab) => tab.id === added.id)?.name).toBe("Tab 3");
    await expect(tab(`${added.id}:${added.root}`)).toContainText("Mobile review");
    // Renaming does not change the tab/pane identity shared with desktop.
    await expect(picker).toHaveAttribute("data-value", `${added.id}:${added.root}`);
    await tab(`${tabId}:${paneId}`).click();
    await expect(input).toHaveValue("Keep this draft while switching tabs");

    // Renaming one leaf of a split tab names that pane alone: the desktop tab and its other
    // panes keep their names.
    const splitName = splitTab().name;
    await actions(`${tabId}:${second}`);
    await ui.getByRole("menuitem", { name: "Rename", exact: true }).click();
    await ui.getByLabel("Name", { exact: true }).fill("Second look");
    await ui.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => {
        const node = splitTab().nodes.find((node) => node.id === second);
        return node?.kind === "pane" ? node.name : null;
      })
      .toBe("Second look");
    expect(splitTab().name).toBe(splitName);
    expect(splitTab().nodes.find((node) => node.id === paneId)).toEqual(session);
    await expect(picker).toHaveAttribute("data-value", `${tabId}:${paneId}`);

    // An inactive tab changes only its own leaf, not the active view or sibling sessions.
    // One pane of a split tab is renamed alone: the tab and its siblings keep their names.
    await actions(`${tabId}:${second}`);
    await ui.getByRole("menuitem", { name: "Rename", exact: true }).click();
    await ui.getByLabel("Name", { exact: true }).fill("Side notes");
    await ui.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => paneName(tabId, second)).toBe("Side notes");
    expect(splitTab().name).toBe("Renamed on desktop");
    expect(paneName(tabId, paneId)).toBeUndefined();
    await expect(tab(`${tabId}:${second}`)).toContainText("Side notes");
    await actions(`${tabId}:${second}`);
    await ui.getByRole("menuitemradio", { name: "OpenCode", exact: true }).click();
    await expect
      .poll(() => {
        const node = splitTab().nodes.find((node) => node.id === second);
        return node?.kind === "pane" ? node.profile : null;
      })
      .toBe("opencode");
    await actions(`${tabId}:${second}`);
    await ui.getByRole("menuitem", { name: "Close tab", exact: true }).click();
    await ui.getByRole("button", { name: "Close tab", exact: true }).click();
    await expect(picker).toHaveAttribute("data-value", `${tabId}:${paneId}`);
    await expect.poll(() => splitTab().nodes.some((node) => node.id === second)).toBe(false);
    expect(splitTab().nodes.find((node) => node.id === paneId)).toEqual(session);
    expect(splitTab().nodes.some((node) => node.id === third)).toBe(true);
    await expect(input).toHaveValue("Keep this draft while switching tabs");

    // Closing the active leaf leaves its sibling open; closing a last leaf removes only its empty parent.
    await picker.press("Control+Shift+t");
    await picker.press("Backspace");
    await ui.getByRole("button", { name: "Close tab", exact: true }).click();
    await expect(picker).toHaveAttribute("data-value", `${tabId}:${third}`);
    await tab(`${added.id}:${added.root}`).click();
    await picker.press("Control+Shift+t");
    await picker.press("Backspace");
    await ui.getByRole("button", { name: "Close tab", exact: true }).click();
    await expect.poll(() => project().tabs.map((tab) => tab.id)).toEqual([tabId, notesTab]);
    await expect(picker).toHaveAttribute("data-value", `${tabId}:${third}`);
    expect(errors).toEqual([]);
  } finally {
    desktop.disconnect();
    unsubscribe();
    await rm(directory, { recursive: true, force: true });
  }
});
