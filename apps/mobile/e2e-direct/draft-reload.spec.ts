import { test, expect } from "./fixtures";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import type { Page } from "@playwright/test";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";

test("unsent drafts survive a page reload, each in its own chat", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-mobile-draft-reload-"));
  const desktop = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "desktop", name: "draft-reload-acceptance", version: "0.1.0" },
  });
  const unsubscribe = desktop.subscribeWorkspace(() => undefined);
  const projectId = crypto.randomUUID();
  const execute = async (operation: WorkspaceOperation) => {
    const current = desktop.workspace;
    if (!current) throw new Error("Missing desktop project");
    const result = await desktop.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: current.epoch,
      operation,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  const addChat = async (name: string) => {
    const tabId = crypto.randomUUID(),
      paneId = crypto.randomUUID();
    const project = desktop.workspace?.projects.find((item) => item.id === projectId);
    if (!project) throw new Error("Missing project");
    await execute({
      kind: "tab.create",
      projectId,
      expectedVersion: project.version,
      tabId,
      paneId,
      name,
      profile: "chat",
    });
    return `${tabId}:${paneId}`;
  };
  const launch = async (target: Page) => {
    await target.goto("/?view=workspaces");
    await target.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    return target.frameLocator('iframe[title="Concors project"]');
  };
  try {
    await desktop.connect();
    await expect.poll(() => desktop.workspace).toBeTruthy();
    await execute({ kind: "project.add", projectId, name: "Draft reload", directory });
    const first = await addChat("First chat");
    const second = await addChat("Second chat");
    await execute({ kind: "selection.set", projectId, tabId: first.split(":")[0] ?? "" });

    let ui = await launch(page);
    const input = () => ui.getByRole("textbox", { name: "Message Codex" });
    const open = async (value: string) => {
      // By its row in the sidebar: a phone may have no tab strip to tap.
      const shell = ui.locator(".mobile-shell");
      if ((await shell.getAttribute("data-sidebar-open")) !== "true") {
        // Native chrome draws this button itself and hides the page's, which still answers a click.
        await ui.locator("#mobile-sidebar-toggle").dispatchEvent("click");
        await expect(shell).toHaveAttribute("data-sidebar-open", "true");
      }
      await ui.locator(`.mobile-sidebar [data-sidebar-tab-id="${value.split(":")[0]}"]`).click();
      // The strip still marks the current tab where a phone hides it.
      await expect(
        ui.locator('.mobile-tab-strip [data-pane-choice][aria-pressed="true"]'),
      ).toHaveAttribute("data-value", value);
      await chooseProvider(ui);
      await expect(input()).toBeEnabled();
    };
    await open(first);
    await input().fill("Draft for the first chat");
    await open(second);
    await expect(input()).toHaveValue("");
    await input().fill("Draft for the second chat");
    await page.screenshot({ path: test.info().outputPath("before-reload.png") });

    ui = await launch(page);
    await open(second);
    await page.screenshot({ path: test.info().outputPath("after-reload.png") });
    await expect(input()).toHaveValue("Draft for the second chat");
    await open(first);
    await expect(input()).toHaveValue("Draft for the first chat");
  } finally {
    unsubscribe();
    desktop.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
