import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import {
  readyForReview,
  SESSION_CHANGES_CAPABILITY,
  type AgentOperation,
  type WorkspaceOperation,
} from "@concors/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createDaemonServer, type DaemonServer } from "../server.ts";
import { loadDaemonConfig } from "../config.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { TestAccountBackend } from "../agents/testing/account.ts";
import { gitRepo } from "./testing.ts";
import { SessionChangeTracker } from "./tracker.ts";

/** Change tracking end to end: a real daemon, the fixture agent, and a real Git checkout. */
let server: DaemonServer | undefined;
let state = "";
let directory = "";
const clients: DaemonConnection[] = [];
let snapshot: Promise<void> | undefined;
afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await server?.close();
  server = undefined;
  snapshot = undefined;
  vi.restoreAllMocks();
  for (const path of [state, directory]) if (path) rmSync(path, { recursive: true, force: true });
});

async function boot() {
  server = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "silent" }, {}), {
    workspacePath: join(state, "state.db"),
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (cwd, handler, id) => {
      const provider = new TestAgentProvider(handler, id);
      provider.cwd = cwd;
      provider.beforeShellFiles = async () => {
        expect(snapshot).toBeDefined();
        await snapshot;
      };
      return provider;
    },
  });
  const c = new DaemonConnection({
    endpoint: describeDaemonEndpoint(await server.listen()),
    client: { kind: "test", name: "changes", version: "0.0.0" },
  });
  clients.push(c);
  c.subscribeWorkspace(() => undefined);
  await c.connect();
  await expect.poll(() => c.workspace).not.toBeNull();
  return c;
}

async function chat(c: DaemonConnection, projectId: string) {
  const version = c.workspace!.projects.find((project) => project.id === projectId)!.version;
  const tabId = randomUUID(),
    paneId = randomUUID();
  const command = (operation: WorkspaceOperation) =>
    c.executeWorkspace({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: c.workspace!.epoch,
      operation,
    });
  await command({
    kind: "tab.create",
    projectId,
    tabId,
    paneId,
    expectedVersion: version,
    name: "Chat",
    profile: "chat",
  });
  const before = new Set(c.agents.map((agent) => agent.id));
  const result = await c.requestAgent(
    {
      kind: "start",
      epoch: c.workspace!.epoch,
      projectId,
      tabId,
      paneId,
      expectedVersion: c.workspace!.projects.find((project) => project.id === projectId)!.version,
    },
    randomUUID(),
  );
  expect(result.outcome.status).toBe("ok");
  await expect.poll(() => c.agents.find((agent) => !before.has(agent.id))?.status).toBe("idle");
  return c.agents.find((agent) => !before.has(agent.id))!.id;
}

const send = (c: DaemonConnection, sessionId: string, text: string) =>
  c.requestAgent({ kind: "send", sessionId, text } satisfies AgentOperation, randomUUID());
const agentOf = (c: DaemonConnection, id: string) => c.agents.find((agent) => agent.id === id);

it("tracks each chat's own files, commits them, and keeps the lists across a restart", async () => {
  const turnsEnded = new Map<string, Promise<void>>();
  const observe = SessionChangeTracker.prototype.observe;
  vi.spyOn(SessionChangeTracker.prototype, "observe").mockImplementation(function (
    this: SessionChangeTracker,
    prior,
    next,
  ) {
    const observed = observe.call(this, prior, next);
    if (next.status === "done") turnsEnded.set(next.id, observed);
    return observed;
  });
  const beforeTurn = SessionChangeTracker.prototype.beforeTurn;
  vi.spyOn(SessionChangeTracker.prototype, "beforeTurn").mockImplementation(function (
    this: SessionChangeTracker,
    agent,
  ) {
    return (snapshot = beforeTurn.call(this, agent));
  });
  state = mkdtempSync(join(tmpdir(), "concors-changes-state-"));
  directory = gitRepo();
  let c = await boot();
  expect(c.state.status === "ready" && c.state.daemon.capabilities).toContain(
    SESSION_CHANGES_CAPABILITY,
  );
  const projectId = randomUUID();
  await c.executeWorkspace({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: c.workspace!.epoch,
    operation: { kind: "project.add", projectId, name: "Site", directory },
  });
  const first = await chat(c, projectId);
  const second = await chat(c, projectId);

  await send(c, first, "edit-file src/header.ts");
  await expect.poll(() => agentOf(c, first)?.changes?.files).toBe(1);
  await expect.poll(() => agentOf(c, first)?.status).toBe("done");
  const firstEnded = turnsEnded.get(first);
  expect(firstEnded).toBeDefined();
  await firstEnded;
  expect(readyForReview(agentOf(c, first)!)).toBe(true);
  // A command's change is credited to the chat whose turn made it.
  await send(c, second, "shell-file app.ts");
  await expect.poll(() => agentOf(c, second)?.changes?.files).toBe(1);
  expect(agentOf(c, first)?.changes?.files).toBe(1);

  const listed = await c.requestChanges({ kind: "list", sessionId: first }, randomUUID());
  expect(listed.outcome).toMatchObject({
    status: "listed",
    changes: { files: [{ path: "src/header.ts", status: "added", added: 1 }] },
  });

  // Same file, two chats: both are told.
  await send(c, second, "edit-file src/header.ts");
  await expect.poll(() => agentOf(c, first)?.fileOverlaps?.[0]?.sessionId).toBe(second);
  expect(agentOf(c, second)?.fileOverlaps?.[0]?.sessionId).toBe(first);
  await expect.poll(() => agentOf(c, second)?.status).toBe("done");

  c.disconnect();
  await server!.close();
  c = await boot();
  expect(agentOf(c, first)?.changes?.files).toBe(1);
  expect(agentOf(c, second)?.changes?.files).toBe(2);

  const committed = await c.requestChanges(
    { kind: "commit", sessionId: second, paths: ["app.ts"], message: "Update the app" },
    randomUUID(),
  );
  expect(committed.outcome).toMatchObject({ status: "committed", files: 1 });
  await expect.poll(() => agentOf(c, second)?.changes?.files).toBe(1);
  expect(
    execFileSync("git", ["-C", directory, "log", "-1", "--format=%s"], { encoding: "utf8" }).trim(),
  ).toBe("Update the app");
  // A commit made outside Concors clears the file too, the next time Git is asked.
  writeFileSync(join(directory, "README.md"), "hi\n");
  execFileSync("git", ["-C", directory, "add", "src/header.ts"]);
  execFileSync("git", ["-C", directory, "commit", "-qm", "By hand"]);
  await c.requestChanges({ kind: "list", sessionId: first }, randomUUID());
  await expect.poll(() => agentOf(c, first)?.changes).toBeUndefined();
  await expect.poll(() => agentOf(c, second)?.changes).toBeUndefined();
  await expect.poll(() => agentOf(c, first)?.fileOverlaps).toBeUndefined();
});
