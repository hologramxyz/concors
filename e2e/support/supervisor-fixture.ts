import { expect } from "@playwright/test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../packages/daemon-client/src/index.ts";
import type { BotAppearance, LayoutNode } from "../../packages/protocol/src/index.ts";

export const delegationPrompt =
  "Check the game and the release notes. Tell me when anything needs my approval.";

/**
 * Two workspaces with three agents, and a started Supervisor. With `delegate`, Supervisor also
 * sends them work, leaving one waiting for approval, one working and one done. Without it, the
 * Supervisor conversation stays empty, as specs that share its daemon expect; `work` then gives
 * the agents the same work directly.
 */
export async function seedSupervisorWorkspaces(
  url: string,
  {
    delegate = true,
    work = false,
    bot,
  }: {
    delegate?: boolean;
    work?: boolean;
    /** A bot to make, which owns the chats: it sends the delegation, or is given them. */
    bot?: string;
  } = {},
) {
  const directory = await mkdtemp(join(tmpdir(), "concors-supervisor-fixture-"));
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "activity preview", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  let ids: { supervisor: string; tests: string; ui: string; notes: string };
  let made: { botId: string; botName: string } | undefined;
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace).not.toBeNull();
    const workspace = () => {
      if (!transport.workspace) throw new Error("Fixture workspace disconnected");
      return transport.workspace;
    };
    const command = async (
      operation: Parameters<typeof transport.executeWorkspace>[0]["operation"],
    ) => {
      const result = await transport.executeWorkspace({
        type: "workspace.command",
        commandId: crypto.randomUUID(),
        epoch: workspace().epoch,
        operation,
      });
      expect(result.outcome.status).toBe("accepted");
      if (result.outcome.status !== "accepted") throw new Error(result.outcome.message);
      const revision = result.outcome.revision;
      await expect.poll(() => workspace().revision).toBeGreaterThanOrEqual(revision);
    };
    const addProject = async (name: string, slug: string) => {
      const projectId = crypto.randomUUID();
      const path = join(directory, slug);
      await mkdir(path);
      await command({ kind: "project.add", projectId, name, directory: path });
      return projectId;
    };
    const start = async (projectId: string, tabId: string, paneId: string) => {
      const project =
        workspace().supervisor?.id === projectId
          ? workspace().supervisor
          : (workspace().bots?.find((p) => p.id === projectId) ??
            workspace().projects.find((p) => p.id === projectId));
      if (!project) throw new Error("No project for preview chat");
      const result = await transport.requestAgent(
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
      if (!agent) throw new Error("Preview agent not started");
      await expect
        .poll(() => transport.agents.find((a) => a.id === agent.id)?.threadId)
        .toBeTruthy();
      return agent.id;
    };
    const send = async (
      sessionId: string,
      text: string,
      status: "working" | "needs_input" | "done",
    ) => {
      const result = await transport.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(result.outcome.status).toBe("ok");
      await expect
        .poll(() => transport.agents.find((a) => a.id === sessionId)?.status)
        .toBe(status);
    };
    const startWorker = async (projectId: string, name: string) => {
      const tabId = crypto.randomUUID(),
        paneId = crypto.randomUUID();
      const project = workspace().projects.find((project) => project.id === projectId);
      if (!project) throw new Error("Fixture project missing");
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
    const game = await addProject("Star Catcher", "star-catcher");
    const docs = await addProject("Release Notes", "release-notes");
    const tests = await startWorker(game, "Game QA");
    const ui = await startWorker(game, "HUD polish");
    const notes = await startWorker(docs, "Release editor");
    const opened = await transport.requestSupervisor({ kind: "open" }, crypto.randomUUID());
    if (opened.outcome.status !== "ok" || !opened.outcome.project)
      throw new Error("Supervisor fixture did not open");
    const project = opened.outcome.project;
    const [tab] = project.tabs;
    const pane = tab?.nodes.find(
      (node): node is Extract<LayoutNode, { kind: "pane" }> => node.kind === "pane",
    );
    if (!tab || !pane) throw new Error("Supervisor fixture has no pane");
    // Specs share the daemon, so an earlier one may have started Supervisor already.
    let supervisor = pane.sessionId ?? (await start(project.id, tab.id, pane.id));
    if (bot) {
      const created = await transport.requestSupervisor(
        { kind: "create-bot", name: bot },
        crypto.randomUUID(),
      );
      if (created.outcome.status !== "ok" || !created.outcome.project)
        throw new Error("Fixture bot was not made");
      const botProject = created.outcome.project;
      await expect.poll(() => workspace().bots?.some((b) => b.id === botProject.id)).toBe(true);
      const botTab = botProject.tabs[0],
        botPane = botTab?.nodes[0];
      if (!botTab || !botPane) throw new Error("Fixture bot has no pane");
      supervisor = await start(botProject.id, botTab.id, botPane.id);
      made = { botId: botProject.id, botName: bot };
      if (!delegate) {
        const owned = await fetch(new URL("/e2e/own", url.replace(/^ws/, "http")), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: botProject.id, sessionIds: [tests, ui, notes] }),
        });
        expect(owned.ok).toBe(true);
      }
    }
    ids = { supervisor, tests, ui, notes };
    if (!delegate) {
      if (work) {
        await send(tests, "Please approve the test command", "needs_input");
        await send(ui, "Review the HUD and hold for feedback", "working");
        await send(notes, "Check the release notes", "done");
      }
      return Object.assign(cleanup(url, directory, ids), ids, {
        directory,
        botId: made?.botId ?? "",
        botName: made?.botName ?? "Supervisor",
      });
    }
    await send(supervisor, delegationPrompt, "done");
    await expect
      .poll(() => transport.agents.find((agent) => agent.id === tests)?.status)
      .toBe("needs_input");
    await expect
      .poll(() => transport.agents.find((agent) => agent.id === ui)?.status)
      .toBe("working");
    await expect
      .poll(() => transport.agents.find((agent) => agent.id === notes)?.status)
      .toBe("done");
    const activity = await transport.requestSupervisor({ kind: "status" }, crypto.randomUUID());
    if (activity.outcome.status !== "ok") throw new Error(activity.outcome.message);
    expect(activity.outcome.deliveries.map((item) => item.status)).toEqual(
      expect.arrayContaining(["queued", "needs_input", "working", "done"]),
    );
  } finally {
    off();
    transport.disconnect();
  }
  return Object.assign(cleanup(url, directory, ids), ids, {
    directory,
    botId: made?.botId ?? "",
    botName: made?.botName ?? "Supervisor",
  });
}

