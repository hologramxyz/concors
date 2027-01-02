import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, readFile, readdir, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import {
  WS_PATH,
  type AgentInfo,
  type AgentItem,
  type AgentOperation,
  type AgentUpload,
  type DaemonMessage,
  type WorkspaceOperation,
} from "@concors/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createDaemonServer, type DaemonServer } from "../server.ts";
import { loadDaemonConfig } from "../config.ts";
import { McpAppHost } from "../mcp-apps/host.ts";
import { AgentManager, exhaustedReset } from "./manager.ts";
import { TestAgentProvider } from "./testing/provider.ts";
import { TestAccountBackend } from "./testing/account.ts";
import { ProviderRegistry } from "./providers/registry.ts";
import { TEMPORARY_FOLDERS, isProjectFolder } from "./native-sessions.ts";

// Every test here spawns a daemon plus a fake provider; Windows CI runners need well over the
// 5 s default before the first turn streams. vitest.config.ts allows for that, more on Windows.

let server: DaemonServer | undefined;
let directory = "";
const clients: DaemonConnection[] = [];
const providers: TestAgentProvider[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await server?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
  providers.length = 0;
  TestAgentProvider.steerAttachments = true;
  vi.restoreAllMocks();
});
async function boot(resumeError?: string) {
  server = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "silent" }, {}), {
    workspacePath: join(directory, "state.db"),
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (_cwd, handler, id) => {
      const provider = new TestAgentProvider(handler, id);
      provider.cwd = _cwd;
      if (resumeError) {
        provider.threadId = `fixture-thread-${providers.length}`;
        const request = provider.request.bind(provider);
        vi.spyOn(provider, "request").mockImplementation(async (method, params) => {
          if (method === "thread/resume") {
            provider.requests.push({ method, params });
            const threadId = (params as { threadId: string }).threadId;
            throw new Error(
              resumeError !== "missing"
                ? resumeError
                : id === "claude"
                  ? `Claude Code returned an error result: No conversation found with session ID: ${threadId}`
                  : `no rollout found for thread id ${threadId}`,
            );
          }
          return request(method, params);
        });
      }
      providers.push(provider);
      return provider;
    },
  });
  return server.listen();
}
async function open(url: string) {
  const c = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "chat", version: "0.0.0" },
  });
  clients.push(c);
  c.subscribeWorkspace(() => undefined);
  await c.connect();
  await expect.poll(() => c.workspace).not.toBeNull();
  return c;
}
async function action(c: DaemonConnection, op: AgentOperation, id = randomUUID()) {
  return c.requestAgent(op, id);
}
async function setup(resumeError?: string, botStart?: AgentInfo["botStart"]) {
  directory = await mkdtemp(join(tmpdir(), "concors-chat-"));
  const url = await boot(resumeError);
  const a = await open(url),
    b = await open(url);
  const projectId = randomUUID(),
    tabId = randomUUID(),
    paneId = randomUUID();
  const command = (operation: WorkspaceOperation) =>
    a.executeWorkspace({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: a.workspace!.epoch,
      operation,
    });
  await command({ kind: "project.add", projectId, name: "Chat", directory });
  await command({
    kind: "tab.create",
    projectId,
    tabId,
    paneId,
    expectedVersion: 0,
    name: "Chat",
    profile: "chat",
  });
  const requestId = randomUUID();
  const start: AgentOperation = {
    kind: "start",
    epoch: a.workspace!.epoch,
    projectId,
    tabId,
    paneId,
    expectedVersion: 1,
    ...(botStart ? { botStart } : {}),
  };
  const result = await action(a, start, requestId);
  expect(result.outcome.status).toBe("ok");
  await expect.poll(() => a.agents[0]?.status).toBe("idle");
  const id = a.agents[0]!.id;
  expect((await action(b, start, requestId)).outcome.status).toBe("ok");
  expect(providers).toHaveLength(1);
  return { a, b, id, url };
}
it("binds a host watch grant to one session and audience, including after a restart", async () => {
  const { a, b, id } = await setup();
  const target = {
    workspaceMachineId: a.workspace!.machineId,
    machineId: "local",
    projectId: a.agents[0]!.projectId,
    sessionId: id,
    hostId: "host",
    teamId: "studio",
    roomId: "design",
  };
  for (const key of ["projectId", "sessionId", "workspaceMachineId"]) {
    expect(
      (await a.requestWatch({ kind: "grant", target: { ...target, [key]: randomUUID() } })).kind,
    ).toBe("error");
  }
  const granted = await a.requestWatch({ kind: "grant", target });
  if (granted.kind !== "granted") throw new Error("Expected watch grant");
  const read = { kind: "snapshot" as const, grantId: granted.grantId, target };
  expect(await a.requestWatch(read)).toMatchObject({ kind: "snapshot", snapshot: { turns: [] } });
  for (const key of Object.keys(target)) {
    expect(
      (await a.requestWatch({ ...read, target: { ...target, [key]: randomUUID() } })).kind,
    ).toBe("error");
  }
  expect((await a.requestWatch({ ...read, grantId: randomUUID() })).kind).toBe("error");
  for (const text of ["First message", "API_KEY=example-credential"]) {
    expect((await action(a, { kind: "send", sessionId: id, text })).outcome.status).toBe("ok");
    await expect.poll(() => a.agents[0]?.status).toBe("done");
  }
  const watched = await b.requestWatch(read);
  if (watched.kind !== "snapshot") throw new Error("Expected snapshot");
  expect(watched.snapshot.turns).toEqual([
    { role: "user", text: "First message" },
    { role: "assistant", text: "Hello from Codex" },
    { role: "user", text: "[Sensitive message omitted]" },
    { role: "assistant", text: "Hello from Codex" },
  ]);
  expect(JSON.stringify(watched.snapshot)).not.toContain("credential");
  a.disconnect();
  b.disconnect();
  await server!.close();
  const next = await open(await boot());
  expect(await next.requestWatch(read)).toMatchObject({
    kind: "snapshot",
    snapshot: { turns: watched.snapshot.turns },
  });
  for (let n = 0; n < 2; n++)
    expect((await next.requestWatch({ kind: "revoke", grantId: read.grantId })).kind).toBe(
      "revoked",
    );
  expect((await next.requestWatch(read)).kind).toBe("error");
  expect((await action(next, { kind: "read", sessionId: id })).outcome.status).toBe("ok");
});

it("excludes machine details from a watch grant and fails closed on oversized history", async () => {
  const { a, id } = await setup();
  const target = {
    workspaceMachineId: a.workspace!.machineId,
    machineId: "local",
    projectId: a.agents[0]!.projectId,
    sessionId: id,
    hostId: "host",
    teamId: "studio",
    roomId: "design",
  };
  const db = new DatabaseSync(join(directory, "state.db"));
  try {
    const insert = db.prepare("INSERT INTO agent_items(session_id,item_id,item) VALUES (?,?,?)");
    const item = (fields: Record<string, unknown>) => {
      const itemId = randomUUID();
      insert.run(
        id,
        itemId,
        JSON.stringify({
          sessionId: id,
          id: itemId,
          position: 0,
          revision: 0,
          turnId: "turn",
          createdAt: new Date().toISOString(),
          title: "Hidden title",
          detail: "Hidden detail",
          kind: "assistant",
          status: "completed",
          text: "Hidden message",
          ...fields,
        }),
      );
    };
    item({ kind: "tool" });
    item({ kind: "system" });
    item({ presentation: { type: "thinking" } });
    item({ status: "running" });
    item({ text: "Visible", attachments: [{ name: "private.png", mime: "image/png" }] });
    const grant = await a.requestWatch({ kind: "grant", target });
    if (grant.kind !== "granted") throw new Error("Missing grant");
    const read = { kind: "snapshot" as const, grantId: grant.grantId, target };
    expect(await a.requestWatch(read)).toMatchObject({
      kind: "snapshot",
      snapshot: { turns: [{ role: "assistant", text: "Visible" }] },
    });
    item({
      kind: "tool",
      presentation: {
        type: "shell",
        command: "pnpm test --token=private",
        output: "private output",
        exitCode: 0,
      },
    });
    item({
      kind: "tool",
      presentation: {
        type: "files",
        fileOperation: "edit",
        files: [{ path: "/private/file.ts", diff: "private diff" }],
      },
    });
    item({ kind: "tool", presentation: { type: "thinking" } });
    item({
      kind: "tool",
      status: "running",
      presentation: { type: "mcp", input: "private input", mcpResult: { secret: true } },
    });
    item({ kind: "tool", presentation: { type: "shell", command: "SECRET=private command" } });
    const legacy = await a.requestWatch({ ...read, activity: true });
    if (legacy.kind !== "snapshot") throw new Error("Missing legacy messages");
    expect(legacy.snapshot.activity).toBeUndefined();
    const grantActivity = await a.requestWatch({ kind: "grant", target, activity: true });
    if (grantActivity.kind !== "granted") throw new Error("Missing grant");
    const recent = { ...read, grantId: grantActivity.grantId };
    const visible = await a.requestWatch({ ...recent, activity: true });
    if (visible.kind !== "snapshot") throw new Error("Missing shared activity");
    expect(visible.snapshot.activity).toEqual([
      { after: 0, kind: "tool", status: "completed" },
      { after: 1, kind: "shell", status: "completed", program: "pnpm", exitCode: 0 },
      { after: 1, kind: "edit", status: "completed", fileCount: 1 },
      { after: 1, kind: "mcp", status: "running" },
      { after: 1, kind: "shell", status: "completed" },
    ]);
    expect(JSON.stringify(visible.snapshot)).not.toMatch(/private|Hidden|SECRET/);
    const textOnly = await a.requestWatch(recent);
    if (textOnly.kind !== "snapshot") throw new Error("Missing messages");
    expect(textOnly.snapshot).toEqual({ ...legacy.snapshot, revision: textOnly.snapshot.revision });
    for (let i = 0; i < 68; i++) item({ text: "a".repeat(16000) });
    expect(await a.requestWatch(read)).toMatchObject({
      kind: "error",
      message: expect.stringContaining("too long"),
    });
    expect((await a.requestWatch({ kind: "grant", target })).kind).toBe("error");
  } finally {
    db.close();
  }
});

it("lets only the person a bot started a chat for share it, in any team or channel", async () => {
  const botStart = {
    roomId: randomUUID(),
    actionId: randomUUID(),
    botId: randomUUID(),
    teamId: randomUUID(),
    userId: "owner",
  };
  const { a, id } = await setup(undefined, botStart);
  const target = {
    workspaceMachineId: a.workspace!.machineId,
    machineId: "local",
    projectId: a.agents[0]!.projectId,
    sessionId: id,
    hostId: "owner",
    teamId: botStart.teamId,
    roomId: botStart.roomId,
  };
  expect(
    (await a.requestWatch({ kind: "grant", target: { ...target, hostId: randomUUID() } })).kind,
  ).toBe("error");
  // It is the owner's chat: they share it like one they started themselves.
  for (const key of ["teamId", "roomId"]) {
    expect(
      (await a.requestWatch({ kind: "grant", target: { ...target, [key]: randomUUID() } })).kind,
    ).toBe("granted");
  }
  expect((await a.requestWatch({ kind: "grant", target })).kind).toBe("granted");
});

it("keeps optional bot provenance on the same session after a daemon restart", async () => {
  const botStart = {
    roomId: randomUUID(),
    actionId: randomUUID(),
    botId: randomUUID(),
    teamId: randomUUID(),
    userId: "requester",
  };
  const { a, b, id } = await setup(undefined, botStart);
  await expect.poll(() => b.agents.find((agent) => agent.id === id)?.botStart).toEqual(botStart);
  a.disconnect();
  b.disconnect();
  await server!.close();
  const next = await open(await boot());
  await expect.poll(() => next.agents.find((agent) => agent.id === id)?.botStart).toEqual(botStart);
});
it("replays a card result without repeating the action, even after losing the socket", async () => {
  const { a, b, id } = await setup();
  const response = { content: [{ type: "text", text: "incremented" }] };
  let complete!: (result: typeof response) => void;
  const pending = new Promise<typeof response>((resolve) => {
    complete = resolve;
  });
  const call = vi.spyOn(McpAppHost.prototype, "call").mockReturnValue(pending);
  const op = {
    kind: "mcp-app-call",
    sessionId: id,
    server: "fixture",
    tool: "increment",
    arguments: { count: 1 },
  } as const;
  const requestId = randomUUID();
  const first = action(a, op, requestId);
  await expect.poll(() => call.mock.calls.length).toBe(1);
  const replay = action(b, op, requestId);
  // A subsequent read on the same socket ensures the duplicate has reached the daemon.
  await action(b, { kind: "read", sessionId: id });
  complete(response);
  for (const result of await Promise.all([first, replay])) {
    expect(result.outcome).toMatchObject({ status: "ok", mcpAppResult: response });
  }
  expect((await action(a, op, requestId)).outcome).toMatchObject({
    status: "ok",
    mcpAppResult: response,
  });
  expect((await action(b, { ...op, arguments: { count: 2 } }, requestId)).outcome).toMatchObject({
    status: "error",
    message: expect.stringContaining("different parameters"),
  });
  a.disconnect();
  b.disconnect();
  await server!.close();
  const fresh = await open(await boot());
  expect((await action(fresh, op, requestId)).outcome).toMatchObject({
    status: "error",
    message: expect.stringContaining("already submitted"),
  });
  expect(call).toHaveBeenCalledTimes(1);
});

it("returns the original card error on retry", async () => {
  const { a, id } = await setup();
  const call = vi
    .spyOn(McpAppHost.prototype, "call")
    .mockRejectedValue(new Error("Card went offline"));
  const requestId = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await action(
      a,
      { kind: "mcp-app-call", sessionId: id, server: "fixture", tool: "increment", arguments: {} },
      requestId,
    );
    expect(result.outcome).toMatchObject({ status: "error", message: "Card went offline" });
  }
  expect(call).toHaveBeenCalledTimes(1);
});

it("reloads a chat's MCP servers by restarting its agent, keeping the conversation", async () => {
  const { a, id } = await setup();
  expect((await action(a, { kind: "send", sessionId: id, text: "hello" })).outcome.status).toBe(
    "ok",
  );
  await expect.poll(() => a.agents.find((agent) => agent.id === id)?.status).toBe("done");
  const threadId = a.agents.find((agent) => agent.id === id)?.threadId;
  const names = (outcome: { servers?: { name: string }[] }) =>
    outcome.servers?.map((server) => server.name);
  // A server added with the CLI's own command while the chat runs: its agent does not see it.
  TestAgentProvider.addedMcpServers = ["paper"];
  try {
    const before = (await action(a, { kind: "mcp-status", sessionId: id })).outcome;
    expect(names(before as { servers?: { name: string }[] })).not.toContain("paper");
    const reloaded = await action(a, { kind: "mcp-reload", sessionId: id });
    expect(reloaded.outcome.status).toBe("ok");
    expect(names(reloaded.outcome as { servers?: { name: string }[] })).toContain("paper");
    // A fresh agent, resuming the same conversation rather than starting another.
    expect(providers).toHaveLength(2);
    expect(providers[0]!.closed).toBe(true);
    expect(providers[1]!.requests.find((r) => r.method === "thread/resume")?.params).toMatchObject({
      threadId,
    });
    const read = await action(a, { kind: "read", sessionId: id });
    if (read.outcome.status !== "ok") throw new Error(read.outcome.message);
    expect(read.outcome.conversation.items.some((item) => item.text === "hello")).toBe(true);
  } finally {
    TestAgentProvider.addedMcpServers = [];
  }
});

it("does not reload a chat's servers while it is working", async () => {
  const { a, id } = await setup();
  expect(
    (await action(a, { kind: "send", sessionId: id, text: "Please approve the test command" }))
      .outcome.status,
  ).toBe("ok");
  await expect.poll(() => a.agents.find((agent) => agent.id === id)?.status).toBe("needs_input");
  const refused = await action(a, { kind: "mcp-reload", sessionId: id });
  expect(refused.outcome).toMatchObject({
    status: "error",
    message: expect.stringMatching(/finish/),
  });
  expect(providers).toHaveLength(1);
});

