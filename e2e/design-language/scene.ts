import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../packages/daemon-client/src/index.ts";
import { delegationPrompt } from "../support/supervisor-fixture.ts";

/**
 * EXPLORATION ONLY (explore/design-language-v2, never merged). The scene every design language take
 * starts from, set up through the protocol as a person's Supervisor would leave it, so every look
 * is captured on the same content. Two workspaces under a fake home folder; the Supervisor has
 * handed out work, leaving:
 *
 * - Needs you: Game QA (a command to approve), Level select (a question) and Save system (a plan).
 * - Working: HUD polish (a turn held open, a second message queued).
 * - Done: Release editor and Changelog.
 *
 * The test agents' fixture prompts (`packages/daemon/src/agents/testing/provider.ts`) do the work:
 * the Supervisor's delegation, "Start a workspace chat named … in … for: …", a question, a plan.
 */
export const SCENE_HOME = "/tmp/concors-design-language-v2/home/dekid";

export async function seedScene(url: string) {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "design language scene", version: "0.0.0" },
  });
  const off = connection.subscribeWorkspace(() => undefined);
  try {
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    const workspace = () => {
      if (!connection.workspace) throw new Error("Scene workspace disconnected");
      return connection.workspace;
    };
    const command = async (
      operation: Parameters<typeof connection.executeWorkspace>[0]["operation"],
    ) => {
      const result = await connection.executeWorkspace({
        type: "workspace.command",
        commandId: crypto.randomUUID(),
        epoch: workspace().epoch,
        operation,
      });
      if (result.outcome.status !== "accepted") throw new Error(result.outcome.message);
      const revision = result.outcome.revision;
      await expect.poll(() => workspace().revision).toBeGreaterThanOrEqual(revision);
    };
    const addProject = async (name: string, slug: string) => {
      const projectId = crypto.randomUUID();
      const path = join(SCENE_HOME, "projects", slug);
      await mkdir(path, { recursive: true });
      await command({ kind: "project.add", projectId, name, directory: path });
      return projectId;
    };
    const start = async (projectId: string, tabId: string, paneId: string) => {
      const project =
        workspace().supervisor?.id === projectId
          ? workspace().supervisor
          : workspace().projects.find((p) => p.id === projectId);
      if (!project) throw new Error("No project for the scene's chat");
      const result = await connection.requestAgent(
        {
          kind: "start",
          provider: "codex",
          epoch: workspace().epoch,
          projectId,
          tabId,
          paneId,
          expectedVersion: project.version,
        },
        crypto.randomUUID(),
      );
      if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
      const agent = result.outcome.conversation.agent;
      if (!agent) throw new Error("Scene agent not started");
      await expect
        .poll(() => connection.agents.find((a) => a.id === agent.id)?.threadId)
        .toBeTruthy();
      return agent.id;
    };
    const worker = async (projectId: string, name: string) => {
      const tabId = crypto.randomUUID(),
        paneId = crypto.randomUUID();
      const project = workspace().projects.find((p) => p.id === projectId);
      if (!project) throw new Error("Scene project missing");
      await command({
        kind: "tab.create",
        projectId,
        expectedVersion: project.version,
        tabId,
        paneId,
        name,
        profile: "chat",
      });
      return start(projectId, tabId, paneId);
    };
    const statusOf = (name: string) =>
      connection.agents.find((agent) => agent.tabName === name || agent.name === name)?.status;
    const send = async (sessionId: string, text: string) => {
      const result = await connection.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      if (result.outcome.status !== "ok") throw new Error("Scene message not sent");
      await expect
        .poll(() => connection.agents.find((a) => a.id === sessionId)?.status, { timeout: 30_000 })
        .toBe("done");
    };

    const game = await addProject("Star Catcher", "star-catcher");
    const docs = await addProject("Release Notes", "release-notes");
    await worker(game, "Game QA");
    await worker(game, "HUD polish");
    await worker(docs, "Release editor");
    const opened = await connection.requestSupervisor({ kind: "open" }, crypto.randomUUID());
    if (opened.outcome.status !== "ok" || !opened.outcome.project)
      throw new Error("Supervisor did not open");
    const project = opened.outcome.project;
    const tab = project.tabs[0];
    const pane = tab?.nodes.find(
      (node): node is Extract<(typeof tab.nodes)[number], { kind: "pane" }> => node.kind === "pane",
    );
    if (!tab || !pane) throw new Error("Supervisor has no pane");
    const supervisor = pane.sessionId ?? (await start(project.id, tab.id, pane.id));

    await send(supervisor, delegationPrompt);
    await expect.poll(() => statusOf("Game QA"), { timeout: 30_000 }).toBe("needs_input");
    await expect.poll(() => statusOf("HUD polish"), { timeout: 30_000 }).toBe("working");
    await expect.poll(() => statusOf("Release editor"), { timeout: 30_000 }).toBe("done");
    for (const [name, where, task] of [
      ["Level select", "Star Catcher", "I have a question"],
      ["Save system", "Star Catcher", "primitive-plan"],
      ["Changelog", "Release Notes", "long-summary"],
    ] as const) {
      await send(supervisor, `Start a workspace chat named ${name} in ${where} for: ${task}`);
      await expect
        .poll(() => statusOf(name), { timeout: 30_000 })
        .toBe(task === "long-summary" ? "done" : "needs_input");
    }
    // As if the person had looked, so the Supervisor posts nothing new over the captures.
    const looked = await connection.requestSupervisor({ kind: "opened" }, crypto.randomUUID());
    if (looked.outcome.status !== "ok") throw new Error(looked.outcome.message);
    return { supervisor };
  } finally {
    off();
    connection.disconnect();
  }
}

/** Sends the Supervisor a message whose turn stays open: the running turn on its page. */
export async function holdSupervisorTurn(url: string, supervisor: string) {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "design language turn", version: "0.0.0" },
  });
  const off = connection.subscribeWorkspace(() => undefined);
  try {
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    const result = await connection.requestAgent(
      { kind: "send", sessionId: supervisor, text: "Watch the HUD review and hold for its result" },
      crypto.randomUUID(),
    );
    if (result.outcome.status !== "ok") throw new Error("Supervisor turn not sent");
    await expect
      .poll(() => connection.agents.find((a) => a.id === supervisor)?.status)
      .toBe("working");
  } finally {
    off();
    connection.disconnect();
  }
}