/**
 * Specs share one daemon, which runs at most eight agents at once. The fixture leaves its agents
 * waiting for approval or working on purpose, so a spec that only removed its folder left them
 * running: by a shard's later Supervisor specs the daemon was full, and new chats failed with
 * "Up to eight agents can run at once". Cleaning up stops and deletes the workers it started;
 * Supervisor's own conversation is shared between specs and stays.
 */
function cleanup(
  url: string,
  directory: string,
  ids: { tests: string; ui: string; notes: string },
) {
  return async () => {
    const transport = new DaemonConnection({
      endpoint: describeDaemonEndpoint(url),
      client: { kind: "test", name: "fixture cleanup", version: "0.0.0" },
    });
    const off = transport.subscribeWorkspace(() => undefined);
    try {
      await transport.connect();
      await expect.poll(() => transport.workspace).not.toBeNull();
      for (const sessionId of [ids.tests, ids.ui, ids.notes]) {
        const agent = transport.agents.find((item) => item.id === sessionId);
        if (agent?.turnId && ["starting", "working", "needs_input"].includes(agent.status))
          await transport.requestAgent(
            { kind: "interrupt", sessionId, turnId: agent.turnId },
            crypto.randomUUID(),
          );
        await transport.requestAgent({ kind: "delete", sessionId }, crypto.randomUUID());
      }
      // Stopped or gone: either way none of them holds one of the daemon's eight places.
      await expect
        .poll(() =>
          transport.agents
            .filter((agent) => [ids.tests, ids.ui, ids.notes].includes(agent.id))
            .filter((agent) => ["starting", "working", "needs_input"].includes(agent.status))
            .map((agent) => `${agent.name}: ${agent.status}`),
        )
        .toEqual([]);
    } finally {
      off();
      transport.disconnect();
      await rm(directory, { recursive: true, force: true });
    }
  };
}

/** Makes a bot with nothing to show yet, for specs about its own page, with a look if given. */
export async function makeBot(url: string, name: string, appearance?: BotAppearance) {
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "bot fixture", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace).not.toBeNull();
    const created = await transport.requestSupervisor(
      { kind: "create-bot", name, ...(appearance ? { appearance } : {}) },
      crypto.randomUUID(),
    );
    if (created.outcome.status !== "ok" || !created.outcome.project)
      throw new Error("Fixture bot was not made");
    return created.outcome.project.id;
  } finally {
    off();
    transport.disconnect();
  }
}

/**
 * Gives the bot named `name` a role, as another client could: the bot dialog sets none, but bots
 * made before it stopped, or by other clients, have one.
 */
export async function setBotRole(url: string, name: string, role: string) {
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "bot fixture", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace?.bots?.some((bot) => bot.name === name)).toBe(true);
    const bot = transport.workspace?.bots?.find((candidate) => candidate.name === name);
    if (!bot) throw new Error(`No bot named ${name}`);
    const updated = await transport.requestSupervisor(
      { kind: "update-bot", botId: bot.id, name, role },
      crypto.randomUUID(),
    );
    if (updated.outcome.status !== "ok") throw new Error("Fixture bot role was not set");
  } finally {
    off();
    transport.disconnect();
  }
}

/** Sends `text` to a chat, as another client could, and waits for the chat to reach `status`. */
export async function sendToChat(
  url: string,
  sessionId: string,
  text: string,
  status: "working" | "needs_input" | "done" | "failed",
) {
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "chat fixture", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace).not.toBeNull();
    const result = await transport.requestAgent(
      { kind: "send", sessionId, text },
      crypto.randomUUID(),
    );
    expect(result.outcome.status).toBe("ok");
    await expect
      .poll(() => transport.agents.find((agent) => agent.id === sessionId)?.status)
      .toBe(status);
  } finally {
    off();
    transport.disconnect();
  }
}

/** Deletes a bot, as another client could: the shared daemon keeps at most 16. */
export async function deleteBot(url: string, botId: string) {
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "bot fixture", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace).not.toBeNull();
    await transport.requestSupervisor({ kind: "delete-bot", botId }, crypto.randomUUID());
  } finally {
    off();
    transport.disconnect();
  }
}

/** Saves the original Supervisor's look, as another client could. */
export async function setSupervisorLook(url: string, appearance: BotAppearance) {
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "supervisor look fixture", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace).not.toBeNull();
    const saved = await transport.requestSupervisor(
      { kind: "update-supervisor", appearance },
      crypto.randomUUID(),
    );
    if (saved.outcome.status !== "ok") throw new Error("Fixture Supervisor look was not saved");
  } finally {
    off();
    transport.disconnect();
  }
}