it("starting a chat in its pane leaves a layout edit made from the snapshot before it valid", async () => {
  const { a } = await setup();
  const project = a.workspace!.projects[0]!;
  // The chat was started at version 1, which the tab was created at; closing the tab from there
  // must not fail as changed on another client.
  const result = await a.executeWorkspace({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: a.workspace!.epoch,
    operation: {
      kind: "tab.close",
      projectId: project.id,
      expectedVersion: 1,
      tabId: project.tabs[0]!.id,
    },
  });
  expect(result.outcome).toMatchObject({ status: "accepted" });
});
it("pages saved chat history in both directions without skipping byte-limited messages", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold history" });
  const provider = providers[0]!;
  for (let index = 0; index < 120; index++)
    provider.emit("item/completed", {
      item: { id: `history-${index}`, type: "agentMessage", text: `${index}: ${"x".repeat(8000)}` },
    });
  const read = async (cursor: { before?: number; after?: number } = {}) => {
    const result = await action(a, { kind: "read", sessionId: id, ...cursor });
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome.conversation;
  };
  let page = await read();
  expect(page.hasNewer).toBe(false);
  expect(page.items.length).toBeLessThan(80);
  let all = page.items;
  while (page.hasMore) {
    page = await read({ before: page.items[0]!.position });
    expect(page.items.length).toBeGreaterThan(0);
    all = [...page.items, ...all];
  }
  expect(all).toHaveLength(122);
  expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
  const forward = [...page.items];
  while (page.hasNewer) {
    page = await read({ after: page.items.at(-1)!.position });
    expect(page.items.length).toBeGreaterThan(0);
    forward.push(...page.items);
  }
  expect(forward).toEqual(all);
  expect((await read({ before: 0 })).items).toEqual([]);
  expect((await read({ after: all.at(-1)!.position })).items).toEqual([]);
});
it("streams one shared turn, reconnects without replay, persists history and resumes after restart", async () => {
  const { a, b, id, url } = await setup();
  const requestId = randomUUID();
  const op: AgentOperation = { kind: "send", sessionId: id, text: "hold the stream" };
  expect((await action(a, op, requestId)).outcome.status).toBe("ok");
  await expect.poll(() => b.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const turn = b.agents[0]!.turnId!;
  const count = TestAgentProvider.turns;
  await action(b, op, requestId);
  expect(TestAgentProvider.turns).toBe(count);
  expect((await action(b, { ...op, text: "different" }, requestId)).outcome.status).toBe("error");
  expect(
    (await action(b, { kind: "send", sessionId: id, text: "concurrent" })).outcome.status,
  ).toBe("error");
  b.disconnect();
  const c = await open(url);
  const result = await action(c, { kind: "read", sessionId: id });
  expect(result.outcome.status).toBe("ok");
  if (result.outcome.status === "ok")
    expect(result.outcome.conversation.items.map((i) => i.text)).toEqual([
      "hold the stream",
      "Hello from ",
    ]);
  await action(c, { kind: "interrupt", sessionId: id, turnId: turn });
  await expect.poll(() => a.agents[0]?.status).toBe("interrupted");
  a.disconnect();
  c.disconnect();
  await server!.close();
  const next = await open(await boot());
  expect(next.agents[0]?.id).toBe(id);
  expect((await action(next, { kind: "read", sessionId: id })).outcome.status).toBe("ok");
  await action(next, { kind: "send", sessionId: id, text: "hello" });
  await expect.poll(() => next.agents[0]?.status).toBe("done");
  expect(providers).toHaveLength(2);
  expect(TestAgentProvider.turns).toBe(count + 1);
});
it("keeps a chat's chosen permission mode when its CLI starts again", async () => {
  // Claude starts every session in Always ask, and agy in its own saved mode; reopening Concors
  // started a new CLI, whose report replaced the mode the chat had been set to.
  const { a, id } = await setup();
  const modes = [
    { id: "default", label: "Always ask" },
    { id: "acceptEdits", label: "Accept edits" },
  ];
  const report = async (currentMode: string) => {
    const provider = providers.at(-1)!;
    const controls = (await provider.request("session/controls")) as Record<string, unknown>;
    provider.emit("session/controls/updated", { controls: { ...controls, modes, currentMode } });
  };
  await report("default");
  // With nothing chosen yet, the mode a new chat starts in is its mode.
  await expect.poll(() => a.agents[0]?.settings?.nativeMode).toBe("default");
  const configured = await action(a, {
    kind: "configure",
    sessionId: id,
    expectedRevision: a.agents[0]!.revision,
    settings: { ...a.agents[0]!.settings!, nativeMode: "acceptEdits" },
  });
  expect(configured.outcome.status).toBe("ok");
  a.disconnect();
  await server!.close();
  const next = await open(await boot());
  expect((await action(next, { kind: "read", sessionId: id })).outcome.status).toBe("ok");
  await expect.poll(() => providers.length).toBe(2);
  await report("default");
  await expect.poll(() => next.agents[0]?.controls?.currentMode).toBe("default");
  expect(next.agents[0]?.settings?.nativeMode).toBe("acceptEdits");
  // A change the agent makes itself, such as leaving Plan once a plan is approved, still counts.
  await report("acceptEdits");
  await report("default");
  await expect.poll(() => next.agents[0]?.settings?.nativeMode).toBe("default");
});
it("persists each interleaved delta with a stable position and a new revision", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the stream" });
  await expect.poll(() => b.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const provider = providers[0]!;
  const ids = ["streamed-message", "streamed-command"];
  const received: AgentItem[] = [];
  b.onAgent((event) => {
    if (event.type === "agent.item" && ids.includes(event.item.id)) received.push(event.item);
  });

  provider.emit("item/agentMessage/delta", { itemId: ids[0], delta: "first" });
  await expect.poll(() => received.length).toBe(1);
  const first = received[0]!;
  expect(first).toMatchObject({ text: "first", revision: 0, status: "running" });
  expect(first.position).toBeGreaterThan(0);

  provider.emit("item/commandExecution/outputDelta", { itemId: ids[1], delta: "stdout" });
  provider.emit("item/agentMessage/delta", { itemId: ids[0], delta: " repeated" });
  provider.emit("item/agentMessage/delta", { itemId: ids[0], delta: " repeated" });
  provider.emit("item/commandExecution/outputDelta", { itemId: ids[1], delta: "x".repeat(16000) });
  await expect.poll(() => received.length).toBe(5);
  const [, command, second, third, output] = received;
  expect(second).toEqual({ ...first, text: "first repeated", revision: 1 });
  expect(third).toEqual({ ...first, text: "first repeated repeated", revision: 2 });
  expect(command).toMatchObject({ detail: "stdout", revision: 0 });
  expect(command!.position).toBeGreaterThan(first.position);
  expect(output).toEqual({
    ...command,
    detail: "stdout" + "x".repeat(15994) + "\n[Display truncated]",
    revision: 1,
  });
  a.disconnect();
  b.disconnect();
  await server!.close();
  const reconnected = await open(await boot());
  const { outcome } = await action(reconnected, { kind: "read", sessionId: id });
  expect(outcome.status).toBe("ok");
  if (outcome.status !== "ok") throw new Error(outcome.message);
  expect(outcome.conversation.items.filter((item) => ids.includes(item.id))).toEqual([
    third,
    output,
  ]);
});

it("answers approvals once across clients, tracks input/failure and ignores late completion", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "approve command" });
  await expect.poll(() => b.agents[0]?.status).toBe("needs_input");
  const approval = b.agents[0]!.pending[0]!;
  expect(
    (
      await action(b, {
        kind: "respond",
        sessionId: id,
        pendingId: approval.id,
        decision: "decline",
        surface: "bot",
      })
    ).outcome.status,
  ).toBe("ok");
  // Every client learns what the answer was and where it was given, not only that it went.
  await expect
    .poll(() => a.agents[0]?.answered)
    .toMatchObject([{ id: approval.id, decision: "decline", surface: "bot" }]);
  expect(
    (
      await action(a, {
        kind: "respond",
        sessionId: id,
        pendingId: approval.id,
        decision: "accept",
      })
    ).outcome.status,
  ).toBe("error");
  expect(b.agents[0]?.answered).toHaveLength(1);
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const old = a.agents[0]!.turnId!;
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  await expect.poll(() => a.agents[0]?.turnId).not.toBe(old);
  providers[0]!.finish("completed", old);
  expect((await action(b, { kind: "read", sessionId: id })).outcome).toMatchObject({
    status: "ok",
    conversation: { agent: { status: "working" } },
  });
  await action(a, { kind: "interrupt", sessionId: id, turnId: a.agents[0]!.turnId! });
  await action(a, { kind: "send", sessionId: id, text: "question" });
  await expect.poll(() => b.agents[0]?.status).toBe("needs_input");
  await action(b, {
    kind: "respond",
    sessionId: id,
    pendingId: b.agents[0]!.pending[0]!.id,
    answers: { color: ["Blue"] },
  });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  await action(a, { kind: "send", sessionId: id, text: "fail" });
  await expect.poll(() => b.agents[0]?.status).toBe("failed");
  expect(b.agents[0]?.error).toBe("Fixture failure");
});
it("marks a crashed active turn interrupted and never replays a durable prompt receipt", async () => {
  const { a, id } = await setup();
  const requestId = randomUUID();
  const op: AgentOperation = { kind: "send", sessionId: id, text: "hold" };
  await action(a, op, requestId);
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const count = TestAgentProvider.turns;
  a.disconnect();
  await server!.close();
  const b = await open(await boot());
  expect(b.agents[0]?.status).toBe("interrupted");
  expect((await action(b, op, requestId)).outcome.status).toBe("ok");
  expect(TestAgentProvider.turns).toBe(count);
  expect(b.agents[0]?.pending).toEqual([]);
});

it("cancels the turn from an approval, settles other requests, and ignores late output", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "approve command" });
  await expect.poll(() => a.agents[0]?.pending.length).toBe(1);
  const pending = a.agents[0]!.pending[0]!;
  const provider = providers[0]!;
  const other = provider
    .onRequest(
      "item/commandExecution/requestApproval",
      {
        threadId: provider.threadId,
        turnId: pending.turnId,
        command: "second command",
      },
      "second-approval",
    )
    .catch((error: Error) => error.message);
  await expect.poll(() => b.agents[0]?.pending.length).toBe(2);
  expect(
    (await action(a, { kind: "respond", sessionId: id, pendingId: pending.id, decision: "cancel" }))
      .outcome.status,
  ).toBe("ok");
  await expect.poll(() => b.agents[0]?.status).toBe("interrupted");
  expect(await other).toBe("Turn ended");
  expect(provider.requests.some((r) => r.method === "turn/interrupt")).toBe(true);
  provider.emit("item/completed", {
    item: { id: "late-output", type: "agentMessage", text: "Should not appear" },
  });
  provider.finish();
  const result = await action(b, { kind: "read", sessionId: id });
  expect(result.outcome).toMatchObject({
    status: "ok",
    conversation: { agent: { status: "interrupted", pending: [] } },
  });
  if (result.outcome.status === "ok")
    expect(result.outcome.conversation.items.some((i) => i.id === "late-output")).toBe(false);
  await action(a, { kind: "send", sessionId: id, text: "next message" });
  await expect.poll(() => b.agents[0]?.status).toBe("done");
});

it("syncs attention acknowledgements, rejects stale reads, and preserves unread state across restart", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  providers[0]!.finish();
  await expect.poll(() => b.agents[0]?.attention?.kind).toBe("done");
  const first = b.agents[0]!.attention!;
  expect(first.seen).toBe(false);
  providers[0]!.finish();
  await action(b, { kind: "read", sessionId: id });
  expect(b.agents[0]!.attention!.id).toBe(first.id);
  const finishedAt = a.agents[0]!.updatedAt;
  await action(b, { kind: "seen", sessionId: id, attentionId: first.id });
  await expect.poll(() => a.agents[0]?.attention?.seen).toBe(true);
  expect(a.agents[0]!.updatedAt).toBe(finishedAt);

  await action(a, { kind: "send", sessionId: id, text: "hold again" });
  await expect.poll(() => b.agents[0]?.attention).toBeNull();
  providers[0]!.finish();
  await expect.poll(() => b.agents[0]?.attention?.kind).toBe("done");
  const second = b.agents[0]!.attention!;
  expect(second.id).not.toBe(first.id);
  await action(b, { kind: "seen", sessionId: id, attentionId: first.id });
  expect(b.agents[0]!.attention!.seen).toBe(false);
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  expect(c.agents[0]!.attention).toEqual(second);
});

it("creates separate attention for input and completion and clears it when answering", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "question" });
  await expect.poll(() => b.agents[0]?.attention?.kind).toBe("needs_input");
  const input = b.agents[0]!.attention!;
  await action(b, { kind: "seen", sessionId: id, attentionId: input.id });
  await expect.poll(() => a.agents[0]?.attention?.seen).toBe(true);
  await action(a, {
    kind: "respond",
    sessionId: id,
    pendingId: a.agents[0]!.pending[0]!.id,
    answers: { color: ["Blue"] },
  });
  await expect.poll(() => b.agents[0]?.attention?.kind).toBe("done");
  expect(b.agents[0]!.attention!.id).not.toBe(input.id);
  expect(b.agents[0]!.attention!.seen).toBe(false);
});

it("syncs model and permission choices, rejects stale edits, and forwards uploads to the provider", async () => {
  const { a, b, id } = await setup();
  expect(a.agents[0]!.models?.[0]?.id).toBe("fixture");
  const settings = { model: "fixture", effort: "high" as const, mode: "auto-review" as const };
  const revision = a.agents[0]!.revision;
  expect(
    (await action(a, { kind: "configure", sessionId: id, settings, expectedRevision: revision }))
      .outcome.status,
  ).toBe("ok");
  await expect.poll(() => b.agents[0]?.settings).toEqual(settings);
  expect(
    (
      await action(b, {
        kind: "configure",
        sessionId: id,
        settings: { ...settings, mode: "full-access" },
        expectedRevision: revision,
      })
    ).outcome.status,
  ).toBe("error");
  const attachment = {
    name: "../../note.txt",
    mime: "text/plain",
    data: Buffer.from("attached content").toString("base64"),
  };
  const requestId = randomUUID();
  await action(
    a,
    { kind: "send", sessionId: id, text: "hold", attachments: [attachment] },
    requestId,
  );
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(1);
  const params = providers[0]!.requests.find((r) => r.method === "turn/start")!.params as {
    input: { type: string; text: string }[];
  };
  expect(params).toMatchObject({
    model: "fixture",
    effort: "high",
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
    sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
  });
  const path = params.input[1]!.text.split("Its file on this machine is: ")[1]!;
  expect(path.startsWith(join(directory, "attachments", id))).toBe(true);
  expect(await readFile(path, "utf8")).toBe("attached content");
  await action(
    b,
    { kind: "send", sessionId: id, text: "hold", attachments: [attachment] },
    requestId,
  );
  expect(providers[0]!.requests.filter((r) => r.method === "turn/start")).toHaveLength(1);
  expect(
    (
      await action(a, {
        kind: "configure",
        sessionId: id,
        settings: { ...settings, mode: "full-access" },
        expectedRevision: a.agents[0]!.revision,
      })
    ).outcome.status,
  ).toBe("ok");
  expect(params).toMatchObject({
    approvalsReviewer: "auto_review",
    sandboxPolicy: { type: "workspaceWrite" },
  });
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  await action(a, {
    kind: "configure",
    sessionId: id,
    settings: { ...settings, mode: "full-access" },
    expectedRevision: a.agents[0]!.revision,
  });
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(2);
  expect(providers[0]!.requests.filter((r) => r.method === "turn/start")[1]!.params).toMatchObject({
    approvalPolicy: "never",
    approvalsReviewer: "user",
    sandboxPolicy: { type: "dangerFullAccess" },
  });
});

it("streams structured plans, thinking summaries, child activity and context usage", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const provider = providers[0]!;
  provider.emit("turn/plan/updated", {
    plan: [
      { step: "Inspect", status: "completed" },
      { step: "Implement", status: "inProgress" },
    ],
  });
  provider.emit("item/started", {
    item: {
      id: "reasoning",
      type: "reasoning",
      summary: ["Reviewing the files"],
      content: ["not for display"],
    },
  });
  provider.emit("item/started", {
    item: {
      id: "children",
      type: "collabAgentToolCall",
      tool: "spawnAgent",
      receiverThreadIds: ["child"],
      agentsStates: { child: { status: "running", message: null } },
      prompt: "Inspect tests",
    },
  });
  provider.emit("item/started", {
    threadId: "child",
    item: { id: "child-ls", type: "commandExecution", command: "ls tests", status: "inProgress" },
  });
  provider.emit("item/completed", {
    threadId: "child",
    item: { id: "child-ls", type: "commandExecution", command: "ls tests", status: "completed" },
  });
  provider.emit("turn/completed", {
    threadId: "child",
    turn: { id: "child-turn", status: "completed", items: [], error: null },
  });
  provider.emit("thread/tokenUsage/updated", {
    tokenUsage: {
      last: { totalTokens: 1234 },
      total: { totalTokens: 4567 },
      modelContextWindow: 128000,
    },
  });
  await expect.poll(() => b.agents[0]?.context?.used).toBe(1234);
  const result = await action(b, { kind: "read", sessionId: id });
  expect(result.outcome.status).toBe("ok");
  if (result.outcome.status !== "ok") return;
  expect(
    result.outcome.conversation.items.find((i) => i.id === "children")?.presentation?.children?.[0]
      ?.status,
  ).toBe("completed");
  // The child's own tool calls are steps on the row that started it, not items of their own.
  expect(
    result.outcome.conversation.items.find((i) => i.id === "children")?.presentation?.activity,
  ).toEqual([
    {
      id: "child-ls",
      title: expect.any(String),
      text: "ls tests",
      status: "completed",
      childId: "child",
    },
  ]);
  expect(result.outcome.conversation.items.some((i) => i.id === "child-ls")).toBe(false);
  expect(result.outcome.conversation.items.find((i) => i.id === "reasoning")?.text).toBe(
    "Reviewing the files",
  );
  expect(JSON.stringify(result.outcome.conversation.items)).not.toContain("not for display");
  expect(
    result.outcome.conversation.items.find((i) => i.kind === "plan")?.presentation?.steps?.[1]
      ?.status,
  ).toBe("inProgress");
  expect(a.agents[0]?.status).toBe("working");
});

