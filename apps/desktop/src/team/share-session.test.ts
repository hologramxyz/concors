import { afterEach, expect, it, vi } from "vitest";
import type { DaemonConnection } from "@concors/daemon-client";
import type { WorkspaceCommand, WorkspaceTab } from "@concors/protocol";
import { seedAgentDraft } from "@/agents/draft";
import { draftStorageKey, readDraft } from "@/agents/draft-storage";
import { createShareSession, forkDraft } from "./share-session";

afterEach(() => vi.unstubAllGlobals());

const destination = { machineId: "local", projectId: "project", agent: "codex" };
function machine(capabilities: string[] = []) {
  const project = { id: destination.projectId, version: 1, tabs: [] as WorkspaceTab[] };
  const workspace = { machineId: "machine", epoch: "epoch", projects: [project] };
  const agent = { id: "fresh", provider: "codex", projectId: project.id };
  const requestAgent = vi.fn().mockImplementation(() => {
    const pane = project.tabs[0]?.nodes[0];
    if (pane?.kind === "pane") pane.sessionId = agent.id;
    return Promise.resolve({ outcome: { status: "ok", conversation: { agent } } });
  });
  const executeWorkspace = vi.fn(({ operation: op }: WorkspaceCommand) => {
    if (op.kind === "tab.create") {
      project.version++;
      project.tabs.push({
        id: op.tabId,
        root: op.paneId,
        name: op.name,
        nodes: [{ id: op.paneId, kind: "pane", profile: "chat", sessionId: null }],
      });
    }
    if (op.kind === "tab.close") project.tabs = project.tabs.filter((tab) => tab.id !== op.tabId);
    return Promise.resolve({ outcome: { status: "accepted" } });
  });
  const connection = {
    state: { status: "ready", daemon: { capabilities } },
    workspace,
    requestAgent,
    executeWorkspace,
  } as unknown as DaemonConnection;
  return { connection, agent, workspace, project, requestAgent, executeWorkspace };
}

it("starts one private chat with the selected agent and an editable, unsent draft", async () => {
  const { connection, agent, executeWorkspace, requestAgent, workspace } = machine();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const draft = forkDraft([{ role: "assistant", text: "Ready.\r\nReview first." }]);
  expect(draft).toContain("> Assistant\n> Ready.\n> Review first.");
  expect(await createShareSession(connection, destination, "Fork", draft)).toBe(agent);
  expect(executeWorkspace).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      epoch: "epoch",
      operation: expect.objectContaining({
        kind: "tab.create",
        expectedVersion: 1,
        profile: "chat",
      }),
    }),
  );
  expect(requestAgent).toHaveBeenCalledExactlyOnceWith(
    {
      kind: "start",
      projectId: destination.projectId,
      expectedVersion: 2,
      provider: "codex",
      epoch: "epoch",
      tabId: expect.any(String),
      paneId: expect.any(String),
    },
    expect.any(String),
  );
  expect(seedAgentDraft(connection, workspace.machineId, agent.id, "Replace")).toBe(false);
  expect(seedAgentDraft({}, workspace.machineId, agent.id, "Replace")).toBe(false);
  expect(readDraft(localStorage, draftStorageKey(workspace.machineId, agent.id))).toMatchObject({
    draft: { message: draft, queue: [], attachments: [] },
    attempt: null,
  });
  expect(readDraft(localStorage, draftStorageKey(destination.machineId, agent.id))).toBeNull();
});

it("rejects a changed machine, missing project or oversized draft before touching an agent", async () => {
  const { connection, workspace, executeWorkspace, requestAgent } = machine();
  await expect(
    createShareSession(connection, destination, "Thread", "x".repeat(16001)),
  ).rejects.toThrow("Shorten");
  await expect(
    createShareSession(connection, { ...destination, projectId: "missing" }, "Thread", "Ask"),
  ).rejects.toThrow("project");
  expect(executeWorkspace).not.toHaveBeenCalled();
  executeWorkspace.mockImplementationOnce(() => {
    workspace.epoch = "restarted";
    return Promise.resolve({ outcome: { status: "accepted" } });
  });
  await expect(createShareSession(connection, destination, "Thread", "Ask")).rejects.toThrow(
    "project",
  );
  expect(requestAgent).not.toHaveBeenCalled();
});

it("removes an empty tab after a rejected start but leaves an uncertain receipt alone", async () => {
  const { connection, project, requestAgent } = machine();
  requestAgent.mockResolvedValueOnce({
    outcome: { status: "error", message: "Agent unavailable" },
  });
  await expect(createShareSession(connection, destination, "Thread", "Ask")).rejects.toThrow(
    "unavailable",
  );
  expect(project.tabs).toHaveLength(0);
  requestAgent.mockRejectedValueOnce(new Error("Disconnected"));
  await expect(createShareSession(connection, destination, "Thread", "Ask")).rejects.toThrow(
    "Disconnected",
  );
  expect(project.tabs).toHaveLength(1);
});

it("marks omissions, keeps recent messages, and drops credentials and private references", () => {
  expect(forkDraft([])).toBe("");
  const long = forkDraft([
    { role: "user", text: "x".repeat(16000) },
    { role: "assistant", text: "Latest" },
  ]);
  expect(long).toContain("Earlier messages omitted");
  expect(long).toContain("> Latest");
  const oversized = forkDraft([{ role: "user", text: "👋".repeat(9000) }]);
  expect(oversized.length).toBeLessThanOrEqual(15000);
  expect(oversized).toContain("Start of message omitted");
  const draft = forkDraft([
    { role: "user", text: "token=private-value" },
    { role: "assistant", text: "concors://session/private-session" },
  ]);
  expect(draft).not.toContain("private");
  expect(draft).toContain("Sensitive message omitted");
});

it("opens the tab with its chat in one request where the machine supports it", async () => {
  const { connection, agent, executeWorkspace, requestAgent, project } = machine([
    "agent-start-new-tab",
  ]);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
  // The machine opens the tab already holding the chat; no window ever sees it empty.
  requestAgent.mockImplementationOnce(({ tabId, paneId, newTab }) => {
    project.tabs.push({
      id: tabId,
      root: paneId,
      name: newTab.name,
      nodes: [{ id: paneId, kind: "pane", profile: "chat", sessionId: agent.id }],
    });
    return Promise.resolve({ outcome: { status: "ok", conversation: { agent } } });
  });
  expect(await createShareSession(connection, destination, "Fork", "draft")).toBe(agent);
  expect(executeWorkspace).not.toHaveBeenCalled();
  expect(requestAgent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ kind: "start", expectedVersion: 1, newTab: { name: "Fork" } }),
    expect.any(String),
  );
});
