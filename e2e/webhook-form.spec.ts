import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type { WorkspaceOperation } from "../packages/protocol/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { openSettingsPage } from "./support/settings-pages.ts";

test("a webhook's target lists every workspace's chats by the names the sidebar shows", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-webhook-form-"));
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "webhook form", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    const epoch = () => {
      if (!control.workspace) throw new Error("Workspace not loaded");
      return control.workspace.epoch;
    };
    const command = async (operation: WorkspaceOperation) => {
      const result = await control.executeWorkspace({
        type: "workspace.command",
        commandId: crypto.randomUUID(),
        epoch: epoch(),
        operation,
      });
      expect(result.outcome.status).toBe("accepted");
    };
    // Two workspaces; the chat sits in the second, its tab renamed as Tong renamed his.
    const first = crypto.randomUUID(),
      second = crypto.randomUUID(),
      tabId = crypto.randomUUID(),
      paneId = crypto.randomUUID();
    await mkdir(join(directory, "first"));
    await mkdir(join(directory, "second"));
    await command({
      kind: "project.add",
      projectId: first,
      name: "Webhook first",
      directory: join(directory, "first"),
    });
    await command({
      kind: "project.add",
      projectId: second,
      name: "Webhook second",
      directory: join(directory, "second"),
    });
    await command({
      kind: "tab.create",
      projectId: second,
      expectedVersion: 0,
      tabId,
      paneId,
      name: "Router V2",
      profile: "chat",
    });
    const started = await control.requestAgent(
      {
        kind: "start",
        provider: "codex",
        epoch: epoch(),
        projectId: second,
        tabId,
        paneId,
        expectedVersion: 1,
      },
      crypto.randomUUID(),
    );
    expect(started.outcome.status).toBe("ok");
    const chat = started.outcome.status === "ok" ? started.outcome.conversation.agent.id : "";
    await expect
      .poll(() => control.agents.find((agent) => agent.id === chat)?.tabName)
      .toBe("Router V2");

    await signedIn(page);
    await page.goto("/");
    await openSettingsPage(page, "Webhooks");
    await page.getByRole("button", { name: "New webhook" }).first().click();
    await page.getByRole("combobox", { name: "Target chat" }).click();
    // Its tab's name, with its workspace, though the workspace picker started on another.
    const option = page.getByRole("menuitemradio", { name: /^Router V2\s*Webhook second$/ });
    await expect(option).toBeVisible();
    await option.click();
    await expect(page.getByRole("combobox", { name: "Target chat" })).toContainText("Router V2");
    // A chat brings its workspace; only a new chat asks for one.
    await expect(page.getByRole("combobox", { name: "Workspace" })).toHaveCount(0);

    // A new chat's model is chosen from what its provider offers, not typed.
    await page.getByRole("combobox", { name: "Target chat" }).click();
    await page.getByRole("menuitemradio", { name: "Start an agent chat", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Model" })).toHaveCount(0);
    const model = page.getByRole("combobox", { name: "Model", exact: true });
    await expect(model).toContainText("Provider default");
    await model.click();
    await page.getByRole("menuitemradio", { name: "Fixture model", exact: true }).click();
    await expect(model).toContainText("Fixture model");
  } finally {
    off();
    control.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