it("shares native plan and speed controls, resets plan mode, and rejects unavailable tiers", async () => {
  const { a, b, id } = await setup();
  expect(a.agents[0]?.supportsPlan).toBe(true);
  const settings = {
    model: "fixture",
    effort: "high",
    mode: "auto-review" as const,
    planMode: true,
    serviceTier: "fast",
  };
  expect(
    (
      await action(a, {
        kind: "configure",
        sessionId: id,
        settings,
        expectedRevision: a.agents[0]!.revision,
      })
    ).outcome.status,
  ).toBe("ok");
  await expect.poll(() => b.agents[0]?.settings?.planMode).toBe(true);
  await action(b, { kind: "send", sessionId: id, text: "hold planning" });
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(1);
  expect(providers[0]!.requests.find((r) => r.method === "turn/start")?.params).toMatchObject({
    serviceTier: "fast",
    sandboxPolicy: { type: "readOnly" },
    collaborationMode: { mode: "plan", settings: { model: "fixture", reasoning_effort: "high" } },
  });
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect(
    (
      await action(a, {
        kind: "configure",
        sessionId: id,
        settings: { ...settings, serviceTier: "not-available" },
        expectedRevision: a.agents[0]!.revision,
      })
    ).outcome.status,
  ).toBe("error");
  expect(
    (
      await action(a, {
        kind: "configure",
        sessionId: id,
        settings: { ...settings, planMode: false, serviceTier: null },
        expectedRevision: a.agents[0]!.revision,
      })
    ).outcome.status,
  ).toBe("ok");
  await action(a, { kind: "send", sessionId: id, text: "hold implementation" });
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(2);
  expect(providers[0]!.requests.filter((r) => r.method === "turn/start")[1]?.params).toMatchObject({
    serviceTier: null,
    sandboxPolicy: { type: "workspaceWrite" },
    collaborationMode: { mode: "default" },
  });
});

it("switches a bound Agent pane to a terminal without stopping the shared agent", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  await expect.poll(() => a.agents[0]?.status).toBe("working");
  const project = a.workspace!.projects[0]!,
    tab = project.tabs[0]!,
    pane = tab.nodes.find((n) => n.kind === "pane")!;
  await a.executeWorkspace({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: a.workspace!.epoch,
    operation: {
      kind: "pane.configure",
      projectId: project.id,
      tabId: tab.id,
      paneId: pane.id,
      expectedVersion: project.version,
      profile: "shell",
    },
  });
  await expect
    .poll(() => b.workspace!.projects[0]!.tabs[0]!.nodes[0])
    .toMatchObject({ profile: "shell", sessionId: null });
  expect(b.agents[0]?.status).toBe("working");
  expect(providers[0]?.closed).toBe(false);
  expect((await action(b, { kind: "read", sessionId: id })).outcome.status).toBe("ok");
});

it("delivers durable follow-ups after every client disconnects and deduplicates enqueue retries", async () => {
  const { a, b, id, url } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold this turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const requestId = randomUUID();
  const queued: AgentOperation = {
    kind: "queue-add",
    sessionId: id,
    text: "continue after disconnect",
  };
  expect((await action(a, queued, requestId)).outcome.status).toBe("ok");
  expect((await action(b, queued, requestId)).outcome.status).toBe("ok");
  expect(a.agents[0]?.queue).toHaveLength(1);
  a.disconnect();
  b.disconnect();
  providers[0]!.finish();
  await expect
    .poll(() => providers[0]?.requests.filter((r) => r.method === "turn/start").length)
    .toBe(2);
  const c = await open(url);
  await expect.poll(() => c.agents[0]?.status).toBe("done");
  expect(c.agents[0]?.queue).toHaveLength(0);
  const result = await action(c, { kind: "read", sessionId: id });
  if (result.outcome.status === "ok")
    expect(
      result.outcome.conversation.items.filter((i) => i.kind === "user").map((i) => i.text),
    ).toEqual(["hold this turn", "continue after disconnect"]);
});

it("pauses queued work across an interrupted daemon restart until explicitly resumed", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold before restart" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const requestId = randomUUID(),
    queued: AgentOperation = { kind: "queue-add", sessionId: id, text: "after restart" };
  await action(a, queued, requestId);
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  expect(c.agents[0]).toMatchObject({ status: "interrupted", queuePaused: true });
  expect(c.agents[0]?.queue).toHaveLength(1);
  expect((await action(c, queued, requestId)).outcome.status).toBe("ok");
  expect(c.agents[0]?.queue).toHaveLength(1);
  await action(c, { kind: "queue-pause", sessionId: id, paused: false });
  await expect.poll(() => c.agents[0]?.status).toBe("done");
  expect(c.agents[0]?.queue).toHaveLength(0);
  const resumed = providers[1];
  expect(resumed?.requests.filter((r) => r.method === "turn/start")).toHaveLength(1);
});

it("persists only the delegated turn outcome across reconnect and restart", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold unrelated work" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const prior = a.agents[0]!.turnId;
  const requestId = randomUUID();
  const query = { kind: "queue-completion", sessionId: id, id: requestId } as const;
  expect(
    (
      await action(
        a,
        {
          kind: "queue-add",
          sessionId: id,
          text: "hold delegated work",
          trackCompletion: true,
        },
        requestId,
      )
    ).outcome.status,
  ).toBe("ok");
  expect((await action(b, query)).outcome).not.toHaveProperty("queuedCompletion");
  providers[0]!.emit("item/completed", {
    item: { id: "unrelated", type: "agentMessage", text: "Unrelated result." },
  });
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.turnId).toMatch(/^turn-/);
  await expect.poll(() => a.agents[0]?.turnId).not.toBe(prior);
  expect(a.agents[0]?.status).toBe("working");
  expect((await action(b, query)).outcome).not.toHaveProperty("queuedCompletion");
  a.disconnect();
  b.disconnect();
  providers[0]!.emit("item/completed", {
    item: { id: "delegated", type: "agentMessage", text: "Delegated result." },
  });
  providers[0]!.finish();
  await server!.close();
  const c = await open(await boot());
  expect((await action(c, query)).outcome).toMatchObject({
    status: "ok",
    queuedCompletion: { status: "done", result: "Delegated result." },
  });
  await action(c, { kind: "send", sessionId: id, text: "fail" });
  await expect.poll(() => c.agents[0]?.status).toBe("failed");
  expect((await action(c, query)).outcome).toMatchObject({
    status: "ok",
    queuedCompletion: { status: "done", result: "Delegated result." },
  });
});

it("does not settle a delegated message when it remains queued for retry", async () => {
  const { a, id } = await setup();
  const requestId = randomUUID();
  const query = { kind: "queue-completion", sessionId: id, id: requestId } as const;
  const text = "Retry this delegated work";
  const original = AgentManager.prototype.request;
  let reject = true;
  vi.spyOn(AgentManager.prototype, "request").mockImplementation(function (
    this: AgentManager,
    request,
    owner,
  ) {
    if (reject && request.operation.kind === "send" && request.operation.text === text) {
      reject = false;
      return Promise.resolve({
        type: "agent.result",
        requestId: request.requestId,
        outcome: { status: "error", message: "Reopen this chat to send messages." },
      });
    }
    return original.call(this, request, owner);
  });
  await action(a, { kind: "queue-add", sessionId: id, text, trackCompletion: true }, requestId);
  await expect.poll(() => a.agents[0]?.queuePaused).toBe(true);
  expect(a.agents[0]?.queue).toContainEqual(expect.objectContaining({ id: requestId }));
  expect((await action(a, query)).outcome).not.toHaveProperty("queuedCompletion");
  await action(a, { kind: "queue-pause", sessionId: id, paused: false });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect((await action(a, query)).outcome).toMatchObject({
    status: "ok",
    queuedCompletion: { status: "done" },
  });
});

it("accepts delegated prompts with absolute paths but not slash commands", async () => {
  const { a, id } = await setup();
  const queue = (text: string) =>
    action(a, { kind: "queue-add", sessionId: id, text, trackCompletion: true });
  expect((await queue("  /clear")).outcome.status).toBe("error");
  const text = "/home/me/app is the project to inspect.";
  expect((await queue(text)).outcome.status).toBe("ok");
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect(
    providers[0]!.requests.find((request) => request.method === "turn/start")?.params,
  ).toMatchObject({ input: [{ type: "text", text }] });
});

it("queues private steering and its upload for a separate turn from the Teams result", async () => {
  const { a, id } = await setup();
  const requestId = randomUUID();
  await action(
    a,
    { kind: "queue-add", sessionId: id, text: "hold", trackCompletion: true },
    requestId,
  );
  await expect.poll(() => a.agents[0]?.turnId).toMatch(/^turn-/);
  const turnId = a.agents[0]!.turnId!;
  const privateText = "Private local message";
  const queued = randomUUID();
  const upload = await a.upload(new Blob(["private"]), { name: "notes.txt", mime: "text/plain" });
  const steer = {
    kind: "steer",
    sessionId: id,
    turnId,
    text: privateText,
    uploads: [upload],
  } satisfies AgentOperation;
  expect((await action(a, steer, queued)).outcome.status).toBe("ok");
  expect((await action(a, steer, queued)).outcome.status).toBe("ok");
  await expect
    .poll(() => a.agents[0]?.queue)
    .toEqual([
      expect.objectContaining({
        id: queued,
        text: privateText,
        attachments: [{ name: upload.name, mime: upload.mime }],
      }),
    ]);
  expect(
    (await action(a, { kind: "queue-steer", sessionId: id, turnId, id: queued })).outcome,
  ).toMatchObject({
    status: "error",
    message: expect.stringContaining("result of this turn is shared"),
  });
  expect(providers[0]!.requests.some((request) => request.method === "session/steer")).toBe(false);
  expect(a.agents[0]?.queue).toContainEqual(expect.objectContaining({ id: queued }));
  expect(providers[0]!.requests.filter((request) => request.method === "turn/start")).toHaveLength(
    1,
  );
  providers[0]!.emit("item/completed", {
    item: { id: "delegated", type: "agentMessage", text: "Delegated result." },
  });
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.turnId).not.toBe(turnId);
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect(providers[0]!.requests.filter((request) => request.method === "turn/start")).toEqual([
    expect.anything(),
    expect.objectContaining({
      params: expect.objectContaining({
        input: [
          { type: "text", text: privateText },
          { type: "text", text: expect.stringContaining('attached "notes.txt"') },
        ],
      }),
    }),
  ]);
  expect(
    (await action(a, { kind: "queue-completion", sessionId: id, id: requestId })).outcome,
  ).toMatchObject({
    status: "ok",
    queuedCompletion: { status: "done", result: "Delegated result." },
  });
});

it("keeps uploads staged when a delegated-turn steer cannot be queued", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "queue-add", sessionId: id, text: "hold", trackCompletion: true });
  await expect.poll(() => a.agents[0]?.turnId).toMatch(/^turn-/);
  const upload = await a.upload(new Blob(["private"]), { name: "notes.txt", mime: "text/plain" });
  expect(
    (
      await action(a, {
        kind: "steer",
        sessionId: id,
        turnId: a.agents[0]!.turnId!,
        text: "/clear",
        uploads: [upload],
      })
    ).outcome,
  ).toMatchObject({ status: "error", message: expect.stringContaining("slash commands") });
  const root = join(directory, "attachments");
  expect(await readFile(join(root, "uploads", upload.uploadId, upload.name), "utf8")).toBe(
    "private",
  );
  await expect(readdir(join(root, id, upload.uploadId))).rejects.toMatchObject({ code: "ENOENT" });
});

it("recovers an interrupted delegated turn reserved just before restart", async () => {
  const { a, b, id } = await setup();
  const requestId = randomUUID();
  await action(
    a,
    { kind: "queue-add", sessionId: id, text: "hold", trackCompletion: true },
    requestId,
  );
  await expect.poll(() => a.agents[0]?.turnId).toMatch(/^turn-/);
  a.disconnect();
  b.disconnect();
  await server!.close();
  const database = new DatabaseSync(join(directory, "state.db"));
  try {
    const delivery = database
      .prepare("SELECT delivery_id FROM agent_queue_completions WHERE id = ?")
      .get(requestId)!["delivery_id"];
    database
      .prepare("DELETE FROM agent_items WHERE session_id = ? AND item_id = ?")
      .run(id, `prompt:${delivery}`);
    database
      .prepare("UPDATE agents SET info = json_set(info, '$.turnId', ?) WHERE id = ?")
      .run(`pending:${delivery}`, id);
  } finally {
    database.close();
  }
  const c = await open(await boot());
  expect(
    (await action(c, { kind: "queue-completion", sessionId: id, id: requestId })).outcome,
  ).toMatchObject({ status: "ok", queuedCompletion: { status: "interrupted" } });
});

it("does not call a follow-up interrupted when it was delivered before its removal arrived", async () => {
  const { a, id } = await setup();
  const queued = async (text: string) => {
    const requestId = randomUUID();
    await action(a, { kind: "queue-add", sessionId: id, text, trackCompletion: true }, requestId);
    return requestId;
  };
  const completion = async (requestId: string) => {
    await action(a, { kind: "queue-remove", sessionId: id, id: requestId });
    return (await action(a, { kind: "queue-completion", sessionId: id, id: requestId })).outcome;
  };
  const delivered = await queued("go on");
  await expect.poll(() => a.agents[0]?.status).toBe("working");
  expect(await completion(delivered)).not.toHaveProperty("queuedCompletion");
  expect(await completion(await queued("and then this"))).toMatchObject({
    queuedCompletion: { status: "interrupted" },
  });
});

it("keeps queued attachment bytes private and removes canceled follow-ups", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "queue-pause", sessionId: id, paused: true });
  const requestId = randomUUID(),
    secret = Buffer.from("private attachment fixture").toString("base64");
  const result = await action(
    a,
    {
      kind: "queue-add",
      sessionId: id,
      text: "see file",
      attachments: [{ name: "sample.txt", mime: "text/plain", data: secret }],
    },
    requestId,
  );
  expect(result.outcome.status).toBe("ok");
  expect(JSON.stringify(result)).not.toContain(secret);
  expect(a.agents[0]?.queue?.[0]?.attachments).toEqual([
    { name: "sample.txt", mime: "text/plain" },
  ]);
  await action(a, { kind: "queue-remove", sessionId: id, id: requestId });
  await action(a, { kind: "queue-pause", sessionId: id, paused: false });
  expect(a.agents[0]?.queue).toHaveLength(0);
  expect(providers[0]?.requests.filter((r) => r.method === "turn/start")).toHaveLength(0);
});

it("imports and forks native sessions into separate tabs without replaying a prompt", async () => {
  const { a, id } = await setup();
  const listed = await action(a, { kind: "sessions-list", sessionId: id });
  expect(listed.outcome.status).toBe("ok");
  if (listed.outcome.status === "ok")
    expect(listed.outcome.sessions?.[0]?.id).toBe("external-thread");
  const importId = randomUUID(),
    op: AgentOperation = {
      kind: "import-session",
      sessionId: id,
      nativeSessionId: "external-thread",
      expectedRevision: a.agents[0]!.revision,
    };
  await action(a, op, importId);
  await action(a, op, importId);
  await expect.poll(() => a.agents.filter((agent) => agent.status === "idle").length).toBe(2);
  expect(a.agents.some((agent) => agent.threadId === "external-thread")).toBe(true);
  expect(
    providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(0);
  const forkId = randomUUID(),
    fork: AgentOperation = {
      kind: "fork-session",
      sessionId: id,
      expectedRevision: a.agents.find((agent) => agent.id === id)!.revision,
    };
  await action(a, fork, forkId);
  await action(a, fork, forkId);
  await expect.poll(() => a.agents.filter((agent) => agent.status === "idle").length).toBe(3);
  expect(providers[0]?.requests.filter((r) => r.method === "session/fork")).toHaveLength(1);
  expect(a.workspace?.projects[0]?.tabs).toHaveLength(3);
  expect(a.workspace?.projects[0]?.tabs.map((tab) => tab.name)).toEqual(["Chat", "Tab 2", "Tab 3"]);
});

it("discovers native sessions without creating a conversation, pages past 100, and scopes search", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a } = await setup();
  const project = a.workspace!.projects[0]!;
  const op = {
    kind: "sessions-list" as const,
    projectId: project.id,
    directory,
    provider: "codex",
  };
  const first = await a.requestProvider(op, randomUUID());
  expect(first.outcome).toMatchObject({ status: "ok", sessions: { nextCursor: "100" } });
  if (first.outcome.status !== "ok") return;
  expect(first.outcome.sessions?.sessions).toHaveLength(100);
  expect(a.agents).toHaveLength(1);
  expect(providers[1]?.requests.map((r) => r.method)).toEqual(["session/list"]);
  expect(providers[1]?.closed).toBe(true);
  await a.requestProvider(op, randomUUID());
  expect(providers).toHaveLength(2);
  const second = await a.requestProvider({ ...op, cursor: "100", query: "125" }, randomUUID());
  expect(second.outcome).toMatchObject({
    status: "ok",
    sessions: {
      sessions: [{ id: "external-thread-125" }],
      nextCursor: null,
    },
  });
  expect(
    (await a.requestProvider({ ...op, directory: tmpdir() }, randomUUID())).outcome.status,
  ).toBe("error");
});

it("resumes once into an empty pane with native history and settings, without replaying a prompt", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, b, id } = await setup();
  const project = a.workspace!.projects[0]!;
  await a.requestProvider(
    { kind: "sessions-list", projectId: project.id, directory, provider: "codex" },
    randomUUID(),
  );
  const streamed: string[] = [];
  b.onAgent((event) => {
    if (event.type === "agent.item") streamed.push(event.item.sessionId);
  });
  const requestId = randomUUID();
  const op = {
    kind: "resume-session" as const,
    sessionId: id,
    nativeSessionId: "external-thread",
    provider: "codex",
    expectedRevision: a.agents[0]!.revision,
  };
  const result = await action(a, op, requestId);
  expect(result.outcome.status).toBe("ok");
  if (result.outcome.status !== "ok") return;
  const resumed = result.outcome.conversation.agent.id;
  expect((await action(b, op, requestId)).outcome).toMatchObject({
    status: "ok",
    conversation: { agent: { id: resumed } },
  });
  await expect.poll(() => a.agents.find((agent) => agent.id === resumed)?.status).toBe("idle");
  // The replayed history is one page for clients to load, not a stream of items.
  expect(streamed.filter((session) => session === resumed)).toEqual([]);
  expect(b.agents.find((agent) => agent.id === resumed)?.historyRevision).toBe(1);
  expect(a.workspace!.projects[0]!.tabs).toHaveLength(1);
  expect(a.workspace!.projects[0]!.tabs[0]!.nodes[0]).toMatchObject({ sessionId: resumed });
  const read = await action(a, { kind: "read", sessionId: resumed });
  expect(read.outcome).toMatchObject({
    status: "ok",
    conversation: { items: [{ text: "Saved CLI prompt" }, { text: "Saved CLI response" }] },
  });
  const native = providers.find((provider) =>
    provider.requests.some((r) => r.method === "thread/resume"),
  )!;
  expect(native.requests.find((r) => r.method === "thread/resume")?.params).not.toHaveProperty(
    "model",
  );
  expect(
    providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(0);
  // After a restart, the first read replays the saved history into a new CLI before answering.
  // Streaming it drew a reopened chat from the top; unchanged, it needs no reload either.
  a.disconnect();
  b.disconnect();
  await server!.close();
  const next = await open(await boot());
  const replayed: string[] = [];
  next.onAgent((event) => {
    if (event.type === "agent.item") replayed.push(event.item.id);
  });
  expect((await action(next, { kind: "read", sessionId: resumed })).outcome).toMatchObject({
    status: "ok",
    conversation: { items: [{ text: "Saved CLI prompt" }, { text: "Saved CLI response" }] },
  });
  expect(providers.at(-1)?.requests.some((r) => r.method === "thread/resume")).toBe(true);
  expect(replayed).toEqual([]);
  expect(next.agents.find((agent) => agent.id === resumed)?.historyRevision).toBe(1);
});

it("resuming a session again brings back the pane and tab names it was given", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, id } = await setup();
  const projectId = a.workspace!.projects[0]!.id;
  const list = () =>
    a.requestProvider(
      { kind: "sessions-list", projectId, directory, provider: "codex" },
      randomUUID(),
    );
  const edit = async (operation: Record<string, unknown>) => {
    const result = await a.executeWorkspace({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: a.workspace!.epoch,
      operation: {
        ...operation,
        projectId,
        expectedVersion: a.workspace!.projects.find((p) => p.id === projectId)!.version,
      } as never,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  const resume = async (sessionId: string) => {
    await list();
    const result = await action(a, {
      kind: "resume-session",
      sessionId,
      nativeSessionId: "external-thread",
      provider: "codex",
      expectedRevision: a.agents.find((agent) => agent.id === sessionId)!.revision,
    });
    if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
    return result.outcome.conversation.agent.id;
  };
  const resumed = await resume(id);
  await expect.poll(() => a.agents.find((agent) => agent.id === resumed)?.status).toBe("idle");
  const first = a.workspace!.projects[0]!.tabs[0]!;
  await edit({ kind: "pane.rename", tabId: first.id, paneId: first.nodes[0]!.id, name: "Hello" });
  await edit({ kind: "tab.rename", tabId: first.id, name: "Release" });
  await expect
    .poll(() => a.agents.find((agent) => agent.id === resumed))
    .toMatchObject({ paneName: "Hello", tabName: "Release" });
  await edit({ kind: "tab.close", tabId: first.id });

  const tabId = randomUUID(),
    paneId = randomUUID();
  await edit({ kind: "tab.create", tabId, paneId, name: "Tab 1", profile: "chat" });
  const started = await action(a, {
    kind: "start",
    epoch: a.workspace!.epoch,
    projectId,
    tabId,
    paneId,
    expectedVersion: a.workspace!.projects[0]!.version,
  });
  if (started.outcome.status !== "ok") throw new Error(started.outcome.message);
  const empty = started.outcome.conversation.agent.id;
  await expect.poll(() => a.agents.find((agent) => agent.id === empty)?.status).toBe("idle");

  expect(await resume(empty)).toBe(resumed);
  const tab = a.workspace!.projects[0]!.tabs.find((t) => t.id === tabId)!;
  expect(tab.name).toBe("Release");
  expect(tab.nodes[0]).toMatchObject({ sessionId: resumed, name: "Hello" });
  // The next workspace edit keeps the names on the agent instead of clearing them.
  await edit({ kind: "tab.move", tabId, index: 0 });
  expect(a.agents.find((agent) => agent.id === resumed)).toMatchObject({
    paneName: "Hello",
    tabName: "Release",
  });
});

it("resuming a session whose tab was closed mid-turn brings back the running chat", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, id } = await setup();
  const projectId = a.workspace!.projects[0]!.id;
  const edit = async (operation: Record<string, unknown>) => {
    const result = await a.executeWorkspace({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: a.workspace!.epoch,
      operation: {
        ...operation,
        projectId,
        expectedVersion: a.workspace!.projects.find((p) => p.id === projectId)!.version,
      } as never,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  const resume = async (sessionId: string) => {
    await a.requestProvider(
      { kind: "sessions-list", projectId, directory, provider: "codex" },
      randomUUID(),
    );
    const result = await action(a, {
      kind: "resume-session",
      sessionId,
      nativeSessionId: "external-thread",
      provider: "codex",
      expectedRevision: a.agents.find((agent) => agent.id === sessionId)!.revision,
    });
    if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
    return result.outcome.conversation.agent.id;
  };
  const resumed = await resume(id);
  await expect.poll(() => a.agents.find((agent) => agent.id === resumed)?.status).toBe("idle");
  // "hold" keeps the turn running; closing its tab does not stop it.
  await action(a, { kind: "send", sessionId: resumed, text: "Long task, hold" });
  await expect.poll(() => a.agents.find((agent) => agent.id === resumed)?.status).toBe("working");
  await edit({ kind: "tab.close", tabId: a.workspace!.projects[0]!.tabs[0]!.id });
  const runtimes = providers.length;

  const tabId = randomUUID(),
    paneId = randomUUID();
  await edit({ kind: "tab.create", tabId, paneId, name: "Tab 1", profile: "chat" });
  const started = await action(a, {
    kind: "start",
    epoch: a.workspace!.epoch,
    projectId,
    tabId,
    paneId,
    expectedVersion: a.workspace!.projects[0]!.version,
  });
  if (started.outcome.status !== "ok") throw new Error(started.outcome.message);
  const empty = started.outcome.conversation.agent.id;
  await expect.poll(() => a.agents.find((agent) => agent.id === empty)?.status).toBe("idle");

  expect(await resume(empty)).toBe(resumed);
  const tab = a.workspace!.projects[0]!.tabs.find((t) => t.id === tabId)!;
  expect(tab.nodes[0]).toMatchObject({ sessionId: resumed });
  // The same turn, on the same CLI: nothing was restarted or replayed.
  expect(a.agents.find((agent) => agent.id === resumed)?.status).toBe("working");
  expect(
    providers
      .slice(runtimes)
      .some((p) =>
        p.requests.some((r) => r.method === "thread/resume" || r.method === "turn/start"),
      ),
  ).toBe(false);
});

it("rejects unlisted native IDs and protects conversations when a stale picker is submitted", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, id } = await setup();
  const project = a.workspace!.projects[0]!;
  const op = {
    kind: "resume-session" as const,
    sessionId: id,
    nativeSessionId: "external-thread",
    provider: "codex",
    expectedRevision: a.agents[0]!.revision,
  };
  expect((await action(a, op)).outcome.status).toBe("error");
  await a.requestProvider(
    { kind: "sessions-list", projectId: project.id, directory, provider: "codex" },
    randomUUID(),
  );
  await action(a, { kind: "send", sessionId: id, text: "Keep this conversation" });
  await expect.poll(() => a.agents[0]!.status).toBe("done");
  expect((await action(a, op)).outcome.status).toBe("error");
  expect((await action(a, { ...op, expectedRevision: a.agents[0]!.revision })).outcome.status).toBe(
    "error",
  );
  expect(a.workspace!.projects[0]!.tabs[0]!.nodes[0]).toMatchObject({ sessionId: id });
  expect(a.agents).toHaveLength(1);
});

it("never silently replaces a missing imported session with a fresh empty thread", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, id } = await setup("missing");
  await a.requestProvider(
    {
      kind: "sessions-list",
      projectId: a.workspace!.projects[0]!.id,
      directory,
      provider: "codex",
    },
    randomUUID(),
  );
  const result = await action(a, {
    kind: "resume-session",
    sessionId: id,
    provider: "codex",
    nativeSessionId: "external-thread",
    expectedRevision: a.agents[0]!.revision,
  });
  expect(result.outcome.status).toBe("ok");
  if (result.outcome.status !== "ok") return;
  const resumed = result.outcome.conversation.agent.id;
  await expect.poll(() => a.agents.find((agent) => agent.id === resumed)?.status).toBe("failed");
  expect(a.agents.find((agent) => agent.id === resumed)?.threadId).toBe("external-thread");
  const native = providers.find((provider) =>
    provider.requests.some((r) => r.method === "thread/resume"),
  )!;
  expect(native.requests.some((r) => r.method === "thread/start")).toBe(false);
  expect(providers[0]?.closed).toBe(true);
});

it("rewinds the selected turn only and publishes a history revision to all clients", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "first prompt" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  await action(a, { kind: "send", sessionId: id, text: "second prompt" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const read = await action(a, { kind: "read", sessionId: id });
  expect(read.outcome.status).toBe("ok");
  if (read.outcome.status !== "ok") return;
  const turnId = read.outcome.conversation.items.find((i) => i.text === "second prompt")!.turnId;
  const result = await action(a, {
    kind: "rewind",
    sessionId: id,
    turnId,
    mode: "conversation",
    expectedRevision: a.agents[0]!.revision,
  });
  expect(result.outcome.status).toBe("ok");
  if (result.outcome.status === "ok")
    expect(
      result.outcome.conversation.items.filter((i) => i.kind === "user").map((i) => i.text),
    ).toEqual(["first prompt"]);
  await expect.poll(() => b.agents[0]?.historyRevision).toBe(1);
  expect(b.agents[0]?.queuePaused).toBe(true);
  expect(providers[0]?.requests.find((r) => r.method === "session/rewind")?.params).toMatchObject({
    numTurns: 1,
  });
});

it("steers an active turn once without scheduling another turn", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const req = randomUUID(),
    op: AgentOperation = {
      kind: "steer",
      sessionId: id,
      turnId: a.agents[0]!.turnId!,
      text: "Focus on the parser",
    };
  expect((await action(a, op, req)).outcome.status).toBe("ok");
  await action(b, op, req);
  expect(providers[0]?.requests.filter((r) => r.method === "session/steer")).toHaveLength(1);
  expect(providers[0]?.requests.filter((r) => r.method === "turn/start")).toHaveLength(1);
});

it("steers a queued follow-up into the running turn once, and takes it off the queue", async () => {
  TestAgentProvider.steerAttachments = false;
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  await action(a, { kind: "queue-add", sessionId: id, text: "Also check the docs" });
  await action(a, {
    kind: "queue-add",
    sessionId: id,
    text: "",
    attachments: [{ name: "notes.txt", mime: "text/plain", data: btoa("notes") }],
  });
  await expect.poll(() => a.agents[0]?.queue?.length).toBe(2);
  const [text, file] = a.agents[0]!.queue!;
  const turnId = a.agents[0]!.turnId!;
  // An agent that cannot take files mid-turn leaves a follow-up with files queued for after it.
  expect(
    (await action(a, { kind: "queue-steer", sessionId: id, id: file!.id, turnId })).outcome.status,
  ).toBe("error");
  const req = randomUUID(),
    op: AgentOperation = { kind: "queue-steer", sessionId: id, id: text!.id, turnId };
  expect((await action(a, op, req)).outcome.status).toBe("ok");
  await action(b, op, req);
  expect(
    providers[0]?.requests.filter((r) => r.method === "session/steer").map((r) => r.params),
  ).toEqual([expect.objectContaining({ turnId, text: "Also check the docs" })]);
  await expect.poll(() => b.agents[0]?.queue?.map((entry) => entry.id)).toEqual([file!.id]);
  const read = await action(a, { kind: "read", sessionId: id });
  if (read.outcome.status !== "ok") throw new Error(read.outcome.message);
  expect(read.outcome.conversation.items).toContainEqual(
    expect.objectContaining({ title: "You · steering", text: "Also check the docs" }),
  );
  // Once the turn ends, only the follow-up still queued runs; the steered one is not sent again.
  await action(a, { kind: "interrupt", sessionId: id, turnId });
  await action(a, { kind: "queue-pause", sessionId: id, paused: false });
  await expect
    .poll(() => providers[0]?.requests.filter((r) => r.method === "turn/start").length)
    .toBe(2);
  const sent = providers[0]!.requests
    .filter((r) => r.method === "turn/start")
    .map((r) => JSON.stringify(r.params));
  expect(sent.some((params) => params.includes("Also check the docs"))).toBe(false);
});

it("steers a message with attachments into the running turn, directly or from the queue", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const turnId = a.agents[0]!.turnId!;
  const png = {
    name: "shot.png",
    mime: "image/png",
    data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  };
  const notes = { name: "notes.txt", mime: "text/plain", data: btoa("notes") };
  const direct = randomUUID();
  expect(
    (
      await action(
        a,
        { kind: "steer", sessionId: id, turnId, text: "i mean for this", attachments: [png] },
        direct,
      )
    ).outcome.status,
  ).toBe("ok");
  await action(a, { kind: "queue-add", sessionId: id, text: "", attachments: [notes] });
  await expect.poll(() => a.agents[0]?.queue?.length).toBe(1);
  const queued = a.agents[0]!.queue![0]!;
  const fromQueue = randomUUID();
  const op: AgentOperation = { kind: "queue-steer", sessionId: id, id: queued.id, turnId };
  expect((await action(a, op, fromQueue)).outcome.status).toBe("ok");
  await action(b, op, fromQueue);
  await expect.poll(() => b.agents[0]?.queue).toEqual([]);
  // The agent gets the files as it would in a sent message: images as images, others by path.
  const steers = providers[0]!.requests
    .filter((r) => r.method === "session/steer")
    .map(
      (r) => r.params as { text: string; input: { type: string; path?: string; text?: string }[] },
    );
  expect(steers).toHaveLength(2);
  expect(steers[0]!.input).toEqual([
    { type: "text", text: "i mean for this" },
    { type: "localImage", path: expect.stringContaining("shot.png") },
  ]);
  expect(steers[1]!.input).toEqual([
    { type: "text", text: expect.stringContaining('attached "notes.txt"') },
  ]);
  // The chat shows each steered message with its attachments, and can open them.
  const read = await action(a, { kind: "read", sessionId: id });
  if (read.outcome.status !== "ok") throw new Error(read.outcome.message);
  const steered = read.outcome.conversation.items.filter((i) => i.title === "You · steering");
  expect(steered.map((i) => [i.text, i.attachments])).toEqual([
    ["i mean for this", [{ name: "shot.png", mime: "image/png" }]],
    ["", [{ name: "notes.txt", mime: "text/plain" }]],
  ]);
  const opened = await action(a, {
    kind: "read-attachment",
    sessionId: id,
    itemId: `steer:${direct}`,
    index: 0,
  });
  expect(opened.outcome).toMatchObject({ status: "ok", attachment: { data: png.data } });
  // Nothing steered runs again once the turn ends.
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect(providers[0]!.requests.filter((r) => r.method === "turn/start")).toHaveLength(1);
});

it("forks from an earlier turn by cutting the copy before the next prompt", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "first prompt" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  await action(a, { kind: "send", sessionId: id, text: "second prompt" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const read = await action(a, { kind: "read", sessionId: id });
  if (read.outcome.status !== "ok") throw new Error("read failed");
  const turn = (text: string) =>
    read.outcome.status === "ok"
      ? read.outcome.conversation.items.find((i) => i.text === text)!.turnId
      : "";
  const fork = (turnId: string) =>
    action(a, {
      kind: "fork-session",
      sessionId: id,
      turnId,
      expectedRevision: a.agents.find((agent) => agent.id === id)!.revision,
    });
  expect((await fork(turn("first prompt"))).outcome.status).toBe("ok");
  await expect.poll(() => a.agents.filter((agent) => agent.status === "idle").length).toBe(1);
  expect((await fork(turn("second prompt"))).outcome.status).toBe("ok");
  await expect.poll(() => a.agents.filter((agent) => agent.status === "idle").length).toBe(2);
  const forks = providers[0]!.requests.filter((r) => r.method === "session/fork");
  expect(forks[0]?.params).toMatchObject({
    before: { nativeTurnId: turn("second prompt"), numTurns: 1 },
  });
  // Forking from the latest turn copies the whole chat.
  expect(forks[1]?.params).not.toHaveProperty("before");
  expect((await fork("missing-turn")).outcome).toMatchObject({ status: "error" });
});

it("holds the source session steady while a native fork is in flight", async () => {
  const { a, b, id } = await setup();
  const provider = providers[0]!;
  const original = provider.request.bind(provider);
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(provider, "request").mockImplementation(async (method, params) => {
    if (method === "session/fork") await waiting;
    return original(method, params);
  });
  const fork = await action(a, {
    kind: "fork-session",
    sessionId: id,
    expectedRevision: a.agents[0]!.revision,
  });
  expect(fork.outcome.status).toBe("ok");
  expect(
    (await action(b, { kind: "send", sessionId: id, text: "concurrent change" })).outcome.status,
  ).toBe("error");
  expect(
    (
      await action(b, {
        kind: "fork-session",
        sessionId: id,
        expectedRevision: a.agents.find((agent) => agent.id === id)!.revision,
      })
    ).outcome.status,
  ).toBe("error");
  release();
  await expect.poll(() => a.agents.filter((agent) => agent.status === "idle").length).toBe(2);
  expect(
    (await action(b, { kind: "send", sessionId: id, text: "after fork" })).outcome.status,
  ).toBe("ok");
});

it("keeps saved history visible and retries a failed native recovery", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "saved prompt" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const resume = TestAgentProvider.prototype.request;
  providers[0]!.emit("session/disconnected", {});
  const spy = vi.spyOn(TestAgentProvider.prototype, "request").mockImplementation(async function (
    this: TestAgentProvider,
    method,
    params,
  ) {
    if (method === "thread/resume") throw new Error("Temporary account error");
    return resume.call(this, method, params);
  });
  try {
    const read = await action(a, { kind: "read", sessionId: id });
    expect(read.outcome.status).toBe("ok");
    if (read.outcome.status === "ok")
      expect(read.outcome.conversation.items.some((i) => i.text === "saved prompt")).toBe(true);
    await expect.poll(() => a.agents[0]?.status).toBe("failed");
  } finally {
    spy.mockRestore();
  }
  const before = providers.length;
  await action(a, { kind: "read", sessionId: id });
  expect(providers).toHaveLength(before + 1);
  expect(providers.at(-1)?.requests.some((r) => r.method === "thread/resume")).toBe(true);
});
it.each(["sign-in", "restart"])(
  "replaces an empty provider thread after %s and sends only the new prompt",
  async (reason) => {
    const { a, b, id } = await setup("missing");
    const oldThread = a.agents[0]!.threadId;
    let c = a;
    if (reason === "sign-in") {
      const flow = await action(a, {
        kind: "account",
        sessionId: id,
        action: { type: "start", methodId: "fixture" },
      });
      if (flow.outcome.status !== "ok" || !flow.outcome.account?.challenge)
        throw new Error("Missing challenge");
      const result = await action(a, {
        kind: "account",
        sessionId: id,
        action: {
          type: "complete",
          flowId: flow.outcome.account.challenge.flowId,
          value: "test-credential",
        },
      });
      expect(result.outcome.status === "ok" && result.outcome.account?.status).toBe("connected");
      expect(providers[0]!.closed).toBe(true);
      // Clients only accept a prompt for a chat with a thread: the open chat gets one at once.
      await expect.poll(() => a.agents[0]?.threadId).toBeTruthy();
      expect(a.agents[0]!.threadId).not.toBe(oldThread);
    } else {
      a.disconnect();
      b.disconnect();
      await server!.close();
      c = await open(await boot("missing"));
    }
    const count = TestAgentProvider.turns;
    const requestId = randomUUID();
    const op: AgentOperation = { kind: "send", sessionId: id, text: "hello after recovery" };
    const sent = await action(c, op, requestId);
    if (sent.outcome.status === "error") throw new Error(sent.outcome.message);
    await expect.poll(() => c.agents[0]?.status).toBe("done");
    expect(c.agents[0]!.threadId).not.toBe(oldThread);
    expect(
      providers[1]!.requests.filter((r) => r.method.startsWith("thread/")).map((r) => r.method),
    ).toEqual(reason === "sign-in" ? ["thread/start"] : ["thread/resume", "thread/start"]);
    expect(providers[1]!.requests.find((r) => r.method === "turn/start")?.params).toMatchObject({
      threadId: c.agents[0]!.threadId,
      input: [{ type: "text", text: op.text }],
    });
    await action(c, op, requestId);
    expect(TestAgentProvider.turns).toBe(count + 1);
  },
);

it.each(["turn", "session"])(
  "clears a %s failure once the account signs in again, without reopening the chat",
  async (failure) => {
    const { a, id } = await setup();
    if (failure === "turn") {
      // What an expired token looks like: the turn fails, and the CLI stays up.
      await action(a, { kind: "send", sessionId: id, text: "please fail" });
      await expect.poll(() => a.agents[0]?.error).toBe("Fixture failure");
    } else {
      // The CLI cannot even resume the chat, which leaves no running session to restart.
      await action(a, { kind: "send", sessionId: id, text: "first message" });
      await expect.poll(() => a.agents[0]?.status).toBe("done");
      const request = TestAgentProvider.prototype.request;
      providers[0]!.emit("session/disconnected", {});
      const spy = vi
        .spyOn(TestAgentProvider.prototype, "request")
        .mockImplementation(async function (this: TestAgentProvider, method, params) {
          if (method === "thread/resume") throw new Error("OAuth token has expired");
          return request.call(this, method, params);
        });
      try {
        await action(a, { kind: "read", sessionId: id });
        await expect.poll(() => a.agents[0]?.status).toBe("failed");
      } finally {
        spy.mockRestore();
      }
      expect(a.agents[0]?.error).toBe("OAuth token has expired");
    }
    const flow = await action(a, {
      kind: "account",
      sessionId: id,
      action: { type: "start", methodId: "fixture" },
    });
    if (flow.outcome.status !== "ok" || !flow.outcome.account?.challenge)
      throw new Error("Missing challenge");
    await action(a, {
      kind: "account",
      sessionId: id,
      action: {
        type: "complete",
        flowId: flow.outcome.account.challenge.flowId,
        value: "test-credential",
      },
    });
    await expect.poll(() => a.agents[0]?.error).toBeNull();
    expect(a.agents[0]?.status).not.toBe("failed");
    await action(a, { kind: "send", sessionId: id, text: "after signing in" });
    await expect.poll(() => a.agents[0]?.status).toBe("done");
    expect(a.agents[0]?.error).toBeNull();
  },
);

it("starts a new chat that failed signed out as soon as the account signs in", async () => {
  // As Antigravity does before its Google sign-in: the CLI refuses to start a session, which
  // leaves the chat without a running agent, or a thread its composer could send to.
  const { a, id } = await setup();
  const request = TestAgentProvider.prototype.request;
  providers[0]!.emit("session/disconnected", {});
  const spy = vi.spyOn(TestAgentProvider.prototype, "request").mockImplementation(async function (
    this: TestAgentProvider,
    method,
    params,
  ) {
    if (method === "thread/start" || method === "thread/resume")
      throw new Error("Antigravity requires authentication.");
    return request.call(this, method, params);
  });
  try {
    await action(a, { kind: "read", sessionId: id });
    await expect.poll(() => a.agents[0]?.status).toBe("failed");
  } finally {
    spy.mockRestore();
  }
  const flow = await action(a, {
    kind: "account",
    sessionId: id,
    action: { type: "start", methodId: "fixture" },
  });
  if (flow.outcome.status !== "ok" || !flow.outcome.account?.challenge)
    throw new Error("Missing challenge");
  await action(a, {
    kind: "account",
    sessionId: id,
    action: {
      type: "complete",
      flowId: flow.outcome.account.challenge.flowId,
      value: "test-credential",
    },
  });
  // Without reopening or sending: the chat starts with the new account and can take a prompt.
  await expect
    .poll(() => providers.at(-1)?.requests.some((r) => r.method === "thread/start"))
    .toBe(true);
  await expect.poll(() => a.agents[0]?.status).toBe("idle");
  expect(a.agents[0]?.threadId).toBeTruthy();
  expect(a.agents[0]?.error).toBeNull();
  await action(a, { kind: "send", sessionId: id, text: "after signing in" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
});

it("preserves a signed-in conversation that already has provider history", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "first message" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const oldThread = a.agents[0]!.threadId;
  const flow = await action(a, {
    kind: "account",
    sessionId: id,
    action: { type: "start", methodId: "fixture" },
  });
  if (flow.outcome.status !== "ok" || !flow.outcome.account?.challenge)
    throw new Error("Missing challenge");
  await action(a, {
    kind: "account",
    sessionId: id,
    action: {
      type: "complete",
      flowId: flow.outcome.account.challenge.flowId,
      value: "test-credential",
    },
  });
  expect(a.agents[0]!.threadId).toBe(oldThread);
  expect(providers[0]!.closed).toBe(true);
  await action(a, { kind: "send", sessionId: id, text: "second message" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect(
    providers[1]!.requests.filter((r) => r.method.startsWith("thread/")).map((r) => r.method),
  ).toEqual(["thread/resume"]);
});

it("replaces an empty Claude conversation that was never saved after restart", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, b, id } = await setup("missing");
  const switched = await action(a, {
    kind: "switch-provider",
    sessionId: id,
    provider: "claude",
    model: null,
    expectedRevision: a.agents[0]!.revision,
  });
  if (switched.outcome.status !== "ok") throw new Error("Switch failed");
  const claude = switched.outcome.conversation.agent.id;
  await expect.poll(() => a.agents.find((agent) => agent.id === claude)?.status).toBe("idle");
  const oldThread = a.agents.find((agent) => agent.id === claude)!.threadId;
  a.disconnect();
  b.disconnect();
  await server!.close();
  providers.length = 0;
  const c = await open(await boot("missing"));
  const sent = await action(c, { kind: "send", sessionId: claude, text: "hello after restart" });
  if (sent.outcome.status === "error") throw new Error(sent.outcome.message);
  const agent = () => c.agents.find((item) => item.id === claude);
  await expect.poll(() => agent()?.status).toBe("done");
  expect(agent()!.error).toBeNull();
  expect(agent()!.threadId).not.toBe(oldThread);
  expect(
    providers[0]!.requests.filter((r) => r.method.startsWith("thread/")).map((r) => r.method),
  ).toEqual(["thread/resume", "thread/start"]);
});

it("goes on in a new session, given the messages so far, when Claude Code no longer has a chat", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, b, id } = await setup();
  const switched = await action(a, {
    kind: "switch-provider",
    sessionId: id,
    provider: "claude",
    model: null,
    expectedRevision: a.agents[0]!.revision,
  });
  if (switched.outcome.status !== "ok") throw new Error("Switch failed");
  const claude = switched.outcome.conversation.agent.id;
  await expect.poll(() => a.agents.find((agent) => agent.id === claude)?.status).toBe("idle");
  await action(a, { kind: "send", sessionId: claude, text: "plan the launch" });
  await expect.poll(() => a.agents.find((agent) => agent.id === claude)?.status).toBe("done");
  const oldThread = a.agents.find((agent) => agent.id === claude)!.threadId;
  a.disconnect();
  b.disconnect();
  await server!.close();
  providers.length = 0;
  // A month later Claude Code has deleted the transcript.
  const c = await open(await boot("missing"));
  const agent = () => c.agents.find((item) => item.id === claude);
  await action(c, { kind: "send", sessionId: claude, text: "and the follow-up?" });
  await expect.poll(() => agent()?.status).toBe("done");
  expect(agent()!.error).toBeNull();
  expect(agent()!.threadId).not.toBe(oldThread);
  const turns = () =>
    providers[0]!.requests
      .filter((r) => r.method === "turn/start")
      .map((r) => (r.params as { input: { text: string }[] }).input[0]!.text);
  expect(turns()).toHaveLength(1);
  expect(turns()[0]).toMatch(
    /^<earlier-conversation>[\s\S]*User: plan the launch[\s\S]*<\/earlier-conversation>\n\nand the follow-up\?$/,
  );
  const read = await action(c, { kind: "read", sessionId: claude });
  if (read.outcome.status !== "ok") throw new Error("Read failed");
  expect(read.outcome.conversation.items.find((i) => i.title === "New session")?.text).toMatch(
    /no longer had this conversation/,
  );
  // Given once: the new session has it from here on.
  await action(c, { kind: "send", sessionId: claude, text: "thanks" });
  await expect.poll(() => turns()).toHaveLength(2);
  expect(turns()[1]).toBe("thanks");
});

it("does not replace a missing Codex thread that has provider history", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "first message" });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const oldThread = a.agents[0]!.threadId;
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot("missing"));
  const count = TestAgentProvider.turns;
  await action(c, { kind: "send", sessionId: id, text: "second message" });
  await expect.poll(() => c.agents[0]?.status).toBe("failed");
  expect(c.agents[0]!.threadId).toBe(oldThread);
  expect(providers[1]!.requests.some((r) => r.method === "thread/start")).toBe(false);
  expect(TestAgentProvider.turns).toBe(count);
});

it("preserves resume errors and recovers a later retry without replaying failed prompts", async () => {
  const { a, b, id } = await setup();
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot("Authentication failed"));
  const count = TestAgentProvider.turns;
  await action(c, { kind: "send", sessionId: id, text: "do not replay this" });
  await expect.poll(() => c.agents[0]?.status).toBe("failed");
  expect(c.agents[0]!.error).toBe("Authentication failed");
  expect(providers[1]!.requests.some((r) => r.method === "thread/start")).toBe(false);
  c.disconnect();
  await server!.close();
  const d = await open(await boot("missing"));
  await action(d, { kind: "send", sessionId: id, text: "only this prompt" });
  await expect.poll(() => d.agents[0]?.status).toBe("done");
  expect(TestAgentProvider.turns).toBe(count + 1);
  expect(providers[2]!.requests.find((r) => r.method === "turn/start")?.params).toMatchObject({
    input: [{ type: "text", text: "only this prompt" }],
  });
});

it("keeps invalid question replies pending, accepts optional blanks, and redacts private answers from the shared timeline", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const input = providers[0]!.onRequest(
    "item/tool/requestUserInput",
    {
      threadId: a.agents[0]!.threadId,
      turnId: a.agents[0]!.turnId,
      questions: [
        {
          id: "checks",
          header: "Checks",
          question: "Which checks?",
          multiSelect: true,
          allowOther: false,
          options: [
            { label: "Unit", description: "Fast" },
            { label: "Browser", description: "UI" },
          ],
        },
        { id: "secret", header: "Key", question: "Private value", isSecret: true },
        { id: "note", header: "Note", question: "Notes?", required: false },
      ],
    },
    "question",
  );
  await expect.poll(() => b.agents[0]?.pending.length).toBe(1);
  const pendingId = b.agents[0]!.pending[0]!.id;
  expect(
    (
      await action(a, {
        kind: "respond",
        sessionId: id,
        pendingId,
        answers: { checks: ["Invalid"] },
      })
    ).outcome.status,
  ).toBe("error");
  expect(b.agents[0]?.pending).toHaveLength(1);
  expect(
    (
      await action(b, {
        kind: "respond",
        sessionId: id,
        pendingId,
        answers: { checks: ["Unit", "Browser"], secret: ["private-fixture"], note: [] },
      })
    ).outcome.status,
  ).toBe("ok");
  expect(await input).toEqual({
    answers: {
      checks: { answers: ["Unit", "Browser"] },
      secret: { answers: ["private-fixture"] },
      note: { answers: [] },
    },
  });
  const read = await action(a, { kind: "read", sessionId: id });
  expect(JSON.stringify(read)).not.toContain("private-fixture");
  expect(JSON.stringify(read)).toContain("[private answer]");
});

it("keeps the tool's name and title for a file write too large for the summary", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, id } = await setup();
  const switched = await action(a, {
    kind: "switch-provider",
    sessionId: id,
    provider: "claude",
    model: null,
    expectedRevision: a.agents[0]!.revision,
  });
  if (switched.outcome.status !== "ok") throw new Error("Switch failed");
  const claude = switched.outcome.conversation.agent.id;
  const agent = () => a.agents.find((item) => item.id === claude);
  await expect.poll(() => agent()?.status).toBe("idle");
  await action(a, { kind: "send", sessionId: claude, text: "hold the turn" });
  await expect.poll(() => agent()?.turnId?.startsWith("turn-")).toBe(true);
  const provider = providers.at(-1)!;
  // Claude asks to write a whole page, as its permission request does: the input as the command.
  void provider
    .onRequest(
      "item/commandExecution/requestApproval",
      {
        threadId: agent()!.threadId,
        turnId: agent()!.turnId,
        reason: "Write",
        command: JSON.stringify({ file_path: "/w/index.html", content: "x".repeat(8000) }),
        grantRoot: "/w",
      },
      "write",
    )
    .catch(() => undefined);
  await expect.poll(() => agent()?.pending.length).toBe(1);
  const pending = agent()!.pending[0]!;
  expect(pending.title).toBe("Allow file changes?");
  expect(pending.summary.split("\n").slice(1)).toEqual(["Write", "Folder: /w"]);
});

it("preserves explicit permission actions and lets a question cancel the whole turn", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const scope = { threadId: a.agents[0]!.threadId, turnId: a.agents[0]!.turnId };
  const input = providers[0]!.onRequest(
    "item/commandExecution/requestApproval",
    { ...scope, availableDecisions: ["accept", "acceptForSession", "decline", "cancel"] },
    "approval",
  );
  await expect.poll(() => a.agents[0]?.pending.length).toBe(1);
  const pendingId = a.agents[0]!.pending[0]!.id;
  expect(
    (
      await action(a, {
        kind: "respond",
        sessionId: id,
        pendingId,
        actionId: "invented",
        decision: "accept",
      })
    ).outcome.status,
  ).toBe("error");
  await action(a, {
    kind: "respond",
    sessionId: id,
    pendingId,
    actionId: "acceptForSession",
    decision: "accept",
  });
  expect(await input).toMatchObject({ decision: "acceptForSession" });
  const question = providers[0]!.onRequest(
    "item/tool/requestUserInput",
    { ...scope, questions: [{ id: "answer", header: "Question", question: "Proceed?" }] },
    "question",
  );
  await expect.poll(() => a.agents[0]?.pending.length).toBe(1);
  await action(a, {
    kind: "respond",
    sessionId: id,
    pendingId: a.agents[0]!.pending[0]!.id,
    decision: "cancel",
  });
  expect(await question).toMatchObject({ decision: "cancel" });
  await expect.poll(() => a.agents[0]?.status).toBe("interrupted");
  expect(a.agents[0]?.pending).toEqual([]);
});

it("keeps the images an agent shows, serving them once the file is gone and after restart", async () => {
  const { a, b, id } = await setup();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
  await writeFile(join(directory, "shot.png"), png);
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  const provider = providers[0]!;
  provider.emit("item/completed", {
    item: {
      id: "shown",
      type: "agentMessage",
      text: "Done.\n\n![Desktop](shot.png)\n\n![Gone](missing.png)",
    },
  });
  provider.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const read = await action(b, { kind: "read", sessionId: id });
  expect(
    read.outcome.status === "ok" && read.outcome.conversation.items.find((i) => i.id === "shown"),
  ).toMatchObject({
    kind: "assistant",
    attachments: [{ name: "shot.png", mime: "image/png", source: "shot.png" }],
  });
  expect(JSON.stringify(read)).not.toContain(png.toString("base64"));
  await rm(join(directory, "shot.png"));
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  const image = await action(c, {
    kind: "read-attachment",
    sessionId: id,
    itemId: "shown",
    index: 0,
  });
  expect(image.outcome.status === "ok" && image.outcome.attachment).toEqual({
    name: "shot.png",
    mime: "image/png",
    data: png.toString("base64"),
  });
  expect(
    (await action(c, { kind: "read-attachment", sessionId: id, itemId: "shown", index: 1 })).outcome
      .status,
  ).toBe("error");
});

it("shows a Codex-generated image as Codex's message, without its base64 in the chat", async () => {
  const { a, b, id } = await setup();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
  const saved = "/home/ubuntu/.codex/generated_images/thread/ig_1.png";
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  const provider = providers[0]!;
  provider.emit("item/started", {
    item: { id: "ig_1", type: "imageGeneration", status: "in_progress", result: "" },
  });
  provider.emit("item/completed", {
    item: {
      id: "ig_1",
      type: "imageGeneration",
      status: "completed",
      revisedPrompt: "A clearer brand library",
      result: png.toString("base64"),
      savedPath: saved,
    },
  });
  // Too large to keep: the chat names where Codex saved it instead.
  provider.emit("item/completed", {
    item: {
      id: "ig_2",
      type: "imageGeneration",
      status: "completed",
      result: Buffer.alloc(1024 * 1024 + 16, 1).toString("base64"),
      savedPath: "/home/ubuntu/.codex/generated_images/thread/ig_2.png",
    },
  });
  provider.emit("item/completed", {
    item: {
      id: "ig_3",
      type: "imageGeneration",
      status: "failed",
      result: "",
      failure: { type: "usageLimitExceeded", limitId: "images" },
    },
  });
  provider.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const read = await action(b, { kind: "read", sessionId: id });
  if (read.outcome.status !== "ok") throw new Error(read.outcome.message);
  const items = read.outcome.conversation.items;
  expect(items.find((i) => i.id === "ig_1")).toMatchObject({
    kind: "assistant",
    status: "completed",
    text: `![A clearer brand library](<${saved}>)`,
    attachments: [{ name: "ig_1.png", mime: "image/png", source: saved }],
  });
  expect(items.find((i) => i.id === "ig_2")).toMatchObject({
    text: expect.stringContaining("ig_2.png`. It is too large to show here."),
  });
  expect(items.find((i) => i.id === "ig_3")).toMatchObject({
    status: "failed",
    text: expect.stringContaining("image generation limit was reached"),
  });
  // The picture travels only when asked for, never inside the conversation.
  expect(JSON.stringify(read)).not.toContain(png.toString("base64"));
  const image = await action(a, {
    kind: "read-attachment",
    sessionId: id,
    itemId: "ig_1",
    index: 0,
  });
  expect(image.outcome.status === "ok" && image.outcome.attachment).toEqual({
    name: "ig_1.png",
    mime: "image/png",
    data: png.toString("base64"),
  });
});

it("keeps async questions across turns and restart, and durably resolves answers once", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  const provider = providers[0]!;
  const question = {
    id: "async-1",
    type: "agentMessage",
    delivery: "async",
    questions: [{ title: "Which approach?", options: ["Small change", "Full rewrite"] }],
  };
  provider.emit("item/completed", { item: question });
  await expect.poll(() => b.agents[0]?.pending.length).toBe(1);
  expect(b.agents[0]?.status).toBe("working");
  expect(b.agents[0]?.attention?.kind).toBe("needs_input");
  provider.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  await action(a, { kind: "send", sessionId: id, text: "hold again" });
  expect(a.agents[0]?.pending).toHaveLength(1);
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  expect(c.agents[0]?.pending).toHaveLength(1);
  const pending = c.agents[0]!.pending[0]!;
  const op: AgentOperation = {
    kind: "respond",
    sessionId: id,
    pendingId: pending.id,
    answers: { "0": ["Small change"] },
  };
  const requestId = randomUUID();
  expect((await action(c, op, requestId)).outcome.status).toBe("ok");
  expect((await action(c, op, requestId)).outcome.status).toBe("ok");
  expect(c.agents[0]?.queue).toHaveLength(1);
  expect(c.agents[0]?.pending).toHaveLength(0);
  const history = await action(c, { kind: "read", sessionId: id });
  expect(
    history.outcome.status === "ok" &&
      history.outcome.conversation.items.some((i) => i.id === "async-response:async-1"),
  ).toBe(true);
  await action(c, { kind: "send", sessionId: id, text: "hold resumed" });
  providers.at(-1)!.emit("item/completed", { item: question });
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(c.agents[0]?.pending).toHaveLength(0);
});

it("steers an async answer into the running turn instead of queueing it", async () => {
  const { a, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  const provider = providers[0]!;
  provider.emit("item/completed", {
    item: {
      id: "async-steer",
      type: "agentMessage",
      delivery: "async",
      questions: [{ title: "Which tab?", options: ["Agents", "Audit"] }],
    },
  });
  await expect.poll(() => a.agents[0]?.pending.length).toBe(1);
  const turnId = a.agents[0]!.turnId;
  const result = await action(a, {
    kind: "respond",
    sessionId: id,
    pendingId: a.agents[0]!.pending[0]!.id,
    answers: { "0": ["Audit"] },
  });
  expect(result.outcome.status).toBe("ok");
  expect(provider.requests.find((r) => r.method === "session/steer")?.params).toMatchObject({
    turnId,
    text: "Answers to your questions:\n\nWhich tab?\nAudit",
  });
  await expect.poll(() => a.agents[0]?.pending.length).toBe(0);
  expect(a.agents[0]?.queue ?? []).toHaveLength(0);
  expect(a.agents[0]?.status).toBe("working");
  const read = await action(a, { kind: "read", sessionId: id });
  const items = read.outcome.status === "ok" ? read.outcome.conversation.items : [];
  expect(items.find((i) => i.id === "async-response:async-steer")).toMatchObject({
    title: "Answered",
  });
  expect(items.find((i) => i.kind === "user" && i.title === "You · answer")?.text).toContain(
    "Audit",
  );
});

it("implements only the current completed plan and keeps normal tool permissions", async () => {
  const { a, id } = await setup();
  let info = a.agents[0]!;
  await action(a, {
    kind: "configure",
    sessionId: id,
    expectedRevision: info.revision,
    settings: { model: "fixture", effort: "high", mode: "default", planMode: true },
  });
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  providers[0]!.emit("item/completed", {
    item: { id: "proposal", type: "plan", text: "## Plan\n\nAdd a test, then implement." },
  });
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  info = a.agents[0]!;
  const op: AgentOperation = {
    kind: "implement-plan",
    sessionId: id,
    expectedRevision: info.revision,
    itemId: "proposal",
  };
  expect((await action(a, { ...op, expectedRevision: info.revision - 1 })).outcome.status).toBe(
    "error",
  );
  const requestId = randomUUID();
  expect((await action(a, op, requestId)).outcome.status).toBe("ok");
  expect((await action(a, op, requestId)).outcome.status).toBe("ok");
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(2);
  expect(providers[0]!.requests.filter((r) => r.method === "turn/start")[1]?.params).toMatchObject({
    collaborationMode: { mode: "default" },
    sandboxPolicy: { type: "workspaceWrite" },
    input: [
      { type: "text", text: "Implement this plan:\n\n## Plan\n\nAdd a test, then implement." },
    ],
  });
});

it("keeps explicitly shared downloads and demos after the originals and daemon are gone", async () => {
  const { a, b, id } = await setup();
  const demo = "<!doctype html><button>Try me</button>";
  const zip = Buffer.alloc(1024 * 1024 + 8192, 0x5a);
  await mkdir(join(directory, "dist"));
  await writeFile(join(directory, "dist", "my demo.html"), demo);
  await writeFile(join(directory, "dist", "prototype.zip"), zip);
  await writeFile(join(directory, "not-shared.txt"), "Keep this private");
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  providers[0]!.emit("item/completed", {
    item: {
      id: "deliverables",
      type: "agentMessage",
      text: [
        "[Download](attachment:dist/prototype.zip) · [Demo](attachment:dist/my%20demo.html)",
        "[Download again](attachment:dist/prototype.zip)",
        "`[Example](attachment:not-shared.txt)`",
        "```md\n[Example](attachment:not-shared.txt)\n```",
        "[Escape](attachment:../../etc/passwd) · [Missing](attachment:missing.txt)",
      ].join("\n\n"),
    },
  });
  providers[0]!.finish();
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  await rm(join(directory, "dist"), { recursive: true });
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  const history = await action(c, { kind: "read", sessionId: id });
  if (history.outcome.status !== "ok") throw new Error(history.outcome.message);
  expect(
    history.outcome.conversation.items.find((item) => item.id === "deliverables"),
  ).toMatchObject({
    attachments: [
      {
        name: "prototype.zip",
        mime: "application/octet-stream",
        source: "attachment:dist/prototype.zip",
      },
      { name: "my demo.html", mime: "text/html", source: "attachment:dist/my%20demo.html" },
    ],
  });
  expect(JSON.stringify(history)).not.toContain(Buffer.from(demo).toString("base64"));
  const read = async (index: number) =>
    (await action(c, { kind: "read-attachment", sessionId: id, itemId: "deliverables", index }))
      .outcome;
  const download = await read(0);
  expect(download.status === "ok" && download.file).toMatchObject({
    name: "prototype.zip",
    mime: "application/octet-stream",
  });
  if (download.status !== "ok" || !download.file) throw new Error("Download is unavailable");
  expect(Buffer.from(download.file.data, "base64").equals(zip)).toBe(true);
  const html = await read(1);
  expect(html.status === "ok" && html.attachment).toEqual({
    name: "my demo.html",
    mime: "text/html",
    data: Buffer.from(demo).toString("base64"),
  });
  expect((await read(2)).status).toBe("error");
});

it("keeps a copy of the files a reply names, after the originals and daemon are gone", async () => {
  const { a, b, id } = await setup();
  await mkdir(join(directory, "demos", "today"), { recursive: true });
  await writeFile(join(directory, "demos", "today", "today-demo.html"), "<p>demo</p>");
  await writeFile(join(directory, "plan.md"), "# Plan");
  await writeFile(join(directory, ".env"), "KEY=1");
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  providers[0]!.emit("item/completed", {
    item: {
      id: "named",
      type: "agentMessage",
      text: "The demo is `today-demo.html`, the plan is plan.md:1 and the keys are in .env.",
    },
  });
  providers[0]!.finish();
  const named = async () => {
    const { outcome } = await action(a, { kind: "read", sessionId: id });
    return outcome.status === "ok"
      ? outcome.conversation.items.find((item) => item.id === "named")?.attachments
      : undefined;
  };
  await expect.poll(named).toEqual([
    { name: "today-demo.html", mime: "text/html", source: "file:today-demo.html" },
    { name: "plan.md", mime: "text/plain", source: "file:plan.md" },
  ]);
  await rm(join(directory, "demos"), { recursive: true });
  await rm(join(directory, "plan.md"));
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  const read = await action(c, {
    kind: "read-attachment",
    sessionId: id,
    itemId: "named",
    index: 0,
  });
  expect(read.outcome.status === "ok" && read.outcome.attachment).toEqual({
    name: "today-demo.html",
    mime: "text/html",
    data: Buffer.from("<p>demo</p>").toString("base64"),
  });
});

it("keeps why a named file has no copy when the provider replays the reply after a restart", async () => {
  const { a, b, id } = await setup();
  const names = Array.from({ length: 9 }, (_, index) => `note-${index}.md`);
  for (const name of names) await writeFile(join(directory, name), name);
  const text = "Wrote " + names.join(", ") + ".";
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  providers[0]!.emit("item/completed", { item: { id: "many", type: "agentMessage", text } });
  providers[0]!.finish();
  const reply = async (socket: typeof a) => {
    const { outcome } = await action(socket, { kind: "read", sessionId: id });
    return outcome.status === "ok"
      ? outcome.conversation.items.find((item) => item.id === "many")
      : undefined;
  };
  const unkept = async (socket: typeof a) => (await reply(socket))?.unkept;
  const ninth = [{ source: "file:note-8.md", reason: "count" }];
  await expect.poll(() => unkept(a)).toEqual(ninth);
  const turnId = (await reply(a))!.turnId;
  a.disconnect();
  b.disconnect();
  await server!.close();
  const original = TestAgentProvider.prototype.request;
  vi.spyOn(TestAgentProvider.prototype, "request").mockImplementation(async function (
    this: TestAgentProvider,
    method,
    params,
  ) {
    const result = await original.call(this, method, params);
    if (method !== "thread/resume") return result;
    const thread = (result as { thread: { id: string } }).thread;
    return {
      thread: {
        ...thread,
        turns: [
          {
            id: turnId,
            status: "completed",
            items: [{ id: "many", type: "agentMessage", text }],
          },
        ],
      },
    };
  });
  const c = await open(await boot());
  await action(c, { kind: "send", sessionId: id, text: "again" });
  expect(await unkept(c)).toEqual(ninth);
});

it("forks saved downloads in reply order even when the provider replaces item IDs", async () => {
  const { a, id } = await setup();
  const path = join(directory, "version.zip");
  const text = "[Download](attachment:version.zip)";
  const versions = ["first", "second"];
  for (const version of versions) {
    await writeFile(path, version);
    await action(a, { kind: "send", sessionId: id, text: "hold" });
    providers[0]!.emit("item/completed", { item: { id: version, type: "agentMessage", text } });
    providers[0]!.finish();
    await expect.poll(() => a.agents[0]?.status).toBe("done");
  }
  await writeFile(path, "wrong");
  const original = TestAgentProvider.prototype.request;
  vi.spyOn(TestAgentProvider.prototype, "request").mockImplementation(async function (
    this: TestAgentProvider,
    method,
    params,
  ) {
    if (method === "thread/resume")
      return {
        thread: {
          id: "forked-thread",
          turns: versions.map((version) => ({
            id: "turn-" + version,
            status: "completed",
            items: [{ id: "new-" + version, type: "agentMessage", text }],
          })),
        },
      };
    return original.call(this, method, params);
  });
  await action(a, { kind: "fork-session", sessionId: id, expectedRevision: a.agents[0]!.revision });
  await expect.poll(() => a.agents.find((agent) => agent.id !== id)?.status).toBe("idle");
  const fork = a.agents.find((agent) => agent.id !== id)!;
  await rm(join(directory, "attachments", id), { recursive: true });
  await rm(path);
  for (const version of versions) {
    const result = await action(a, {
      kind: "read-attachment",
      sessionId: fork.id,
      itemId: "new-" + version,
      index: 0,
    });
    expect(result.outcome).toMatchObject({
      status: "ok",
      attachment: { data: Buffer.from(version).toString("base64") },
    });
  }
});

it("previews submitted attachments after restart without broadcasting the bytes in timeline items", async () => {
  const { a, b, id } = await setup();
  const requestId = randomUUID(),
    data = Buffer.from("# Attached document").toString("base64");
  await action(
    a,
    {
      kind: "send",
      sessionId: id,
      text: "Read the attachment",
      attachments: [{ name: "notes.md", mime: "text/markdown", data }],
    },
    requestId,
  );
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const read = await action(b, { kind: "read", sessionId: id });
  expect(
    read.outcome.status === "ok" && read.outcome.conversation.items.find((i) => i.kind === "user"),
  ).toMatchObject({
    text: "Read the attachment",
    attachments: [{ name: "notes.md", mime: "text/markdown" }],
  });
  expect(JSON.stringify(read)).not.toContain(data);
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  const result = await action(c, {
    kind: "read-attachment",
    sessionId: id,
    itemId: `prompt:${requestId}`,
    index: 0,
  });
  expect(result.outcome.status === "ok" && result.outcome.attachment).toEqual({
    name: "notes.md",
    mime: "text/markdown",
    data,
  });
  expect(
    (
      await action(c, {
        kind: "read-attachment",
        sessionId: id,
        itemId: `prompt:${requestId}`,
        index: 1,
      })
    ).outcome.status,
  ).toBe("error");
  expect(
    (await action(c, { kind: "read-attachment", sessionId: id, itemId: "/etc/passwd", index: 0 }))
      .outcome.status,
  ).toBe("error");
});
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);
it("sends any number of uploaded files, past the old size limit, and opens them after a restart", async () => {
  const { a, b, id } = await setup();
  const big = new Uint8Array(2 * 1024 * 1024 + 7).fill(65);
  const files = [
    { blob: new Blob([big]), name: "big.txt", mime: "text/plain" },
    { blob: new Blob([PIXEL]), name: "shot.png", mime: "image/png" },
    ...[1, 2, 3].map((n) => ({
      blob: new Blob([`note ${n}`]),
      name: `note-${n}.md`,
      mime: "text/markdown",
    })),
  ];
  const uploads: AgentUpload[] = [];
  for (const file of files)
    uploads.push(await a.upload(file.blob, { name: file.name, mime: file.mime }));
  const requestId = randomUUID();
  expect(
    (await action(a, { kind: "send", sessionId: id, text: "Read these", uploads }, requestId))
      .outcome.status,
  ).toBe("ok");
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(1);
  const { input } = providers[0]!.requests.find((r) => r.method === "turn/start")!.params as {
    input: { type: string; text?: string; path?: string }[];
  };
  const directoryOf = (index: number) =>
    join(directory, "attachments", id, uploads[index]!.uploadId);
  expect(input).toHaveLength(6);
  expect(input[2]).toEqual({ type: "localImage", path: join(directoryOf(1), "shot.png") });
  const bigPath = input[1]!.text!.split("Its file on this machine is: ")[1]!;
  expect(bigPath).toBe(join(directoryOf(0), "big.txt"));
  expect((await readFile(bigPath)).length).toBe(big.length);
  // The chat owns the files now; nothing is left waiting to be claimed.
  expect(await readdir(join(directory, "attachments", "uploads"))).toEqual([]);
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  const read = await action(b, { kind: "read", sessionId: id });
  const prompt =
    read.outcome.status === "ok" && read.outcome.conversation.items.find((i) => i.kind === "user");
  expect(prompt && prompt.attachments?.map((file) => file.name)).toEqual(
    files.map((file) => file.name),
  );
  a.disconnect();
  b.disconnect();
  await server!.close();
  const c = await open(await boot());
  const read2 = (index: number) =>
    action(c, { kind: "read-attachment", sessionId: id, itemId: `prompt:${requestId}`, index });
  const opened = await read2(0);
  if (opened.outcome.status !== "ok") throw new Error(opened.outcome.message);
  // Too large for the field older clients parse, so it comes in the one they ignore.
  expect(opened.outcome.attachment).toBeUndefined();
  expect(opened.outcome.file?.data).toBe(Buffer.from(big).toString("base64"));
  expect((await read2(1)).outcome).toMatchObject({
    status: "ok",
    attachment: { name: "shot.png", mime: "image/png", data: PIXEL.toString("base64") },
  });
  expect((await read2(5)).outcome.status).toBe("error");
});
/** The agents a client that does not declare attachment uploads is sent when it subscribes. */
function legacyAgents(url: string): Promise<AgentInfo[]> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${url.replace(/^http/, "ws")}${WS_PATH}`);
    const agents: AgentInfo[] = [];
    socket.addEventListener("open", () =>
      socket.send(
        JSON.stringify({
          type: "client.hello",
          protocolVersion: "v1",
          client: { kind: "test", name: "legacy", version: "0.0.0" },
          capabilities: ["agent-providers-v2"],
        }),
      ),
    );
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as DaemonMessage;
      if (message.type === "daemon.ready")
        socket.send(JSON.stringify({ type: "workspace.subscribe" }));
      if (message.type === "agent.state") agents.push(message.agent);
      if (message.type === "workspace.snapshot") {
        socket.close();
        resolve(agents);
      }
    });
    socket.addEventListener("error", () => reject(new Error("socket error")));
  });
}
it("steers and queues uploaded files, keeping only their references in the database", async () => {
  const { a, id, url } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
  await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
  const turnId = a.agents[0]!.turnId!;
  const shot = await a.upload(new Blob([PIXEL]), { name: "shot.png", mime: "image/png" });
  const direct = randomUUID();
  expect(
    (
      await action(
        a,
        { kind: "steer", sessionId: id, turnId, text: "look", uploads: [shot] },
        direct,
      )
    ).outcome.status,
  ).toBe("ok");
  // Several at once on one connection, as a composer uploads them.
  const many = await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      a.upload(new Blob([`file ${n}`]), { name: `f${n}.txt`, mime: "text/plain" }),
    ),
  );
  await action(a, { kind: "queue-add", sessionId: id, text: "", uploads: many });
  await expect.poll(() => a.agents[0]?.queue?.[0]?.attachments.length).toBe(5);
  // A client from before uploads parses three at most; it is sent the first three.
  const legacy = await legacyAgents(url);
  expect(legacy[0]?.queue?.[0]?.attachments.map((file) => file.name)).toEqual([
    "f1.txt",
    "f2.txt",
    "f3.txt",
  ]);
  expect(
    (
      await action(a, {
        kind: "read-attachment",
        sessionId: id,
        itemId: `steer:${direct}`,
        index: 0,
      })
    ).outcome,
  ).toMatchObject({ status: "ok", attachment: { data: PIXEL.toString("base64") } });
  const database = new DatabaseSync(join(directory, "state.db"), { readOnly: true });
  const kept = database.prepare("SELECT attachment FROM agent_item_images").all();
  database.close();
  expect(kept.map((row) => JSON.parse(String(row["attachment"])))).toEqual([shot]);
  providers[0]!.finish();
  await expect
    .poll(() => providers[0]!.requests.filter((r) => r.method === "turn/start").length)
    .toBe(2);
  const delivered = providers[0]!.requests.filter((r) => r.method === "turn/start")[1]!.params as {
    input: { text?: string }[];
  };
  expect(delivered.input.map((item) => item.text)).toEqual(
    many.map((upload) => expect.stringContaining(`attached "${upload.name}"`)),
  );
});
it("reports on /activity whether chats are working or waiting, and not when they are idle", async () => {
  const { a, id, url } = await setup();
  const activity = async () => (await fetch(new URL("/activity", url))).json();
  expect(await activity()).toEqual({ busy: false, agents: { working: 0, waiting: 0 } });
  await action(a, { kind: "send", sessionId: id, text: "hold" });
  await expect.poll(() => a.agents[0]?.status).toBe("working");
  expect(await activity()).toEqual({ busy: true, agents: { working: 1, waiting: 0 } });
  await action(a, { kind: "interrupt", sessionId: id, turnId: a.agents[0]!.turnId! });
  await expect.poll(() => a.agents[0]?.status).not.toBe("working");
  await action(a, { kind: "send", sessionId: id, text: "approve command" });
  await expect.poll(() => a.agents[0]?.status).toBe("needs_input");
  expect(await activity()).toEqual({ busy: true, agents: { working: 0, waiting: 1 } });
  await action(a, {
    kind: "respond",
    sessionId: id,
    pendingId: a.agents[0]!.pending[0]!.id,
    decision: "accept",
  });
  await expect.poll(() => a.agents[0]?.status).toBe("done");
  expect(await activity()).toEqual({ busy: false, agents: { working: 0, waiting: 0 } });
});

it("follows a turn the agent starts by itself after the last one finished", async () => {
  const { a, b, id } = await setup();
  await action(a, { kind: "send", sessionId: id, text: "hello" });
  await expect.poll(() => b.agents[0]?.status).toBe("done");
  const provider = providers[0]!;
  const turn = { id: "woken", status: "inProgress", items: [] };
  provider.emit("turn/started", { turnId: turn.id, turn });
  await expect.poll(() => b.agents[0]?.status).toBe("working");
  expect(b.agents[0]?.turnId).toBe(turn.id);
  // Messages queue behind it like behind any running turn.
  expect((await action(a, { kind: "send", sessionId: id, text: "next" })).outcome.status).toBe(
    "error",
  );
  provider.emit("item/completed", {
    turnId: turn.id,
    item: { id: "checks", type: "agentMessage", text: "All checks passed" },
  });
  provider.emit("turn/completed", {
    turnId: turn.id,
    turn: { ...turn, status: "completed", error: null },
  });
  await expect.poll(() => b.agents[0]?.status).toBe("done");
  expect(b.agents[0]?.attention?.kind).toBe("done");
  const result = await action(b, { kind: "read", sessionId: id });
  if (result.outcome.status !== "ok") throw new Error("read failed");
  expect(result.outcome.conversation.items.find((i) => i.id === "checks")).toMatchObject({
    turnId: turn.id,
    text: "All checks passed",
  });
});

it("opening a chat leaves its time alone, with or without messages", async () => {
  const { a, id } = await setup();
  const longAgo = "2020-01-02T03:04:05.000Z";
  // Restarts the daemon with the chat's time long past, so anything that writes it stands out.
  const restart = async (client: DaemonConnection) => {
    client.disconnect();
    await server?.close();
    const database = new DatabaseSync(join(directory, "state.db"));
    const row = database.prepare("SELECT info FROM agents WHERE id = ?").get(id);
    database
      .prepare("UPDATE agents SET info = ? WHERE id = ?")
      .run(JSON.stringify({ ...JSON.parse(String(row?.["info"])), updatedAt: longAgo }), id);
    database.close();
    return open(await boot());
  };
  // The first read of a chat starts its CLI, which also reports its models and controls.
  const openChat = async (client: DaemonConnection) => {
    expect((await action(client, { kind: "read", sessionId: id })).outcome.status).toBe("ok");
    const provider = providers.at(-1)!;
    provider.emit("session/models/updated", { models: [] });
    provider.emit("session/controls/updated", {
      controls: { modes: [], features: [], commands: [] },
    });
    expect((await action(client, { kind: "read", sessionId: id })).outcome.status).toBe("ok");
    expect(client.agents[0]?.updatedAt).toBe(longAgo);
  };

  // Empty, so it is given a new thread as it opens.
  const empty = await restart(a);
  await openChat(empty);

  // With messages, so its saved history replays as it opens.
  await action(empty, { kind: "send", sessionId: id, text: "hello" });
  await expect.poll(() => empty.agents[0]?.status).toBe("done");
  const filled = await restart(empty);
  await openChat(filled);

  // Sending is activity, and does move it.
  await action(filled, { kind: "send", sessionId: id, text: "again" });
  await expect.poll(() => filled.agents[0]?.status).toBe("done");
  expect(filled.agents[0]?.updatedAt).not.toBe(longAgo);
});

it.each([
  ["names its transcript entry", true],
  ["was sent before steers named their transcript entry", false],
])(
  "shows a steer Claude took after its turn once when history replays, when it %s",
  async (_, named) => {
    const { a, id } = await setup();
    await action(a, { kind: "send", sessionId: id, text: "hold the turn" });
    await expect.poll(() => a.agents[0]?.turnId?.startsWith("turn-")).toBe(true);
    const turnId = a.agents[0]!.turnId!;
    const provider = providers[0]!;
    // As the Claude provider does: the steer's transcript entry is tied to the steered turn.
    const request = provider.request.bind(provider);
    vi.spyOn(provider, "request").mockImplementation(async (method, params) => {
      if (method === "session/steer" && named)
        provider.emit("turn/nativeIdentity", { nativeTurnId: "steer-entry" });
      return request(method, params);
    });
    await action(a, { kind: "steer", sessionId: id, turnId, text: "no bold" });
    provider.finish("completed", turnId);
    await expect.poll(() => a.agents[0]?.status).toBe("done");
    a.disconnect();
    await server!.close();
    // Claude Code ran the steer as a turn of its own, so its transcript holds it as a prompt.
    const original = TestAgentProvider.prototype.request;
    vi.spyOn(TestAgentProvider.prototype, "request").mockImplementation(async function (
      this: TestAgentProvider,
      method,
      params,
    ) {
      if (method !== "thread/resume") return original.call(this, method, params);
      this.requests.push({ method, params });
      const prompt = (entry: string, text: string, reply: string) => ({
        id: entry,
        status: "completed",
        items: [
          { id: `user:${entry}`, type: "userMessage", content: [{ type: "text", text }] },
          { id: `reply:${entry}`, type: "agentMessage", text: reply },
        ],
      });
      return {
        thread: {
          id: this.threadId,
          turns: [
            prompt(turnId, "hold the turn", "Holding."),
            prompt(named ? "steer-entry" : "random-entry", "no bold", "Plain text from now on."),
          ],
        },
      };
    });
    const next = await open(await boot());
    await action(next, { kind: "send", sessionId: id, text: "Done logging into treg" });
    await expect.poll(() => next.agents[0]?.status).toBe("done");
    const read = await action(next, { kind: "read", sessionId: id });
    if (read.outcome.status !== "ok") throw new Error("read failed");
    expect(
      read.outcome.conversation.items.filter((i) => i.kind === "user").map((i) => i.text),
    ).toEqual(["hold the turn", "no bold", "Done logging into treg"]);
  },
);

it("lists the folders the agent CLIs were used in, newest first, only those that still exist", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  // This test's folders live in the temporary folder, which real discovery leaves out.
  vi.spyOn(TEMPORARY_FOLDERS, "roots").mockReturnValue([]);
  const { a } = await setup();
  await mkdir(join(directory, "kept"));
  await mkdir(join(directory, "older"));
  // Reported as Open folder names a workspace: by its real path (macOS's /var is /private/var).
  const kept = await realpath(join(directory, "kept")),
    older = await realpath(join(directory, "older"));
  TestAgentProvider.recentFolders = {
    codex: [
      { directory: older, updatedAt: "2026-11-01T00:00:00.000Z" },
      { directory: kept, updatedAt: "2026-11-02T00:00:00.000Z" },
      // Gone since, and the home folder that holds everything: neither is offered.
      { directory: join(directory, "removed"), updatedAt: "2026-11-05T00:00:00.000Z" },
      { directory: homedir(), updatedAt: "2026-11-06T00:00:00.000Z" },
    ],
    // The same folder from another CLI counts once, under the newest use.
    claude: [{ directory: kept, updatedAt: "2026-11-03T00:00:00.000Z" }],
  };
  try {
    const result = await a.requestProvider({ kind: "recent-folders" }, randomUUID());
    expect(result.outcome).toMatchObject({
      status: "ok",
      folders: [
        { directory: kept, provider: "claude", updatedAt: "2026-11-03T00:00:00.000Z" },
        { directory: older, provider: "codex", updatedAt: "2026-11-01T00:00:00.000Z" },
      ],
    });
  } finally {
    TestAgentProvider.recentFolders = {};
  }
});

it("offers neither the home folder nor temporary ones as projects", () => {
  const temporary = ["/tmp", "/private/var/folders"];
  expect(isProjectFolder("/Users/me/code/app", "/Users/me", temporary)).toBe(true);
  expect(isProjectFolder("/Users/me", "/Users/me", temporary)).toBe(false);
  expect(isProjectFolder("/", "/Users/me", temporary)).toBe(false);
  expect(isProjectFolder("/tmp/ask-check/work", "/Users/me", temporary)).toBe(false);
  expect(isProjectFolder("/private/var/folders/x/T/a", "/Users/me", temporary)).toBe(false);
  // Only inside a temporary root, not a folder whose name merely starts the same.
  expect(isProjectFolder("/tmpfiles/app", "/Users/me", temporary)).toBe(true);
  expect(isProjectFolder("C:\\Temp\\scratch", "C:\\Users\\me", ["C:\\Temp"])).toBe(false);
});

it("creates one private bot on the chosen harness and keeps its profile across turns and harness changes", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a, b, id } = await setup();
  const before = a.workspace!;
  const profile = { name: "editor", role: "Copy editor", instructions: "Check every draft." };
  const request: AgentOperation = {
    kind: "create-personal-bot",
    epoch: a.workspace!.epoch,
    profile,
    provider: "claude",
  };
  const botId = randomUUID();
  const first = await action(a, request, botId);
  if (first.outcome.status !== "ok") throw new Error(first.outcome.message);
  const sessionId = first.outcome.conversation.agent.id;
  const agent = () => a.agents.find((agent) => agent.id === sessionId)!;
  await expect.poll(() => agent()?.status).toBe("idle");
  expect(agent()).toMatchObject({ personalBot: { ...profile, id: botId }, provider: "claude" });
  expect(a.agents.find((item) => item.id === id)?.personalBot).toBeUndefined();
  expect((await action(b, request, botId)).outcome).toMatchObject({
    status: "ok",
    conversation: { agent: { id: sessionId } },
  });
  expect((await action(a, request)).outcome).toMatchObject({
    status: "error",
    message: expect.stringContaining("name"),
  });
  expect(a.workspace).toEqual(before);
  expect(agent().directory).not.toBe(before.projects[0]!.directory);
  expect(agent().projectId).not.toBe(before.projects[0]!.id);
  for (const text of ["First draft", "Second draft"]) {
    expect((await action(a, { kind: "send", sessionId, text })).outcome.status).toBe("ok");
    await expect.poll(() => agent().status).toBe("done");
    const turn = providers[1]!.requests.findLast((item) => item.method === "turn/start");
    expect(turn?.params).toMatchObject({
      input: [{ text: expect.stringContaining("Check every draft.") }],
    });
    expect(turn?.params).toMatchObject({ input: [{ text: expect.stringContaining(text) }] });
  }
  const switched = await action(a, {
    kind: "switch-provider",
    sessionId,
    provider: "codex",
    model: null,
    expectedRevision: agent().revision,
  });
  if (switched.outcome.status !== "ok") throw new Error(switched.outcome.message);
  const next = switched.outcome.conversation.agent.id;
  const current = () => b.agents.find((item) => item.id === next)!;
  await expect.poll(() => current()?.status).toBe("idle");
  expect(b.agents.filter((item) => item.personalBot)).toHaveLength(1);
  expect(current().personalBot?.id).toBe(botId);
  expect(agent().privateBotHistory).toBe(true);
  const fork = await action(b, {
    kind: "fork-session",
    sessionId: next,
    expectedRevision: current().revision,
  });
  expect(fork.outcome.status).toBe("error");
  expect(current().directory).toBe(agent().directory);
  expect(a.workspace).toEqual(before);
  expect(b.agents.filter((item) => item.personalBot)).toHaveLength(1);
  const edit = {
    kind: "edit-personal-bot",
    sessionId: next,
    expectedRevision: current().revision,
    profile: { ...profile, instructions: "Review release notes." },
  } as const;
  expect((await action(b, edit)).outcome.status).toBe("ok");
  expect((await action(b, { ...edit, profile: null })).outcome.status).toBe("error");
  expect(current().personalBot?.instructions).toBe("Review release notes.");
  expect(
    (await action(b, { ...edit, expectedRevision: current().revision, profile: null })).outcome
      .status,
  ).toBe("ok");
  expect(current().personalBot).toBeUndefined();
  expect(current().privateBotHistory).toBe(true);
});

it("keeps only the new chat addressable as the bot after /clear", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a } = await setup();
  const botId = randomUUID();
  const started = await action(
    a,
    {
      kind: "create-personal-bot",
      epoch: a.workspace!.epoch,
      provider: "codex",
      profile: { name: "writer", role: "", instructions: "Write clearly." },
    },
    botId,
  );
  if (started.outcome.status !== "ok") throw new Error(started.outcome.message);
  const sessionId = started.outcome.conversation.agent.id;
  const original = () => a.agents.find((agent) => agent.id === sessionId)!;
  await expect.poll(() => original()?.status).toBe("idle");
  const reset = await action(a, { kind: "send", sessionId, text: "/clear" });
  if (reset.outcome.status !== "ok") throw new Error(reset.outcome.message);
  const fresh = reset.outcome.conversation.agent;
  expect(fresh.id).not.toBe(sessionId);
  expect(fresh.personalBot?.id).toBe(botId);
  expect(original().personalBot).toBeUndefined();
  expect(original().privateBotHistory).toBe(true);
  expect(a.agents.filter((agent) => agent.personalBot)).toHaveLength(1);
});

it("keeps private bots with the same name separate across workspaces and profile edits", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a } = await setup();
  const profile = { name: "scribe", role: "", instructions: "Draft notes" };
  const request = {
    kind: "create-personal-bot" as const,
    epoch: a.workspace!.epoch,
    profile,
    provider: "claude",
  };
  expect((await action(a, request)).outcome.status).toBe("ok");
  const workspaceId = randomUUID();
  const result = await action(a, { ...request, workspaceId });
  if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
  const id = result.outcome.conversation.agent.id;
  const current = () => a.agents.find((agent) => agent.id === id);
  await expect.poll(() => current()?.status).toBe("idle");
  expect((await action(a, { ...request, workspaceId })).outcome.status).toBe("error");
  expect(
    (
      await action(a, {
        kind: "edit-personal-bot",
        sessionId: id,
        expectedRevision: current()!.revision,
        profile: { ...profile, role: "Editor" },
      })
    ).outcome.status,
  ).toBe("ok");
  await expect.poll(() => current()?.personalBot).toMatchObject({ workspaceId, role: "Editor" });
});

it("renames private bots in place, keeping the character and reserving names per workspace", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  const { a } = await setup();
  const profile = { name: "scribe", role: "Writer", instructions: "Draft notes" };
  const request = {
    kind: "create-personal-bot" as const,
    epoch: a.workspace!.epoch,
    profile,
    provider: "claude",
  };
  const workspaceId = randomUUID();
  const appearance = { seed: "custom" };
  const make = async (op: AgentOperation) => {
    const { outcome } = await action(a, op);
    if (outcome.status !== "ok") throw new Error(outcome.message);
    const id = outcome.conversation.agent.id;
    const current = () => a.agents.find((agent) => agent.id === id)!;
    await expect.poll(() => current()?.status).toBe("idle");
    return current;
  };
  const custom = await make({ ...request, workspaceId, profile: { ...profile, appearance } });
  const other = await make({ ...request, workspaceId, profile: { ...profile, name: "editor" } });
  const rename = async (agent: AgentInfo, name: string) =>
    (
      await action(a, {
        kind: "edit-personal-bot",
        sessionId: agent.id,
        expectedRevision: agent.revision,
        profile: { ...profile, name },
      })
    ).outcome;
  const before = custom();
  expect(await rename(before, "editor")).toMatchObject({
    status: "error",
    message: expect.stringContaining("name"),
  });
  expect(custom().personalBot).toEqual(before.personalBot);
  await make({ ...request, profile: { ...profile, name: "writer" } });
  expect((await rename(before, "writer")).status).toBe("ok");
  expect(custom().personalBot).toEqual({ ...before.personalBot, name: "writer", appearance });
  expect((await rename(other(), "scribe")).status).toBe("ok");
  expect((await rename(other(), "author")).status).toBe("ok");
  expect(other().personalBot).toMatchObject({ name: "author", appearance: { seed: "editor" } });
});

it("refuses to create a personal bot with a missing provider instead of using a different one", async () => {
  const { a } = await setup();
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(false);
  const result = await action(a, {
    kind: "create-personal-bot",
    epoch: a.workspace!.epoch,
    profile: { name: "editor", role: "", instructions: "Edit." },
    provider: "codex",
  });
  expect(result.outcome).toMatchObject({
    status: "error",
    message: expect.stringContaining("installed"),
  });
  expect(a.workspace!.projects[0]!.tabs).toHaveLength(1);
});

it("restarts with no open or closed workspace for a standalone personal bot", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  directory = await mkdtemp(join(tmpdir(), "concors-standalone-"));
  const client = await open(await boot());
  const started = await action(client, {
    kind: "create-personal-bot",
    provider: "codex",
    epoch: client.workspace!.epoch,
    profile: { name: "guide", role: "", instructions: "Answer questions." },
  });
  if (started.outcome.status !== "ok") throw new Error(started.outcome.message);
  const agent = started.outcome.conversation.agent;
  await expect.poll(() => client.agents[0]?.status).toBe("idle");
  client.disconnect();
  await server!.close();
  const next = await open(await boot());
  expect(next.workspace?.projects).toEqual([]);
  expect(next.workspace?.closedProjects ?? []).toEqual([]);
  expect(next.workspace?.supervisor).toBeUndefined();
  expect(next.agents[0]).toMatchObject({
    id: agent.id,
    projectId: agent.projectId,
    directory: agent.directory,
    personalBot: agent.personalBot,
  });
  expect(
    (await action(next, { kind: "send", sessionId: agent.id, text: "hello" })).outcome.status,
  ).toBe("ok");
  await expect.poll(() => next.agents[0]?.status).toBe("done");
});

it("carries a bot on by itself once its plan limit resets, unless its person cancels", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  vi.stubEnv("CONCORS_LIMIT_RESET_MARGIN_MS", "0");
  const { a, id } = await setup();
  const created = await action(a, {
    kind: "create-personal-bot",
    epoch: a.workspace!.epoch,
    profile: { name: "editor", role: "Copy editor", instructions: "Check every draft." },
    provider: "claude",
  });
  if (created.outcome.status !== "ok") throw new Error(created.outcome.message);
  const botId = created.outcome.conversation.agent.id;
  const agent = (sessionId = botId) => a.agents.find((agent) => agent.id === sessionId)!;
  await expect.poll(() => agent()?.status).toBe("idle");
  const users = async (sessionId = botId) => {
    const read = await action(a, { kind: "read", sessionId });
    if (read.outcome.status !== "ok") throw new Error(read.outcome.message);
    return read.outcome.conversation.items.filter((item) => item.kind === "user");
  };
  /** Runs a turn that the plan limit ends, as Claude reports it, resetting `wait` ms from now. */
  const limited = async (sessionId: string, text: string, wait: number) => {
    const sharing = { revision: 0, providers: ["codex" as const] };
    const sent = await a.requestAgent({ kind: "send", sessionId, text }, randomUUID(), sharing);
    expect(sent.outcome.status).toBe("ok");
    await expect.poll(() => agent(sessionId).status).toBe("working");
    const runtime = providers.findLast((p) => p.turnId === agent(sessionId).turnId)!;
    runtime.emit("account/limitReached", {
      resetsAt: new Date(Date.now() + wait).toISOString(),
    });
    runtime.finish("failed");
    await expect.poll(() => agent(sessionId).status).toBe("failed");
  };

  // A reset already past when the failed turn lands is not waited for, so the resets a bot is
  // carried on from are set far enough ahead for a slow runner.
  // Cancelled: the limit stays on the chat, and nothing is sent when it resets.
  await limited(botId, "hold one", 2000);
  expect(agent().limit?.continuesAt).toEqual(expect.any(String));
  expect(
    (await action(a, { kind: "cancel-limit-continue", sessionId: botId })).outcome.status,
  ).toBe("ok");
  expect(agent().limit).toMatchObject({ continuesAt: null });
  await new Promise((resolve) => setTimeout(resolve, 2300));
  expect(agent().status).toBe("failed");
  expect((await users()).at(-1)?.text).toBe("hold one");

  // Left alone: it is told to carry on, with the sharing its person approved still in place.
  await limited(botId, "hold two", 2000);
  expect((await users()).at(-1)?.text).toBe("hold two");
  await expect
    .poll(async () => (await users()).at(-1)?.text)
    .toBe("Continue from where you stopped.");
  expect(agent().limit ?? null).toBeNull();
  expect(agent().supervisorSharing).toEqual({ revision: 0, providers: ["codex"] });

  // A regular chat waits for its person.
  await limited(id, "hold three", 200);
  expect(agent(id).limit).toEqual({ resetsAt: expect.any(String) });
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(agent(id).status).toBe("failed");
  expect((await users(id)).at(-1)?.text).toBe("hold three");

  // Removing the subscription in use ends the wait: nobody chose the account it would carry on with.
  providers.findLast((p) => p.turnId === agent().turnId)!.finish();
  await expect.poll(() => agent().status).toBe("done");
  const provider = (operation: Parameters<typeof a.requestProvider>[0]) =>
    a.requestProvider(operation, randomUUID());
  const saved = await provider({
    kind: "save",
    config: {
      id: "claude-work",
      label: "Claude Work",
      engine: "claude",
      enabled: true,
      command: ["claude"],
      subscription: { nickname: "Work" },
    },
    expectedRevision: 0,
  });
  if (saved.outcome.status !== "ok") throw new Error(saved.outcome.message);
  const activated = await provider({
    kind: "activate",
    engine: "claude",
    id: "claude-work",
    expectedRevision: saved.outcome.revision,
  });
  if (activated.outcome.status !== "ok") throw new Error(activated.outcome.message);
  await limited(botId, "hold four", 60_000);
  expect(agent().limit?.continuesAt).toEqual(expect.any(String));
  const removed = await provider({
    kind: "remove",
    id: "claude-work",
    expectedRevision: activated.outcome.revision,
  });
  expect(removed.outcome.status).toBe("ok");
  expect(agent().limit).toEqual({ resetsAt: expect.any(String), continuesAt: null });

  // A carry-on that cannot be sent ends the wait and says why, instead of waiting for ever.
  const original = AgentManager.prototype.request;
  vi.spyOn(AgentManager.prototype, "request").mockImplementation(function (
    this: AgentManager,
    request,
    owner,
  ) {
    if (
      request.operation.kind === "send" &&
      request.operation.text === "Continue from where you stopped."
    )
      return Promise.resolve({
        type: "agent.result",
        requestId: request.requestId,
        outcome: { status: "error", message: "Reopen this chat to send messages." },
      });
    return original.call(this, request, owner);
  });
  await limited(botId, "hold five", 2000);
  await expect.poll(() => agent().error).toBe("Reopen this chat to send messages.");
  expect(agent().limit).toEqual({ resetsAt: expect.any(String), continuesAt: null });
  expect(agent().status).toBe("failed");
});
it("carries a Codex bot on from the reset its rate limits name, and leaves a regular chat", async () => {
  vi.spyOn(ProviderRegistry.prototype, "installed").mockReturnValue(true);
  vi.stubEnv("CONCORS_LIMIT_RESET_MARGIN_MS", "0");
  const { a, id } = await setup();
  const created = await action(a, {
    kind: "create-personal-bot",
    epoch: a.workspace!.epoch,
    profile: { name: "editor", role: "Copy editor", instructions: "Check every draft." },
    provider: "codex",
  });
  if (created.outcome.status !== "ok") throw new Error(created.outcome.message);
  const botId = created.outcome.conversation.agent.id;
  const agent = (sessionId = botId) => a.agents.find((agent) => agent.id === sessionId)!;
  await expect.poll(() => agent()?.status).toBe("idle");
  const last = async (sessionId: string) => {
    const read = await action(a, { kind: "read", sessionId });
    if (read.outcome.status !== "ok") throw new Error(read.outcome.message);
    return read.outcome.conversation.items.findLast((item) => item.kind === "user")?.text;
  };
  /** Runs a turn that fails as Codex's does at the limit, its session window full for `wait` ms. */
  const limited = async (sessionId: string, text: string, wait: number | null) => {
    const sent = await a.requestAgent({ kind: "send", sessionId, text }, randomUUID());
    expect(sent.outcome.status).toBe("ok");
    await expect.poll(() => agent(sessionId).status).toBe("working");
    const runtime = providers.findLast((p) => p.turnId === agent(sessionId).turnId)!;
    const usage = await runtime.planUsage();
    vi.spyOn(runtime, "planUsage").mockResolvedValue({
      ...usage,
      windows: usage.windows.map((window) =>
        window.id === "five-hour" && wait !== null
          ? { ...window, usedPercent: 100, resetsAt: new Date(Date.now() + wait).toISOString() }
          : window,
      ),
    });
    runtime.emit("turn/completed", {
      turn: {
        id: runtime.turnId,
        status: "failed",
        items: [],
        error: { message: "You've hit your usage limit.", codexErrorInfo: "usageLimitExceeded" },
      },
    });
    await expect.poll(() => agent(sessionId).status).toBe("failed");
  };

  // No window is full: the reset stays unknown and the bot waits for its person.
  await limited(botId, "hold one", null);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(agent().limit).toEqual({ resetsAt: null });

  await limited(botId, "hold two", 2000);
  await expect.poll(() => agent().limit?.continuesAt).toEqual(expect.any(String));
  await expect.poll(() => last(botId)).toBe("Continue from where you stopped.");

  // A regular chat learns the reset and still waits for its person.
  await limited(id, "hold three", 300);
  await expect.poll(() => agent(id).limit).toEqual({ resetsAt: expect.any(String) });
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(agent(id).status).toBe("failed");
  expect(await last(id)).toBe("hold three");
});
it("reads a Codex limit's reset as the latest among the windows used up", () => {
  const now = Date.parse("2027-01-01T10:00:00.000Z");
  const usage = (windows: [number | null, string | null][]) => ({
    provider: "codex",
    status: "available" as const,
    planLabel: null,
    message: null,
    windows: windows.map(([usedPercent, resetsAt], index) => ({
      id: String(index),
      label: String(index),
      usedPercent,
      resetsAt,
    })),
    fetchedAt: now,
  });
  const soon = "2027-01-01T12:40:00.000Z",
    later = "2027-01-04T00:00:00.000Z";
  expect(
    exhaustedReset(
      usage([
        [100, soon],
        [60, later],
      ]),
      now,
    ),
  ).toBe(soon);
  expect(
    exhaustedReset(
      usage([
        [100, soon],
        [100, later],
      ]),
      now,
    ),
  ).toBe(later);
  // Nothing full, a full window with no date, or a reset already past: no time to wait for.
  expect(
    exhaustedReset(
      usage([
        [99, soon],
        [null, later],
      ]),
      now,
    ),
  ).toBeNull();
  expect(
    exhaustedReset(
      usage([
        [100, soon],
        [100, null],
      ]),
      now,
    ),
  ).toBeNull();
  expect(exhaustedReset(usage([[100, "2027-01-01T09:00:00.000Z"]]), now)).toBeNull();
  expect(exhaustedReset({ ...usage([[100, soon]]), status: "unsupported" }, now)).toBeNull();
});
