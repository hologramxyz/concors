import { Readable, Writable } from "node:stream";
import {
  AgentSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type PromptRequest,
  type SessionNotification,
  type StopReason,
} from "@agentclientprotocol/sdk";
import { AcpProvider } from "./acp.ts";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer, type ServerResponse } from "node:http";
import { mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { query, Query, Options } from "@anthropic-ai/claude-agent-sdk";
import { canBypassPermissions, ClaudeProvider, isPlaceholderModel } from "./claude.ts";
import { OpenCodeProvider, resumableOpenCodeSessions } from "./opencode.ts";
import { PiProvider } from "./pi.ts";
import { launch } from "./launch.ts";
import { object, string, type ConversationProvider } from "./contract.ts";
import { AGENT_INSTRUCTIONS } from "../instructions.ts";

vi.mock("./launch.ts", () => ({ launch: vi.fn() }));
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.reverse()) await close();
  cleanup.length = 0;
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
const turn = {
  model: null,
  input: [{ type: "text", text: "hello" }],
  sandboxPolicy: { type: "workspaceWrite" },
};
const proposalServer = {
  name: "concors-next-steps",
  type: "http",
  url: "http://127.0.0.1:10001/mcp",
} as const;
const proposalInstruction = "Call propose_next_steps.";
const proposalBlock = {
  type: "text",
  text: "<concors-tools>\nCall propose_next_steps.\n</concors-tools>",
};
function observe(provider: ConversationProvider) {
  const notifications: { method: string; params: Record<string, unknown> }[] = [];
  const failures: Error[] = [];
  provider.onNotification((method, params) =>
    notifications.push({ method, params: object(params) }),
  );
  provider.onFailure((error) => failures.push(error));
  cleanup.push(() => provider.close());
  return { notifications, failures };
}
function child() {
  const process = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    signalCode: null as NodeJS.Signals | null,
    killed: false,
    kill() {
      if (!this.killed) {
        this.killed = true;
        this.signalCode = "SIGTERM";
        queueMicrotask(() => {
          process.emit("exit", null, "SIGTERM");
          process.emit("close", null, "SIGTERM");
        });
      }
      return true;
    },
  });
  return process as unknown as ChildProcessWithoutNullStreams;
}
it("does not offer Claude's bypass mode to root outside a sandbox", () => {
  expect(canBypassPermissions(1000, undefined)).toBe(true);
  expect(canBypassPermissions(undefined, undefined)).toBe(true);
  expect(canBypassPermissions(0, undefined)).toBe(false);
  expect(canBypassPermissions(0, "0")).toBe(false);
  expect(canBypassPermissions(0, "1")).toBe(true);
});
it("passes the next-step tool and instruction to the existing Claude Code turn", async () => {
  const createQuery = vi.fn((_: Parameters<typeof query>[0]) => {
    const messages = new PassThrough({ objectMode: true });
    return Object.assign(messages, {
      initializationResult: async () => ({ models: [] }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => messages.end(),
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(tmpdir(), vi.fn(), createQuery, vi.fn(), undefined, [
    proposalServer,
  ]);
  observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  const queryInput = createQuery.mock.calls[0]?.[0];
  expect(queryInput?.options?.mcpServers).toEqual({
    [proposalServer.name]: { type: "http", url: proposalServer.url },
  });
  await provider.request("turn/start", { ...turn, proposalInstruction });
  const prompt = queryInput?.prompt;
  if (!prompt || typeof prompt === "string") throw new Error("Expected a streaming prompt");
  expect((await prompt[Symbol.asyncIterator]().next()).value).toMatchObject({
    message: { role: "user", content: [proposalBlock, ...turn.input] },
  });
});
it("lets a Claude chat switch into bypass mode and back, starting in the default mode", async () => {
  vi.stubEnv("IS_SANDBOX", "1");
  let options: Options;
  let emit: (value: unknown) => void = () => undefined;
  const setPermissionMode = vi.fn(async () => undefined);
  const createQuery = vi.fn(({ options: inputOptions }: Parameters<typeof query>[0]) => {
    options = inputOptions!;
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => {
      messages.write(value);
    };
    return Object.assign(messages, {
      initializationResult: async () => ({ models: [] }),
      supportedModels: async () => [
        { value: "sonnet", displayName: "Sonnet", supportsAutoMode: true },
      ],
      getContextUsage: async () => ({ model: "sonnet" }),
      setModel: async () => undefined,
      setPermissionMode,
      interrupt: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  // Any launcher but the real one skips looking for a claude binary, which CI does not have.
  const provider = new ClaudeProvider(tmpdir(), async () => ({}), createQuery, vi.fn());
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  expect(options!.permissionMode).toBe("default");
  expect(options!.allowDangerouslySkipPermissions).toBe(true);
  // The flag only makes the mode available: nothing bypasses until a turn asks for it.
  await provider.request("model/list");
  const controls = object(await provider.request("session/controls"));
  expect((controls["modes"] as { id: string }[]).map((m) => m.id)).toEqual([
    "default",
    "plan",
    "acceptEdits",
    "auto",
    "bypassPermissions",
  ]);
  expect(setPermissionMode).not.toHaveBeenCalled();
  await provider.request("turn/start", { ...turn, nativeMode: "bypassPermissions" });
  expect(setPermissionMode).toHaveBeenLastCalledWith("bypassPermissions");
  emit({ type: "result", subtype: "success", is_error: false, result: "done" });
  await expect.poll(() => notifications.some((n) => n.method === "turn/completed")).toBe(true);
  await provider.request("turn/start", { ...turn, nativeMode: "default" });
  expect(setPermissionMode).toHaveBeenLastCalledWith("default");
});
it("maps Claude streaming and tool decisions, interrupts, and resumes the native session", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-adapter-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let options: Options;
  let emit: (value: unknown) => void = () => undefined;
  const interrupts = vi.fn(async () => undefined);
  const createQuery = vi.fn(({ options: inputOptions }: Parameters<typeof query>[0]) => {
    options = inputOptions!;
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => {
      messages.write(value);
    };
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default", resolvedModel: "claude-opus-5" }],
      }),
      supportedModels: async () => [
        {
          value: "claude-fable-5-1[1m]",
          displayName: "Fable",
          resolvedModel: "claude-fable-5-1",
        },
        { value: "sonnet", displayName: "Sonnet", resolvedModel: "claude-sonnet-5" },
      ],
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      interrupt: interrupts,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const input = vi.fn(async (): Promise<Record<string, unknown>> => ({ decision: "decline" }));
  const provider = new ClaudeProvider(directory, input, createQuery);
  const { notifications, failures } = observe(provider);
  await provider.initialize();
  const session = object(await provider.request("thread/start"));
  expect(session["model"]).toBe("claude-sonnet-5");
  expect(await provider.request("model/list")).toMatchObject({
    data: [
      { model: "claude-fable-5-1[1m]", resolvedModel: "claude-fable-5-1" },
      {
        model: "claude-fable-5",
        displayName: "Fable 5",
        resolvedModel: "claude-fable-5",
      },
      { model: "sonnet", resolvedModel: "claude-sonnet-5" },
    ],
  });
  await provider.request("turn/start", turn);
  expect(options!.permissionMode).toBe("default");
  emit({ type: "stream_event", event: { type: "message_start", message: { id: "a" } } });
  emit({
    type: "stream_event",
    event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hello" } },
  });
  emit({
    type: "assistant",
    message: { id: "a", model: "claude-opus-5-1", content: [{ type: "text", text: "Hello" }] },
  });
  await expect
    .poll(() =>
      notifications.some(
        (n) => n.method === "item/completed" && object(n.params["item"])["text"] === "Hello",
      ),
    )
    .toBe(true);
  expect(notifications).toContainEqual(
    expect.objectContaining({
      method: "session/model/updated",
      params: expect.objectContaining({ model: "claude-opus-5-1" }),
    }),
  );
  emit({
    type: "assistant",
    message: {
      id: "tasks-a",
      content: [
        {
          type: "tool_use",
          id: "todo",
          name: "TodoWrite",
          input: { todos: [{ content: "Verify native plans", status: "in_progress" }] },
        },
      ],
    },
  });
  emit({
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: "todo", content: "Updated" }] },
  });
  emit({
    type: "stream_event",
    event: {
      type: "content_block_delta",
      index: 1,
      delta: { type: "thinking_delta", thinking: "Checking results" },
    },
  });
  await expect
    .poll(() => notifications.some((n) => object(n.params["item"] ?? {})["type"] === "plan"))
    .toBe(true);
  expect(notifications.some((n) => JSON.stringify(n.params).includes("Checking results"))).toBe(
    true,
  );
  // Block 1 streamed; Claude Code then sends it alone, where it is block 0 of that entry.
  emit({
    type: "assistant",
    message: { id: "a", content: [{ type: "thinking", thinking: "Checking results" }] },
  });
  await expect
    .poll(() =>
      notifications.some(
        (n) => n.method === "item/completed" && object(n.params["item"])["type"] === "reasoning",
      ),
    )
    .toBe(true);
  expect(
    new Set(
      notifications
        .map((n) => object(n.params["item"] ?? {}))
        .filter((item) => item["type"] === "reasoning")
        .map((item) => item["id"]),
    ),
  ).toEqual(new Set(["a:thinking:0"]));
  const decision = await options!.canUseTool!(
    "Bash",
    { command: "echo test" },
    { signal: new AbortController().signal, toolUseID: "tool", requestId: "request" },
  );
  expect(decision?.behavior).toBe("deny");
  expect(input).toHaveBeenCalledOnce();
  input.mockResolvedValueOnce({ decision: "decline" });
  expect(
    (
      await options!.canUseTool!(
        "AskUserQuestion",
        { questions: [{ header: "Scope", question: "Where?", options: [] }] },
        { signal: new AbortController().signal, toolUseID: "q", requestId: "q" },
      )
    )?.behavior,
  ).toBe("deny");
  input.mockResolvedValueOnce({ decision: "accept", actionId: "implement" });
  expect(
    (
      await options!.canUseTool!(
        "ExitPlanMode",
        { plan: "## Plan\nReview tests" },
        { signal: new AbortController().signal, toolUseID: "plan", requestId: "plan" },
      )
    )?.behavior,
  ).toBe("allow");
  expect(input).toHaveBeenLastCalledWith(
    "item/commandExecution/requestApproval",
    expect.objectContaining({ approvalKind: "plan", plan: "## Plan\nReview tests" }),
    expect.any(String),
  );
  await provider.request("turn/interrupt");
  expect(interrupts).toHaveBeenCalledOnce();
  expect(
    object(notifications.findLast((n) => n.method === "turn/completed")!.params["turn"])["status"],
  ).toBe("interrupted");
  const threadId = object(session["thread"])["id"];
  await provider.request("thread/resume", { threadId });
  expect(options!.resume).toBe(threadId);
  await provider.request("command/execute", { ...turn, name: "compact", args: "Keep decisions" });
  emit({ type: "system", subtype: "status", status: "compacting" });
  emit({
    type: "system",
    subtype: "compact_boundary",
    uuid: "boundary",
    compact_metadata: { post_tokens: 123 },
  });
  emit({ type: "system", subtype: "compact_boundary", uuid: "boundary" });
  emit({ type: "result", is_error: false });
  await expect
    .poll(
      () =>
        notifications.filter(
          (n) =>
            n.method === "item/completed" &&
            object(n.params["item"])["type"] === "contextCompaction",
        ).length,
    )
    .toBe(1);
  expect(
    notifications.some(
      (n) =>
        n.method === "thread/tokenUsage/updated" &&
        object(object(n.params["tokenUsage"])["last"])["totalTokens"] === 123,
    ),
  ).toBe(true);
  expect(failures).toEqual([]);
});

it("leaves an unsaved Claude conversation to the caller and starts afresh after it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-missing-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  const opened: Options[] = [];
  const createQuery = vi.fn(({ options }: Parameters<typeof query>[0]) => {
    opened.push(options!);
    const messages = new PassThrough({ objectMode: true });
    const missing = new Error(
      `Claude Code returned an error result: No conversation found with session ID: ${options!.resume}`,
    );
    // Like the SDK, the stream fails before initialization is rejected.
    if (options!.resume) messages.destroy(missing);
    return Object.assign(messages, {
      initializationResult: async () => {
        if (options!.resume) throw missing;
        return { models: [{ value: "default", displayName: "Default" }] };
      },
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { failures } = observe(provider);
  await provider.initialize();
  await expect(provider.request("thread/resume", { threadId: "unsaved" })).rejects.toThrow(
    "No conversation found with session ID: unsaved",
  );
  const thread = object(object(await provider.request("thread/start"))["thread"]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(failures).toEqual([]);
  expect(opened.map((o) => o.resume ?? null)).toEqual([null, "unsaved", null]);
  expect(opened.map((o) => o.systemPrompt)).toEqual(
    Array(3).fill({ type: "preset", preset: "claude_code", append: AGENT_INSTRUCTIONS }),
  );
  expect(thread["id"]).toBe(opened[2]!.sessionId);
  expect(thread["id"]).not.toBe("unsaved");
});
it("resumes a Claude chat whose transcript is too large to read back, without its replay", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "concors-claude-large-")));
  const account = await realpath(await mkdtemp(join(tmpdir(), "concors-claude-account-")));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  cleanup.push(() => rm(account, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  // A long chat of screenshots, on a second account: 65 MB, sparse, so the test writes nothing.
  const threadId = "4b8686b9-7634-432b-b0a8-91460c0dcb15";
  const project = join(account, "projects", directory.replace(/[^a-zA-Z0-9]/g, "-"));
  await mkdir(project, { recursive: true });
  const transcript = await open(join(project, `${threadId}.jsonl`), "w");
  await transcript.truncate(65 * 1024 * 1024);
  await transcript.close();
  const opened: Options[] = [];
  const createQuery = vi.fn(({ options }: Parameters<typeof query>[0]) => {
    opened.push(options!);
    const messages = new PassThrough({ objectMode: true });
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery, launch, account);
  await provider.initialize();
  // Claude Code resumes from its own transcript; Concors only skips adding to the history it kept.
  const resumed = object(await provider.request("thread/resume", { threadId }));
  expect(object(resumed["thread"])).toMatchObject({ id: threadId, turns: [] });
  expect(opened.at(-1)?.resume).toBe(threadId);
  await provider.close();
});
it("forks a Claude chat whose transcript is too large to read, whole or before a turn", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "concors-claude-large-")));
  const account = await realpath(await mkdtemp(join(tmpdir(), "concors-claude-account-")));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  cleanup.push(() => rm(account, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  // Three turns, the second carrying a 65 MB screenshot, past what the daemon reads whole.
  const threadId = "4b8686b9-7634-432b-b0a8-91460c0dcb15";
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const screenshot = "A".repeat(65 * 1024 * 1024);
  const entry = (n: number, type: "user" | "assistant", content: unknown) =>
    JSON.stringify({
      type,
      uuid: id(n),
      parentUuid: n === 1 ? null : id(n - 1),
      sessionId: threadId,
      isSidechain: false,
      timestamp: "2026-12-06T12:00:00.000Z",
      message: { role: type, content },
    });
  const project = join(account, "projects", directory.replace(/[^a-zA-Z0-9]/g, "-"));
  await mkdir(project, { recursive: true });
  await writeFile(
    join(project, `${threadId}.jsonl`),
    [
      entry(1, "user", "Fix the composer"),
      entry(2, "assistant", [{ type: "text", text: "Done." }]),
      entry(3, "user", [
        { type: "text", text: "It still wraps" },
        { type: "image", source: { type: "base64", media_type: "image/png", data: screenshot } },
      ]),
      entry(4, "assistant", [{ type: "text", text: "Fixed the toolbar." }]),
      entry(5, "user", "Now the tests"),
      entry(6, "assistant", [{ type: "text", text: "They pass." }]),
    ].join("\n") + "\n",
  );
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery, launch, account);
  await provider.initialize();
  await provider.request("thread/resume", { threadId });
  const forked = async (params: Record<string, unknown> = {}) => {
    const thread = object(object(await provider.request("session/fork", params))["thread"]);
    const lines = (await readFile(join(project, `${string(thread["id"])}.jsonl`), "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string; forkedFrom?: { messageUuid: string } });
    return lines.flatMap((line) => (line.forkedFrom ? [line.forkedFrom.messageUuid] : []));
  };

  expect(await forked()).toEqual([1, 2, 3, 4, 5, 6].map(id));
  expect(await forked({ before: { nativeTurnId: id(5) } })).toEqual([1, 2, 3, 4].map(id));
  await expect(forked({ before: { nativeTurnId: id(9) } })).rejects.toThrow(
    "Claude Code no longer has that point in its transcript",
  );
  await provider.close();
});
it("offers only OpenCode conversations someone wrote in, in this directory", () => {
  const session = (id: string, extra: object = {}) => ({
    id,
    title: id,
    directory: "/repo",
    time: { created: 1000, updated: 2000 },
    ...extra,
  });
  expect(
    resumableOpenCodeSessions(
      [
        session("talked"),
        session("never-used", { time: { created: 1000, updated: 1000 } }),
        session("sub-agent", { parentID: "talked" }),
        session("elsewhere", { directory: "/other" }),
      ],
      "/repo",
    ),
  ).toEqual([
    { id: "talked", title: "talked", directory: "/repo", updatedAt: new Date(2000).toISOString() },
  ]);
});
it("reads OpenCode SSE deltas, scopes events, forwards decisions, and interrupts", async () => {
  let stream: ServerResponse;
  const requests: { path: string; body: unknown; auth: string | undefined }[] = [];
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, "http://localhost").pathname;
    if (path === "/event") {
      stream = res;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write('data: {"type":"server.connected","properties":{}}\n\n');
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += String(chunk);
    requests.push({ path, body: raw ? JSON.parse(raw) : null, auth: req.headers.authorization });
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        path === "/provider"
          ? {
              connected: ["own-account"],
              all: [
                { id: "own-account", models: { m: { id: "model", name: "My model" } } },
                { id: "unconnected", models: { x: { id: "hidden", name: "Hidden" } } },
              ],
            }
          : path.endsWith("/summarize")
            ? true
            : path === "/session"
              ? { id: "session" }
              : {},
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No address");
  vi.mocked(launch).mockImplementation(() => {
    const process = child();
    queueMicrotask(() =>
      process.stdout.push(`server listening on http://127.0.0.1:${address.port}\n`),
    );
    return process;
  });
  const input = vi.fn(async (): Promise<Record<string, unknown>> => ({ decision: "decline" }));
  const provider = new OpenCodeProvider(tmpdir(), input, launch, [proposalServer]);
  const { notifications, failures } = observe(provider);
  await provider.initialize();
  expect(await provider.request("model/list")).toMatchObject({
    data: [{ model: "own-account/model" }],
  });
  await provider.request("thread/start");
  await provider.request("turn/start", {
    ...turn,
    model: "own-account/model",
    proposalInstruction,
  });
  const config = vi.mocked(launch).mock.calls[0]?.[3]?.["OPENCODE_CONFIG_CONTENT"];
  expect(JSON.parse(config ?? "{}")).toMatchObject({
    mcp: { [proposalServer.name]: { type: "remote", url: proposalServer.url } },
  });
  expect(requests.find((request) => request.path.endsWith("/prompt_async"))?.body).toMatchObject({
    parts: [proposalBlock, ...turn.input],
  });
  const event = (type: string, properties: unknown) =>
    stream!.write(`data: ${JSON.stringify({ type, properties })}\n\n`);
  event("message.updated", {
    info: {
      sessionID: "session",
      id: "message",
      role: "assistant",
      providerID: "own-account",
      modelID: "model",
    },
  });
  await expect
    .poll(() =>
      notifications.some(
        (n) => n.method === "session/model/updated" && n.params["model"] === "own-account/model",
      ),
    )
    .toBe(true);
  event("message.part.updated", {
    part: { sessionID: "session", messageID: "message", id: "part", type: "text", text: "Hi" },
  });
  event("message.part.delta", {
    sessionID: "session",
    messageID: "message",
    partID: "part",
    field: "text",
    delta: " there",
  });
  event("permission.asked", {
    sessionID: "other-session",
    id: "ignore",
    permission: "bash",
    patterns: ["echo ignored"],
  });
  event("permission.asked", {
    sessionID: "session",
    id: "permission",
    permission: "bash",
    patterns: ["echo test"],
  });
  await expect
    .poll(() => requests.find((r) => r.path === "/permission/permission/reply")?.body)
    .toEqual({ reply: "reject" });
  expect(input).toHaveBeenCalledOnce();
  expect(
    notifications.some((n) => n.params["item"] && object(n.params["item"])["text"] === "Hi there"),
  ).toBe(true);
  expect(requests.every((r) => r.auth?.startsWith("Basic "))).toBe(true);
  // An event far over the old 2 MiB limit (a long tool output, an image as a data URL), written
  // in pieces and with CRLF line ends, arrives whole instead of ending the stream.
  const long = "x".repeat(3 * 1024 * 1024);
  const huge = `data: ${JSON.stringify({
    type: "message.part.updated",
    properties: {
      part: { sessionID: "session", messageID: "message", id: "long", type: "text", text: long },
    },
  })}\r\n\r\n`;
  for (let at = 0; at < huge.length; at += 256 * 1024)
    stream!.write(huge.slice(at, at + 256 * 1024));
  await expect
    .poll(() =>
      notifications.some((n) => n.params["item"] && object(n.params["item"])["text"] === long),
    )
    .toBe(true);
  input.mockResolvedValueOnce({ decision: "accept", actionId: "always" });
  event("permission.asked", {
    sessionID: "session",
    id: "always",
    permission: "bash",
    patterns: ["echo test"],
  });
  await expect
    .poll(() => requests.find((r) => r.path === "/permission/always/reply")?.body)
    .toEqual({ reply: "always" });
  input.mockResolvedValueOnce({ decision: "decline" });
  event("question.asked", {
    sessionID: "session",
    id: "question",
    questions: [{ header: "Scope", question: "Where?", options: [] }],
  });
  await expect.poll(() => requests.some((r) => r.path === "/question/question/reject")).toBe(true);
  event("todo.updated", {
    sessionID: "session",
    todos: [{ content: "Verify", status: "in_progress" }],
  });
  event("message.part.updated", {
    part: {
      sessionID: "session",
      messageID: "message",
      id: "thinking",
      type: "reasoning",
      text: "Checking ",
    },
  });
  event("message.part.delta", {
    sessionID: "session",
    partID: "thinking",
    field: "text",
    delta: "results",
  });
  await expect
    .poll(() => notifications.some((n) => JSON.stringify(n.params).includes("Checking results")))
    .toBe(true);
  expect(notifications.some((n) => object(n.params["item"] ?? {})["type"] === "plan")).toBe(true);
  await provider.request("turn/interrupt");
  expect(requests.some((r) => r.path === "/session/session/abort")).toBe(true);
  expect(
    object(notifications.findLast((n) => n.method === "turn/completed")!.params["turn"])["status"],
  ).toBe("interrupted");
  await provider.request("command/execute", {
    ...turn,
    model: "own-account/model",
    name: "compact",
  });
  await expect
    .poll(
      () =>
        notifications.filter(
          (n) =>
            n.method === "item/completed" &&
            object(n.params["item"])["type"] === "contextCompaction",
        ).length,
    )
    .toBe(1);
  expect(requests.find((r) => r.path.endsWith("/summarize"))?.body).toEqual({
    providerID: "own-account",
    modelID: "model",
  });
  expect(requests.filter((r) => r.path.endsWith("/prompt_async"))).toHaveLength(1);
  expect(failures).toEqual([]);
});

it("maps Pi JSONL, preserves editor forms, and ignores a cancelled pending dialog", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-pi-adapter-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  vi.stubEnv("CONCORS_DATA_DIR", directory);
  const commands: Record<string, unknown>[] = [];
  let process: ChildProcessWithoutNullStreams;
  vi.mocked(launch).mockImplementation(() => {
    process = child();
    const current = process;
    current.stdin.on("data", (chunk) => {
      const command = object(JSON.parse(String(chunk)));
      commands.push(command);
      if (command["id"] && command["type"] !== "extension_ui_response")
        queueMicrotask(() =>
          current.stdout.push(
            JSON.stringify({
              type: "response",
              id: command["id"],
              success: true,
              data:
                command["type"] === "get_available_models"
                  ? { models: [{ provider: "own", id: "model", name: "My model" }] }
                  : {},
            }) + "\n",
          ),
        );
    });
    return process;
  });
  let rejectDialog: (error: Error) => void = () => undefined;
  const input = vi
    .fn()
    .mockResolvedValueOnce({ decision: "decline" })
    .mockResolvedValueOnce({ answers: { value: { answers: ["  preserve indentation\n"] } } })
    .mockResolvedValueOnce({ decision: "decline" })
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectDialog = reject;
        }),
    );
  const provider = new PiProvider(directory, input);
  const { notifications, failures } = observe(provider);
  await provider.initialize();
  expect(await provider.request("model/list")).toMatchObject({ data: [{ model: "own/model" }] });
  const first = object(await provider.request("thread/start"));
  await provider.request("turn/start", { ...turn, model: "own/model" });
  const event = (value: unknown) => process!.stdout.push(JSON.stringify(value) + "\n");
  event({ type: "message_start" });
  event({
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", delta: "Hello Pi" },
  });
  event({
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "Hello Pi" }] },
  });
  event({
    type: "extension_ui_request",
    id: "first",
    method: "confirm",
    title: "Concors tool approval: read",
    message: "read",
  });
  await expect
    .poll(() => commands.find((c) => c["id"] === "first"))
    .toMatchObject({ type: "extension_ui_response", confirmed: false });
  event({
    type: "extension_ui_request",
    id: "editor",
    method: "editor",
    title: "Edit notes",
    prefill: "  initial notes\n",
  });
  await expect
    .poll(() => commands.find((c) => c["id"] === "editor"))
    .toMatchObject({ value: "  preserve indentation\n" });
  expect(input.mock.calls[1]?.[1]).toMatchObject({
    questions: [{ required: false, multiline: true, defaultValue: "  initial notes\n" }],
  });
  event({
    type: "extension_ui_request",
    id: "select",
    method: "select",
    title: "Choose target",
    options: ["One", "Two"],
  });
  await expect
    .poll(() => commands.find((c) => c["id"] === "select"))
    .toMatchObject({ cancelled: true });
  event({
    type: "extension_ui_request",
    id: "second",
    method: "confirm",
    title: "Read file?",
    message: "read",
  });
  await expect.poll(() => input.mock.calls.length).toBe(4);
  expect(input.mock.calls[3]?.[1]).toMatchObject({
    questions: [{ id: "confirm", allowOther: false, options: [{ label: "Yes" }, { label: "No" }] }],
  });
  await provider.request("turn/interrupt");
  rejectDialog(new Error("Turn interrupted"));
  await new Promise((resolve) => setImmediate(resolve));
  expect(
    object(notifications.findLast((n) => n.method === "turn/completed")!.params["turn"])["status"],
  ).toBe("interrupted");
  expect(
    notifications.some((n) => n.params["item"] && object(n.params["item"])["text"] === "Hello Pi"),
  ).toBe(true);
  expect(commands.some((c) => c["type"] === "set_model" && c["provider"] === "own")).toBe(true);
  await provider.request("thread/resume", { threadId: object(first["thread"])["id"] });
  expect(vi.mocked(launch).mock.calls.at(-1)![1]).toContain("--extension");
  await provider.request("command/execute", { ...turn, name: "compact", args: "Keep decisions" });
  await expect
    .poll(
      () =>
        notifications.filter(
          (n) =>
            n.method === "item/completed" &&
            object(n.params["item"])["type"] === "contextCompaction",
        ).length,
    )
    .toBe(1);
  expect(commands.find((c) => c["type"] === "compact")).toMatchObject({
    customInstructions: "Keep decisions",
  });
  expect(commands.filter((c) => c["type"] === "prompt")).toHaveLength(1);
  expect(failures).toEqual([]);
});

it("negotiates ACP controls, switches models, streams tools and respects native approval decisions", async () => {
  const process = child();
  const modes: string[] = [],
    models: string[] = [],
    prompts: unknown[] = [];
  const server = new AgentSideConnection(
    (client) => ({
      initialize: async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: { loadSession: true, promptCapabilities: { image: false } },
        authMethods: [],
      }),
      authenticate: async () => ({}),
      newSession: async (params) => {
        expect(params.mcpServers).toEqual([]);
        await client.sessionUpdate({
          sessionId: "acp-session",
          update: {
            sessionUpdate: "available_commands_update",
            availableCommands: [{ name: "compact", description: "Compact session" }],
          },
        });
        return {
          sessionId: "acp-session",
          models: {
            currentModelId: "model-a",
            availableModels: [
              { modelId: "model-a", name: "Model A" },
              { modelId: "model-b", name: "Model B" },
            ],
          },
          modes: {
            currentModeId: "ask",
            availableModes: [
              { id: "ask", name: "Ask" },
              { id: "plan", name: "Plan" },
            ],
          },
        };
      },
      setSessionMode: async (p) => {
        modes.push(p.modeId);
        return {};
      },
      unstable_setSessionModel: async (p) => {
        models.push(p.modelId);
        return {};
      },
      cancel: async () => {
        /* No prompt remains pending in this fixture. */
      },
      prompt: async (p) => {
        prompts.push(p.prompt);
        const outcome = await client.requestPermission({
          sessionId: p.sessionId,
          options: [
            { optionId: "yes", name: "Once", kind: "allow_once" },
            { optionId: "no", name: "No", kind: "reject_once" },
          ],
          toolCall: { toolCallId: "tool-1", title: "Read file", rawInput: { path: "README.md" } },
        });
        expect(outcome.outcome).toEqual({ outcome: "selected", optionId: "no" });
        await client.sessionUpdate({
          sessionId: p.sessionId,
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "read-without-input",
            title: "Read",
            kind: "read",
            status: "completed",
            content: [{ type: "content", content: { type: "text", text: "Native file body" } }],
          },
        });
        await client.sessionUpdate({
          sessionId: p.sessionId,
          update: {
            sessionUpdate: "plan",
            entries: [{ content: "Verify ACP", priority: "medium", status: "in_progress" }],
          },
        });
        await client.sessionUpdate({
          sessionId: p.sessionId,
          update: {
            sessionUpdate: "agent_thought_chunk",
            content: { type: "text", text: "Checking ACP results" },
          },
        });
        await client.sessionUpdate({
          sessionId: p.sessionId,
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "Understood." },
          },
        });
        return { stopReason: "end_turn" };
      },
    }),
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  void server;
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    {
      id: "fixture-acp",
      label: "Fixture",
      engine: "acp",
      command: ["fixture"],
      enabled: true,
      params: {
        mcpServers: [
          { name: "concors-schedules", type: "http", url: "http://127.0.0.1:10000/mcp" },
        ],
      },
    },
    () => process,
  );
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  expect(await provider.request("session/controls")).toMatchObject({
    compact: true,
    currentMode: "ask",
    modes: [{ id: "ask" }, { id: "plan" }],
  });
  expect(await provider.request("model/list")).toMatchObject({
    data: [{ model: "model-a", supportsImages: false }, { model: "model-b" }],
  });
  await provider.request("turn/start", { ...turn, model: "model-b", nativeMode: "plan" });
  await expect
    .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
    .toBe(1);
  expect(notifications.some((n) => object(n.params["item"] ?? {})["steps"])).toBe(true);
  expect(
    notifications.some((n) =>
      JSON.stringify(object(n.params["item"] ?? {})["summary"] ?? "").includes(
        "Checking ACP results",
      ),
    ),
  ).toBe(true);
  expect(models).toEqual(["model-b"]);
  expect(
    notifications.some((n) => object(n.params["item"] ?? {})["output"] === "Native file body"),
  ).toBe(true);
  expect(modes).toEqual(["plan"]);
  await provider.request("command/execute", { ...turn, name: "compact", args: "" });
  await expect
    .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
    .toBe(2);
  expect(prompts.at(-1)).toEqual([{ type: "text", text: "/compact" }]);
});

it("waits for OMP readiness, negotiates v2, and uses RPC UI approvals instead of unattended mode", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-omp-adapter-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  vi.stubEnv("CONCORS_DATA_DIR", directory);
  const commands: Record<string, unknown>[] = [];
  const launcher: typeof launch = (_provider, args) => {
    expect(args).toContain("rpc-ui");
    expect(args).toContain("always-ask");
    expect(args).not.toContain("yolo");
    const process = child();
    process.stdin.on("data", (chunk) => {
      const command = object(JSON.parse(String(chunk)));
      commands.push(command);
      process.stdout.push(
        JSON.stringify({
          id: command["id"],
          type: "response",
          success: true,
          data: command["type"] === "negotiate_protocol" ? { protocolVersion: 2 } : {},
        }) + "\n",
      );
    });
    queueMicrotask(() =>
      process.stdout.push(
        JSON.stringify({
          type: "ready",
          supportedProtocolVersions: [1, 2],
          maxFrameBytes: 1048576,
          maxReassembledFrameBytes: 67108864,
        }) + "\n",
      ),
    );
    return process;
  };
  const provider = new PiProvider(
    directory,
    async () => ({ decision: "decline" }),
    launcher,
    "omp",
  );
  observe(provider);
  await provider.initialize();
  expect(commands.map((c) => c["type"])).toEqual([
    "negotiate_protocol",
    "get_state",
    "get_available_commands",
  ]);
});

it("tells the user how to sign in when an ACP agent answers session/new with auth required", async () => {
  for (const [id, label, hint] of [
    [
      "antigravity",
      "Antigravity",
      "Connect your Google account, or run `agy acp --login` once on this machine.",
    ],
    ["fixture-acp", "Fixture", "Sign in with its CLI on this machine."],
  ] as const) {
    const process = child();
    new AgentSideConnection(
      () => ({
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => {
          throw RequestError.authRequired();
        },
        cancel: async () => {
          /* No session is ever created in this fixture. */
        },
        prompt: async () => ({ stopReason: "end_turn" as const }),
      }),
      ndJsonStream(
        Writable.toWeb(process.stdout as PassThrough),
        Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
      ),
    );
    const provider = new AcpProvider(
      tmpdir(),
      async () => ({ decision: "decline" }),
      { id, label, engine: "acp", command: ["fixture"], enabled: true },
      () => process,
    );
    observe(provider);
    await provider.initialize();
    await expect(provider.request("thread/start", {})).rejects.toThrow(
      `${label} requires authentication. ${hint}`,
    );
  }
});
it("offers Antigravity a Bypass permissions mode that allows each command, until left", async () => {
  // Antigravity's own modes, sent as a config option as agy 1.5 does; none skips every approval.
  // Bypass never runs in Auto, whose sandbox breaks commands such as headless Chrome.
  for (const [id, agyModes, base] of [
    ["antigravity", ["default", "accept-edits", "auto", "plan"], "accept-edits"],
    ["antigravity", ["default", "auto", "plan"], "default"],
    ["fixture-acp", ["default", "accept-edits", "auto", "plan"], ""],
  ] as const) {
    const process = child();
    let mode = "default";
    const set: string[] = [];
    const outcomes: unknown[] = [];
    const modeOption = () => ({
      id: "mode",
      name: "Mode",
      category: "mode" as const,
      type: "select" as const,
      currentValue: mode,
      options: agyModes.map((value) => ({ value, name: value })),
    });
    new AgentSideConnection(
      (client) => ({
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1", configOptions: [modeOption()] }),
        setSessionConfigOption: async (p) => {
          mode = String(p.value);
          set.push(mode);
          return { configOptions: [modeOption()] };
        },
        cancel: async () => {
          /* Turns finish on their own here. */
        },
        prompt: async (p) => {
          // The mode bypass runs in still asks before commands, which bypass then allows.
          const { outcome } = await client.requestPermission({
            sessionId: p.sessionId,
            options: [
              { optionId: "allow", name: "Allow", kind: "allow_once" },
              { optionId: "deny", name: "Deny", kind: "reject_once" },
            ],
            toolCall: { toolCallId: "rm", title: "rm build.log", rawInput: { CommandLine: "rm" } },
          });
          outcomes.push(outcome);
          return { stopReason: "end_turn" as const };
        },
      }),
      ndJsonStream(
        Writable.toWeb(process.stdout as PassThrough),
        Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
      ),
    );
    const asked: string[] = [];
    const provider = new AcpProvider(
      tmpdir(),
      async (method) => {
        asked.push(method);
        return { decision: "decline" };
      },
      { id, label: id, engine: "acp", command: ["fixture"], enabled: true },
      () => process,
    );
    const { notifications } = observe(provider);
    await provider.initialize();
    await provider.request("thread/start", {});
    const modes = () =>
      provider
        .request("session/controls")
        .then((c) => object(c))
        .then((c) => ({
          current: c["currentMode"],
          ids: (c["modes"] as { id: string }[]).map((m) => m.id),
        }));
    const completed = (count: number) =>
      expect
        .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
        .toBe(count);

    if (id === "fixture-acp") {
      // Only Antigravity is known to need it; another agent keeps exactly its own modes.
      expect(await modes()).toEqual({ current: "default", ids: [...agyModes] });
      continue;
    }
    expect(await modes()).toEqual({
      current: "default",
      ids: [...agyModes, "bypassPermissions"],
    });

    await provider.request("turn/start", { ...turn, nativeMode: "bypassPermissions" });
    await completed(1);
    // The chat starts in Default, so bypassing on that base switches nothing.
    const switched = base === "default" ? [] : [base];
    expect(set).toEqual(switched);
    expect(asked).toEqual([]);
    expect(outcomes).toEqual([{ outcome: "selected", optionId: "allow" }]);
    expect(await modes()).toMatchObject({ current: "bypassPermissions" });

    await provider.request("turn/start", { ...turn, nativeMode: "default" });
    await completed(2);
    expect(set).toEqual(base === "default" ? [] : [base, "default"]);
    expect(asked).toEqual(["item/commandExecution/requestApproval"]);
    expect(outcomes.at(-1)).toEqual({ outcome: "selected", optionId: "deny" });
    expect(await modes()).toMatchObject({ current: "default" });
  }
});
it("shows whether an Antigravity chat bills a Google plan or a Gemini API key", async () => {
  for (const [answer, billing] of [
    [
      "error: usage is not available with a Gemini API key; see https://aistudio.google.com/usage\n",
      { kind: "api", plan: null, source: "Gemini API key" },
    ],
    [
      JSON.stringify({ status: "SUCCESS", command: { data: { groups: [] } } }),
      { kind: "subscription", plan: null, source: null },
    ],
  ] as const) {
    const process = child();
    new AgentSideConnection(
      () => ({
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1" }),
        cancel: async () => {
          /* Not exercised. */
        },
        prompt: async () => ({ stopReason: "end_turn" as const }),
      }),
      ndJsonStream(
        Writable.toWeb(process.stdout as PassThrough),
        Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
      ),
    );
    // `agy usage --json`, as the account's own agy answers it.
    const asked: string[][] = [];
    const cli = ((_: string, args: string[]) => {
      asked.push(args);
      const usage = child();
      queueMicrotask(() => {
        (usage.stdout as PassThrough).end(answer);
        (usage.stderr as PassThrough).end();
        usage.emit("close", 0, null);
      });
      return usage;
    }) as unknown as typeof launch;
    const provider = new AcpProvider(
      tmpdir(),
      async () => ({ decision: "decline" }),
      { id: "antigravity", label: "Antigravity", engine: "acp", command: ["agy"], enabled: true },
      () => process,
      cli,
    );
    const { notifications } = observe(provider);
    await provider.initialize();
    await provider.request("thread/start", {});
    await expect
      .poll(
        () =>
          object(
            notifications.findLast((n) => n.method === "session/controls/updated")?.params[
              "controls"
            ],
          )["billing"],
      )
      .toEqual(billing);
    expect(asked).toEqual([["usage", "--json"]]);
    expect(object(await provider.request("session/controls"))["billing"]).toEqual(billing);
  }
});
it("starts a new Antigravity chat in the mode agy's own app would", async () => {
  // agy's rule since 1.5.25, which its ACP server leaves out: the Agent Mode saved in /config,
  // with an empty one meaning Default, else Auto wherever Auto is offered.
  const all = ["default", "accept-edits", "auto", "plan"];
  for (const [saved, offered, expected] of [
    [undefined, all, "auto"],
    ["", all, "default"],
    ["plan", all, "plan"],
    [undefined, ["default", "accept-edits", "plan"], "default"],
    ["auto", ["default", "accept-edits", "plan"], "default"],
  ] as const) {
    const home = await mkdtemp(join(tmpdir(), "agy-mode-"));
    cleanup.push(() => rm(home, { recursive: true, force: true }));
    if (saved !== undefined) {
      await mkdir(join(home, "antigravity-cli"));
      await writeFile(
        join(home, "antigravity-cli", "settings.json"),
        JSON.stringify({ agentMode: saved }),
      );
    }
    const process = child();
    let mode = "default";
    const modeOption = () => ({
      id: "mode",
      name: "Mode",
      category: "mode" as const,
      type: "select" as const,
      currentValue: mode,
      options: offered.map((value) => ({ value, name: value })),
    });
    new AgentSideConnection(
      () => ({
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1", configOptions: [modeOption()] }),
        setSessionConfigOption: async (p) => {
          mode = String(p.value);
          return { configOptions: [modeOption()] };
        },
        cancel: async () => {
          /* Not exercised. */
        },
        prompt: async () => ({ stopReason: "end_turn" as const }),
      }),
      ndJsonStream(
        Writable.toWeb(process.stdout as PassThrough),
        Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
      ),
    );
    const provider = new AcpProvider(
      tmpdir(),
      async () => ({ decision: "decline" }),
      { id: "antigravity", label: "Antigravity", engine: "acp", command: ["agy"], enabled: true },
      () => process,
      undefined,
      home,
    );
    observe(provider);
    await provider.initialize();
    await provider.request("thread/start", {});
    expect(mode).toBe(expected);
    expect(object(await provider.request("session/controls"))["currentMode"]).toBe(expected);
  }
});
it("steers Antigravity's running turn with a message sent while it works", async () => {
  // agy ends the running prompt as soon as another arrives, and carries the work on under it.
  for (const id of ["antigravity", "fixture-acp"]) {
    const process = child();
    const prompts: string[] = [];
    let supersede: () => void = Boolean;
    new AgentSideConnection(
      (client) => ({
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1" }),
        cancel: async () => {
          /* Not exercised. */
        },
        prompt: async (p: PromptRequest) => {
          const text = p.prompt.map((b) => (b.type === "text" ? b.text : "")).join("");
          prompts.push(text);
          const say = (words: string) =>
            client.sessionUpdate({
              sessionId: "s1",
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: words },
              },
            });
          if (prompts.length === 1) {
            supersede();
            await say("Working on it.");
            await new Promise<void>((resolve) => (supersede = resolve));
          } else {
            supersede();
            await say("Done, and BANANA.");
          }
          return { stopReason: "end_turn" as const };
        },
      }),
      ndJsonStream(
        Writable.toWeb(process.stdout as PassThrough),
        Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
      ),
    );
    const provider = new AcpProvider(
      tmpdir(),
      async () => ({ decision: "decline" }),
      { id, label: id, engine: "acp", command: ["fixture"], enabled: true },
      () => process,
    );
    const { notifications } = observe(provider);
    await provider.initialize();
    await provider.request("thread/start", {});
    const controls = object(await provider.request("session/controls"));
    if (id === "fixture-acp") {
      // ACP does not promise it, so another agent's follow-ups queue.
      expect(controls).toMatchObject({ steer: false, steerAttachments: false });
      continue;
    }
    expect(controls).toMatchObject({ steer: true, steerAttachments: true });
    const turnId = string(object(object(await provider.request("turn/start", turn))["turn"])["id"]);
    await expect.poll(() => prompts.length).toBe(1);
    await expect(
      provider.request("session/steer", {
        turnId: "another",
        input: [{ type: "text", text: "x" }],
      }),
    ).rejects.toThrow("only available during an active turn");
    await provider.request("session/steer", {
      turnId,
      input: [{ type: "text", text: "Also say BANANA." }],
    });
    await expect
      .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
      .toBe(1);
    expect(prompts).toEqual(["hello", "Also say BANANA."]);
    // agy saves the steer as a turn of its own; both map to this one, for a later replay.
    expect(
      notifications
        .filter((n) => n.method === "turn/nativeIdentity")
        .map((n) => n.params["nativeTurnId"]),
    ).toEqual(["acp:s1:1", "acp:s1:2"]);
    const messages = new Map<string, unknown>();
    for (const n of notifications.filter((n) => n.method === "item/completed")) {
      const item = object(n.params["item"]);
      if (item["type"] === "agentMessage") messages.set(string(item["id"]), item["text"]);
    }
    expect([...messages]).toEqual([
      ["acp:s1:1:message:1", "Working on it."],
      ["acp:s1:2:message:1", "Done, and BANANA."],
    ]);
  }
});
it("says why an Antigravity turn ended without a reply, instead of ending in silence", async () => {
  // Gemini sometimes ends a turn with only a thought, or declines: the chat looked like it hung.
  const process = child();
  const replies: (() => Promise<StopReason>)[] = [];
  new AgentSideConnection(
    (client) => {
      const update = (sessionUpdate: "agent_message_chunk" | "agent_thought_chunk", text: string) =>
        client.sessionUpdate({
          sessionId: "s1",
          update: { sessionUpdate, content: { type: "text", text } },
        });
      replies.push(
        async () => (await update("agent_thought_chunk", "Considering the request."), "end_turn"),
        async () => "refusal",
        async () => (await update("agent_message_chunk", "Part of an answer"), "max_tokens"),
        async () => (await update("agent_message_chunk", "Hello!"), "end_turn"),
      );
      return {
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1" }),
        cancel: async () => {
          /* Not exercised. */
        },
        prompt: async () => ({ stopReason: await replies.shift()!() }),
      };
    },
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    { id: "antigravity", label: "Antigravity", engine: "acp", command: ["fixture"], enabled: true },
    () => process,
  );
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start", {});
  const ends: unknown[] = [];
  for (let i = 0; i < 4; i++) {
    await provider.request("turn/start", turn);
    await expect
      .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
      .toBe(i + 1);
    const ended = object(
      notifications.filter((n) => n.method === "turn/completed")[i]!.params["turn"],
    );
    ends.push([ended["status"], object(ended["error"] ?? {})["message"]]);
  }
  expect(ends).toEqual([
    [
      "failed",
      "Antigravity's model sent back an empty reply. This is usually temporary on the model's side: send the message again, or switch model.",
    ],
    [
      "failed",
      "Antigravity's model declined to answer. Rephrase the message, or try another model.",
    ],
    [
      "failed",
      'Antigravity stopped because the reply reached the model\'s output limit. Send "continue" to carry on.',
    ],
    ["completed", undefined],
  ]);
});

it("gives up an Antigravity session whose process exited, so the next prompt resumes it", async () => {
  const process = child();
  new AgentSideConnection(
    () => ({
      initialize: async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {},
        authMethods: [],
      }),
      authenticate: async () => ({}),
      newSession: async () => ({ sessionId: "s1" }),
      cancel: async () => {
        /* Not exercised. */
      },
      // As agy's front answers once the worker serving the session dies.
      prompt: async () => {
        throw new RequestError(
          -32603,
          "The Antigravity process serving this session exited unexpectedly",
        );
      },
    }),
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    { id: "antigravity", label: "Antigravity", engine: "acp", command: ["fixture"], enabled: true },
    () => process,
  );
  const failures: string[] = [];
  provider.onFailure((error) => failures.push(error.message));
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start", {});
  await provider.request("turn/start", turn);
  await expect
    .poll(() => failures)
    .toEqual(["The Antigravity process serving this session exited unexpectedly"]);
  expect(
    object(notifications.find((n) => n.method === "turn/completed")!.params["turn"])["status"],
  ).toBe("failed");
});

it("shows Antigravity's sub-agents as sub-agent rows holding the steps each one took", async () => {
  // As agy 1.5.28 reports them: `invoke_subagent` returns at once, and each sub-agent's steps
  // come through the session under IDs prefixed with its own conversation's.
  const process = child();
  new AgentSideConnection(
    (client) => {
      const update = (u: Record<string, unknown>) =>
        client.sessionUpdate({ sessionId: "s1", update: u as SessionNotification["update"] });
      const invoke = async (id: string, role: string) => {
        const call = {
          toolCallId: id,
          kind: "other",
          title: "Run invoke_subagent",
          name: "invoke_subagent",
          rawInput: { Prompt: `${role}: count the files`, Role: role, TypeName: "self" },
        };
        await update({ ...call, sessionUpdate: "tool_call", status: "in_progress" });
        await update({ ...call, sessionUpdate: "tool_call_update", status: "completed" });
      };
      const step = async (id: string, command: string, status: string) =>
        update({
          sessionUpdate: status === "pending" ? "tool_call" : "tool_call_update",
          toolCallId: id,
          kind: "execute",
          name: "run_command",
          title: command,
          rawInput: { CommandLine: command },
          status,
        });
      return {
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: {},
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1" }),
        cancel: async () => {
          /* Not exercised. */
        },
        prompt: async () => {
          await invoke("call_a", "File Counter");
          await invoke("call_b", "Reviewer");
          await step("conv-a:call_1", "ls -la", "pending");
          await step("conv-b:call_1", "git diff", "pending");
          await step("conv-a:call_1", "ls -la", "completed");
          await step("conv-b:call_1", "git diff", "failed");
          await step("call_main", "echo main", "pending");
          await step("call_main", "echo main", "completed");
          await update({
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "There are 0 files." },
          });
          return { stopReason: "end_turn" as const };
        },
      };
    },
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "accept" }),
    { id: "antigravity", label: "Antigravity", engine: "acp", command: ["fixture"], enabled: true },
    () => process,
  );
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start", {});
  await provider.request("turn/start", turn);
  await expect
    .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
    .toBe(1);
  const items = notifications
    .filter((n) => n.method === "item/started" || n.method === "item/completed")
    .map((n) => object(n.params["item"]));
  const last = (id: string) => items.findLast((item) => item["id"] === id);
  // The main agent's own command stays in the conversation; the sub-agents' do not.
  expect(items.map((item) => item["id"])).not.toContain("conv-a:call_1");
  expect(items.map((item) => item["id"])).not.toContain("conv-b:call_1");
  expect(last("call_main")).toMatchObject({ type: "commandExecution" });
  // While they run, the row is live although each call returned at once.
  expect(items.find((item) => item["id"] === "call_a")).toMatchObject({
    type: "collabAgentToolCall",
    status: "inProgress",
    agentType: "File Counter",
  });
  // Nothing says which conversation a call started, so the turn's sub-agents share one row,
  // each conversation with the steps it took.
  expect(items.map((item) => item["id"])).not.toContain("call_b");
  expect(last("call_a")).toMatchObject({
    type: "collabAgentToolCall",
    agentType: "2 sub-agents",
    prompt: "File Counter, Reviewer",
    receiverThreadIds: ["conv-a", "conv-b"],
    agentsStates: { "conv-a": { status: "completed" }, "conv-b": { status: "completed" } },
    activity: [
      { title: "run_command", text: "ls -la", status: "completed", childId: "conv-a" },
      { title: "run_command", text: "git diff", status: "failed", childId: "conv-b" },
    ],
    status: "completed",
  });
  expect(
    notifications.filter(
      (n) => n.method === "item/completed" && object(n.params["item"])["id"] === "call_a",
    ),
  ).toHaveLength(1);
});

it("numbers a resumed Antigravity session's turns after those the chat already showed", async () => {
  // agy replays a prompt that got no reply and the one after it as consecutive user messages,
  // with nothing between them, so the replay counts one turn where the chat showed two.
  const process = child();
  new AgentSideConnection(
    (client) => {
      const update = (u: Record<string, unknown>) =>
        client.sessionUpdate({ sessionId: "s1", update: u as SessionNotification["update"] });
      return {
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: { loadSession: true },
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async () => ({ sessionId: "s1" }),
        loadSession: async () => {
          for (const text of ["Write an essay", "Reply exactly: BRAVO"])
            await update({ sessionUpdate: "user_message_chunk", content: { type: "text", text } });
          await update({
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "BRAVO" },
          });
          return {};
        },
        cancel: async () => {
          /* Not exercised. */
        },
        prompt: async () => {
          await update({
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "DELTA" },
          });
          return { stopReason: "end_turn" as const };
        },
      };
    },
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    { id: "antigravity", label: "Antigravity", engine: "acp", command: ["fixture"], enabled: true },
    () => process,
  );
  const { notifications } = observe(provider);
  await provider.initialize();
  const resumed = object(await provider.request("thread/resume", { threadId: "s1", turnFloor: 2 }));
  expect(object(resumed["thread"])["turns"]).toHaveLength(1);
  await provider.request("turn/start", turn);
  await expect
    .poll(() => notifications.filter((n) => n.method === "turn/completed").length)
    .toBe(1);
  expect(notifications.find((n) => n.method === "turn/nativeIdentity")?.params).toMatchObject({
    nativeTurnId: "acp:s1:3",
  });
  expect(
    notifications
      .filter((n) => n.method === "item/completed")
      .map((n) => object(n.params["item"]))
      .find((item) => item["type"] === "agentMessage"),
  ).toMatchObject({ id: "acp:s1:3:message:1", text: "DELTA" });
});

it("learns every Antigravity model's efforts, not only the one agy starts on", async () => {
  const process = child();
  const efforts: Record<string, { options: string[]; current: string }> = {
    "gemini-4-hydrogen": { options: ["low", "medium", "high", "xhigh"], current: "high" },
    "gemini-4-neon": { options: ["low", "medium", "high"], current: "low" },
  };
  let model = "gemini-4-hydrogen";
  const configOptions = () => [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select" as const,
      currentValue: model,
      options: [...Object.keys(efforts), "claude-locked"].map((value) => ({ value, name: value })),
    },
    {
      id: "thought_level",
      name: "Effort",
      category: "thought_level",
      type: "select" as const,
      currentValue: efforts[model]?.current ?? "high",
      options: (efforts[model]?.options ?? []).map((value) => ({ value, name: value })),
    },
  ];
  const switched: string[] = [];
  new AgentSideConnection(
    () => ({
      initialize: async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {},
        authMethods: [],
      }),
      authenticate: async () => ({}),
      newSession: async () => ({ sessionId: "probe", configOptions: configOptions() }),
      setSessionConfigOption: async (p) => {
        // A model this account may not use refuses to be chosen.
        if (p.value === "claude-locked") throw new Error("Not available on this plan");
        switched.push(String(p.value));
        model = String(p.value);
        return { configOptions: configOptions() };
      },
      cancel: async () => undefined,
      prompt: async () => ({ stopReason: "end_turn" as const }),
    }),
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    {
      id: "antigravity",
      label: "Antigravity",
      engine: "acp",
      command: ["agy", "acp"],
      enabled: true,
    },
    () => process,
  );
  observe(provider);
  await provider.initialize();
  await provider.request("thread/start", {});
  const listed = object(await provider.request("model/list", {}));
  const models = (
    listed["data"] as {
      model: string;
      supportedReasoningEfforts: { reasoningEffort: string }[];
      defaultReasoningEffort: string | null;
    }[]
  ).map((m) => ({
    id: m.model,
    efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort),
    default: m.defaultReasoningEffort,
  }));
  expect(models).toEqual([
    { id: "gemini-4-hydrogen", efforts: ["low", "medium", "high", "xhigh"], default: "high" },
    { id: "gemini-4-neon", efforts: ["low", "medium", "high"], default: "low" },
    { id: "claude-locked", efforts: [], default: null },
  ]);
  // The session is left on the model it started with, and asks each model once.
  expect(model).toBe("gemini-4-hydrogen");
  await provider.request("model/list", {});
  expect(switched).toEqual(["gemini-4-neon", "gemini-4-hydrogen"]);
});
for (const http of [true, false]) {
  it(`passes Antigravity the task tool and instruction only with HTTP MCP (http=${http})`, async () => {
    const process = child();
    const prompts: unknown[] = [];
    let servers: unknown;
    new AgentSideConnection(
      () => ({
        initialize: async () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: { mcpCapabilities: { http } },
          authMethods: [],
        }),
        authenticate: async () => ({}),
        newSession: async (params) => {
          servers = params.mcpServers;
          return { sessionId: "s" };
        },
        cancel: async () => undefined,
        prompt: async (p) => {
          prompts.push(p.prompt);
          return { stopReason: "end_turn" as const };
        },
      }),
      ndJsonStream(
        Writable.toWeb(process.stdout as PassThrough),
        Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
      ),
    );
    const provider = new AcpProvider(
      tmpdir(),
      async () => ({ decision: "decline" }),
      {
        id: "antigravity",
        label: "Antigravity",
        engine: "acp",
        command: ["agy", "acp"],
        enabled: true,
        params: { mcpServers: [proposalServer] },
      },
      () => process,
    );
    observe(provider);
    await provider.initialize();
    await provider.request("thread/start", {});
    expect(servers).toEqual(http ? [{ ...proposalServer, headers: [] }] : []);
    await provider.request("turn/start", { ...turn, proposalInstruction });
    await expect.poll(() => prompts).toEqual([http ? [proposalBlock, ...turn.input] : turn.input]);
  });
}
it("lists the MCP servers an Antigravity chat started with, and those it needs reloading for", async () => {
  const gemini = await mkdtemp(join(tmpdir(), "concors-agy-mcp-"));
  cleanup.push(() => rm(gemini, { recursive: true, force: true }));
  await mkdir(join(gemini, "config"));
  const own = (servers: Record<string, object>) =>
    writeFile(join(gemini, "config", "mcp_config.json"), JSON.stringify({ mcpServers: servers }));
  await own({
    ava: { serverUrl: "https://ava.example.test/mcp" },
    off: { command: "x", disabled: true },
  });
  const process = child();
  new AgentSideConnection(
    () => ({
      initialize: async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
        authMethods: [],
      }),
      authenticate: async () => ({}),
      newSession: async () => ({ sessionId: "s" }),
      cancel: async () => undefined,
      prompt: async () => ({ stopReason: "end_turn" as const }),
    }),
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    {
      id: "antigravity",
      label: "Antigravity",
      engine: "acp",
      command: ["agy", "acp"],
      enabled: true,
      params: {
        mcpServers: [{ name: "machine", type: "http", url: "https://machine.example.test/mcp" }],
      },
    },
    () => process,
    undefined,
    gemini,
  );
  observe(provider);
  await provider.initialize();
  expect(object(await provider.request("session/controls"))["mcpStatus"]).toBe(true);
  await provider.request("thread/start", {});
  // Added while the chat runs, as Tong's agent did: agy reads its servers only as it starts.
  await own({
    ava: { serverUrl: "https://ava.example.test/mcp" },
    off: { command: "x", disabled: true },
    slack: { serverUrl: "https://mcp.slack.com/mcp" },
  });
  expect(await provider.request("mcp/status")).toEqual({
    servers: [
      { name: "machine", status: "configured" },
      { name: "ava", status: "configured" },
      { name: "off", status: "disabled" },
      { name: "slack", status: "reload" },
    ],
  });
});
it("recovers ACP turns with stable chunk identities instead of appending duplicate replay items", async () => {
  const process = child();
  new AgentSideConnection(
    (client) => ({
      initialize: async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: { loadSession: true },
        authMethods: [],
      }),
      authenticate: async () => ({}),
      newSession: async () => ({ sessionId: "saved" }),
      cancel: async () => {
        /* No active prompt in this replay fixture. */
      },
      prompt: async () => ({ stopReason: "end_turn" as const }),
      loadSession: async (p) => {
        for (let i = 0; i < 2; i++) {
          await client.sessionUpdate({
            sessionId: p.sessionId,
            update: {
              sessionUpdate: "user_message_chunk",
              content: { type: "text", text: "same prompt" },
            },
          });
          for (const text of ["Hello ", "again"])
            await client.sessionUpdate({
              sessionId: p.sessionId,
              update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
            });
        }
        return {};
      },
    }),
    ndJsonStream(
      Writable.toWeb(process.stdout as PassThrough),
      Readable.toWeb(process.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  const provider = new AcpProvider(
    tmpdir(),
    async () => ({ decision: "decline" }),
    { id: "fixture-acp", label: "Fixture", engine: "acp", command: ["fixture"], enabled: true },
    () => process,
  );
  observe(provider);
  await provider.initialize();
  const first = await provider.request("thread/resume", { threadId: "saved" });
  const second = await provider.request("thread/resume", { threadId: "saved" });
  expect(second).toEqual(first);
  const turns = object(object(first)["thread"])["turns"] as {
    id: string;
    items: { text?: string }[];
  }[];
  expect(turns).toHaveLength(2);
  expect(turns[0]?.id).not.toBe(turns[1]?.id);
  expect(turns.map((t) => t.items.length)).toEqual([2, 2]);
  expect(turns.map((t) => t.items[1]?.text)).toEqual(["Hello again", "Hello again"]);
});
it("shows a Claude sub-agent's tool calls as steps of the call that started it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-subagent-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let emit: (value: unknown) => void = () => undefined;
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => messages.write(value);
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  await provider.request("turn/start", turn);
  emit({
    type: "assistant",
    message: {
      id: "a",
      content: [
        {
          type: "tool_use",
          id: "task",
          name: "Agent",
          input: { description: "Survey the tests", subagent_type: "Explore", prompt: "Look" },
        },
      ],
    },
  });
  // The CLI names the sub-agent's conversation as it starts, long before the call's result does.
  emit({
    type: "system",
    subtype: "task_started",
    task_id: "a1b2c3d4",
    tool_use_id: "task",
    task_type: "local_agent",
    spawn_depth: 1,
    description: "Survey the tests",
  });
  // A sub-agent the sub-agent starts stays one of its steps.
  emit({
    type: "system",
    subtype: "task_started",
    task_id: "nested-agent",
    tool_use_id: "grep",
    task_type: "local_agent",
    spawn_depth: 2,
    description: "Nested",
  });
  emit({
    type: "assistant",
    parent_tool_use_id: "task",
    message: {
      id: "nested",
      content: [
        { type: "text", text: "Reading the suite" },
        { type: "tool_use", id: "read", name: "Read", input: { file_path: "/repo/a.test.ts" } },
        { type: "tool_use", id: "grep", name: "Grep", input: { pattern: "describe\\(" } },
      ],
    },
  });
  emit({
    type: "user",
    parent_tool_use_id: "task",
    message: { content: [{ type: "tool_result", tool_use_id: "read", content: "ok" }] },
  });
  const items = () =>
    notifications.filter((n) => n.method.startsWith("item/")).map((n) => object(n.params["item"]));
  const latest = () =>
    items()
      .filter((item) => item["id"] === "task")
      .at(-1);
  await expect
    .poll(() => latest())
    .toMatchObject({
      type: "collabAgentToolCall",
      agentType: "Explore",
      prompt: "Survey the tests",
      status: "inProgress",
      receiverThreadIds: ["a1b2c3d4"],
      agentsStates: { a1b2c3d4: { status: "running" } },
      activity: [
        { id: "read", title: "Read", text: "/repo/a.test.ts", status: "completed" },
        { id: "grep", title: "Grep", text: "describe\\(", status: "running" },
      ],
    });
  // Nothing the sub-agent did joins the main conversation as its own item.
  const ids = items().map((item) => item["id"]);
  expect(ids).not.toContain("read");
  expect(ids).not.toContain("grep");
  expect(items().some((item) => item["type"] === "subAgentActivity")).toBe(false);

  emit({
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: "task", content: "Found 12 tests" }] },
  });
  await expect.poll(() => latest()?.["status"]).toBe("completed");
  expect(latest()?.["activity"]).toHaveLength(2);
  expect(latest()?.["receiverThreadIds"]).toEqual(["a1b2c3d4"]);
  expect(items().some((item) => JSON.stringify(item).includes("nested-agent"))).toBe(false);
});

it("keeps a Claude sub-agent sent to the background live in its turn until it reports back", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-background-agent-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let emit: (value: unknown) => void = () => undefined;
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => messages.write(value);
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  const started = object(await provider.request("turn/start", turn));
  const turnId = object(started["turn"])["id"];
  // The order Claude Code 2.1 streams a background sub-agent in: its call answers at once, the
  // turn ends, and only then does the sub-agent work and report back, starting a turn of its own.
  emit({
    type: "assistant",
    message: {
      id: "a",
      content: [
        {
          type: "tool_use",
          id: "task",
          name: "Agent",
          input: { description: "probe", run_in_background: true, prompt: "Sleep" },
        },
      ],
    },
  });
  emit({
    type: "system",
    subtype: "task_started",
    task_id: "agent-1",
    tool_use_id: "task",
    task_type: "local_agent",
    spawn_depth: 1,
  });
  emit({
    type: "user",
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: "task",
          content: [{ type: "text", text: "Async agent launched successfully. (internal)" }],
        },
      ],
    },
    tool_use_result: { isAsync: true, status: "async_launched", agentId: "agent-1" },
  });
  emit({ type: "assistant", message: { id: "b", content: [{ type: "text", text: "launched" }] } });
  emit({ type: "result", subtype: "success", result: "launched", modelUsage: {} });
  const methods = () => notifications.map((n) => n.method);
  await expect.poll(() => methods()).toContain("turn/completed");
  emit({
    type: "assistant",
    parent_tool_use_id: "task",
    message: {
      id: "c",
      content: [{ type: "tool_use", id: "bash", name: "Bash", input: { command: "sleep 15" } }],
    },
  });
  emit({
    type: "user",
    parent_tool_use_id: "task",
    message: { content: [{ type: "tool_result", tool_use_id: "bash", content: "done" }] },
  });
  emit({
    type: "assistant",
    parent_tool_use_id: "task",
    message: { id: "d", content: [{ type: "text", text: "finished" }] },
  });
  const rows = () =>
    notifications
      .filter((n) => n.method.startsWith("item/") && object(n.params["item"])["id"] === "task")
      .map((n) => ({ method: n.method, turnId: n.params["turnId"], ...object(n.params["item"]) }));
  await expect
    .poll(() => rows().at(-1))
    .toMatchObject({
      method: "item/started",
      turnId,
      background: true,
      receiverThreadIds: ["agent-1"],
      agentsStates: { "agent-1": { status: "running", message: "finished" } },
      activity: [{ id: "bash", title: "Bash", status: "completed" }],
    });
  // The launch notice is meant for the model; the row never shows it as a result.
  expect(JSON.stringify(rows())).not.toContain("Async agent launched");
  expect(rows().some((row) => row.method === "item/completed")).toBe(false);

  emit({
    type: "system",
    subtype: "task_notification",
    task_id: "agent-1",
    tool_use_id: "task",
    status: "completed",
    summary: "finished",
  });
  await expect
    .poll(() => rows().at(-1))
    .toMatchObject({
      method: "item/completed",
      turnId,
      background: true,
      agentsStates: { "agent-1": { status: "completed", message: "finished" } },
    });
  // Claude then answers the report in a turn of its own.
  emit({ type: "system", subtype: "init", model: "claude-sonnet-5" });
  await expect.poll(() => methods().filter((method) => method === "turn/started")).toHaveLength(2);
});

it("shows a failed Claude tool call as failed and carries on with the turn", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-failed-tool-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let emit: (value: unknown) => void = () => undefined;
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => messages.write(value);
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  await provider.request("turn/start", turn);
  emit({
    type: "assistant",
    message: {
      id: "a",
      content: [{ type: "tool_use", id: "bash", name: "Bash", input: { command: "ls /missing" } }],
    },
  });
  // What Claude Code 2.1 streams for a failed tool: the result details are the error text.
  emit({
    type: "user",
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: "bash",
          is_error: true,
          content: "Exit code 1\nls: /missing: No such file or directory",
        },
      ],
    },
    tool_use_result: "Error: Exit code 1\nls: /missing: No such file or directory",
  });
  emit({
    type: "assistant",
    message: { id: "b", content: [{ type: "text", text: "It is gone." }] },
  });
  emit({ type: "result", subtype: "success", result: "It is gone.", modelUsage: {} });
  await expect.poll(() => notifications.map((n) => n.method)).toContain("turn/completed");
  const item = (id: string) =>
    notifications
      .filter((n) => n.method === "item/completed" && object(n.params["item"])["id"] === id)
      .map((n) => object(n.params["item"]))
      .at(-1);
  expect(item("bash")).toMatchObject({ status: "failed" });
  expect(item("b")).toMatchObject({ type: "agentMessage", text: "It is gone." });
  expect(JSON.stringify(notifications)).not.toContain("expected record");
});

it("steers a running Claude turn with a message Claude reads at its next step", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-steer-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  const prompts: unknown[] = [];
  const createQuery = vi.fn(({ prompt }: Parameters<typeof query>[0]) => {
    void (async () => {
      for await (const message of prompt as AsyncIterable<unknown>) prompts.push(message);
    })();
    const messages = new PassThrough({ objectMode: true });
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  await provider.initialize();
  await provider.request("thread/start");
  expect(object(await provider.request("session/controls"))["steer"]).toBe(true);
  const started = object(await provider.request("turn/start", turn));
  const turnId = object(started["turn"])["id"];
  await expect(
    provider.request("session/steer", { turnId: "another-turn", text: "Too late" }),
  ).rejects.toThrow(/active turn/);
  const notifications: { method: string; params: Record<string, unknown> }[] = [];
  provider.onNotification((method, params) =>
    notifications.push({ method, params: object(params) }),
  );
  await provider.request("session/steer", { turnId, text: "Focus on the parser" });
  await expect.poll(() => prompts).toHaveLength(2);
  expect(prompts[1]).toMatchObject({
    type: "user",
    priority: "next",
    parent_tool_use_id: null,
    message: { role: "user", content: [{ type: "text", text: "Focus on the parser" }] },
  });
  // A steer that lands after the turn ends is saved as a prompt of its own, under this uuid; tied
  // to the steered turn, a replay of the transcript does not show it a second time.
  const uuid = object(prompts[1])["uuid"];
  expect(uuid).toMatch(/^[0-9a-f-]{36}$/);
  expect(uuid).not.toBe(turnId);
  expect(notifications).toContainEqual({
    method: "turn/nativeIdentity",
    params: expect.objectContaining({ nativeTurnId: uuid, turnId }),
  });
  // A steered message carries its attachments as a sent one does: images as image blocks.
  expect(object(await provider.request("session/controls"))["steerAttachments"]).toBe(true);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
    "base64",
  );
  await writeFile(join(directory, "shot.png"), png);
  await provider.request("session/steer", {
    turnId,
    text: "i mean for this",
    input: [
      { type: "text", text: "i mean for this" },
      { type: "localImage", path: join(directory, "shot.png") },
    ],
  });
  await expect.poll(() => prompts).toHaveLength(3);
  expect(prompts[2]).toMatchObject({
    priority: "next",
    message: {
      content: [
        { type: "text", text: "i mean for this" },
        {
          type: "image",
          source: { type: "base64", media_type: "image/png", data: png.toString("base64") },
        },
      ],
    },
  });
});

it("reports a Claude plan limit beside the turn so the chat can offer another account", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-limit-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let emit: (value: unknown) => void = () => undefined;
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => messages.write(value);
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  await provider.request("turn/start", turn);
  const limits = () => notifications.filter((n) => n.method === "account/limitReached");

  // Approaching a limit is not reaching it.
  emit({
    type: "rate_limit_event",
    rate_limit_info: { status: "allowed_warning", resetsAt: 1_900_000_000, utilization: 0.9 },
  });
  emit({
    type: "rate_limit_event",
    rate_limit_info: { status: "rejected", resetsAt: 1_900_000_000 },
  });
  await expect.poll(() => limits()).toHaveLength(1);
  expect(limits()[0]?.params["resetsAt"]).toBe(new Date(1_900_000_000_000).toISOString());

  // Claude's own limit reply keeps the reset time the event gave.
  emit({
    type: "assistant",
    error: "rate_limit",
    message: { id: "limit", content: [{ type: "text", text: "You've hit your limit" }] },
  });
  await expect.poll(() => limits()).toHaveLength(2);
  expect(limits()[1]?.params["resetsAt"]).toBe(new Date(1_900_000_000_000).toISOString());

  // A refused account (an expired sign-in) asks to sign in again, apart from any limit.
  emit({
    type: "assistant",
    error: "authentication_failed",
    message: {
      id: "auth",
      content: [{ type: "text", text: "Failed to authenticate: OAuth session expired" }],
    },
  });
  await expect
    .poll(() => notifications.filter((n) => n.method === "account/signInExpired"))
    .toHaveLength(1);
  expect(limits()).toHaveLength(2);
});

it("shows the turn Claude starts by itself when a background task reports back", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-background-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let emit: (value: unknown) => void = () => undefined;
  const prompts: unknown[] = [];
  const createQuery = vi.fn(({ prompt }: Parameters<typeof query>[0]) => {
    void (async () => {
      for await (const message of prompt as AsyncIterable<unknown>) prompts.push(message);
    })();
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => messages.write(value);
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  const started = object(await provider.request("turn/start", turn));
  const first = object(started["turn"])["id"];
  emit({ type: "system", subtype: "init", model: "claude-opus-5-5" });
  emit({
    type: "assistant",
    message: { id: "waiting", content: [{ type: "text", text: "Waiting on the checks" }] },
  });
  emit({ type: "result", subtype: "success", result: "Waiting on the checks" });
  const turns = (method: string) =>
    notifications.filter((n) => n.method === method).map((n) => object(n.params["turn"]));
  await expect.poll(() => turns("turn/completed").map((t) => t["id"])).toEqual([first]);

  // Nothing is reported while Claude waits, and the background task finishing is not a turn yet.
  emit({ type: "system", subtype: "task_notification", task_id: "checks", status: "completed" });
  emit({ type: "system", subtype: "init", model: "claude-opus-5-5" });
  emit({
    type: "assistant",
    message: { id: "passed", content: [{ type: "text", text: "All checks passed" }] },
  });
  await expect.poll(() => turns("turn/started")).toHaveLength(2);
  const second = turns("turn/started")[1]?.["id"];
  expect(second).not.toBe(first);
  await expect
    .poll(() =>
      notifications
        .filter((n) => n.method === "item/completed")
        .map((n) => [n.params["turnId"], object(n.params["item"])["text"]]),
    )
    .toContainEqual([second, "All checks passed"]);

  // A message sent as Claude woke up waits behind its turn instead of failing.
  expect(object(object(await provider.request("turn/start", turn))["turn"])["id"]).toBe(second);
  await expect.poll(() => prompts).toHaveLength(2);
  emit({ type: "result", subtype: "success", result: "All checks passed" });
  await expect
    .poll(() => turns("turn/completed").map((t) => [t["id"], t["status"]]))
    .toEqual([
      [first, "completed"],
      [second, "completed"],
    ]);

  // Its reply then arrives as the next turn Claude starts.
  emit({ type: "system", subtype: "init", model: "claude-opus-5-5" });
  await expect.poll(() => turns("turn/started")).toHaveLength(3);
  // A sub-agent starting is part of the turn, not a new one.
  emit({ type: "system", subtype: "init", parent_tool_use_id: "task", model: "claude-opus-5-5" });
  emit({ type: "result", subtype: "success", result: "Done" });
  await expect.poll(() => turns("turn/completed")).toHaveLength(3);
  emit({ type: "system", subtype: "init", parent_tool_use_id: "task", model: "claude-opus-5-5" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(turns("turn/started")).toHaveLength(3);
});

it("signs in to Claude MCP servers through Claude Code's own sign-in calls", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-mcp-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  const calls: unknown[][] = [];
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-sonnet-5" }),
      setModel: async () => undefined,
      setPermissionMode: async () => undefined,
      // As Claude Code answers: a claude.ai connector signs in on claude.ai, another server's
      // page returns to a port on the machine.
      mcpAuthenticate: async (server: string) => {
        calls.push(["authenticate", server]);
        return server === "claude.ai Gmail"
          ? { authUrl: "https://claude.ai/start-auth/gmail", callbackExpected: false }
          : { authUrl: "https://figma.example/oauth", callbackExpected: true, callbackPort: 53771 };
      },
      mcpSubmitOAuthCallbackUrl: async (server: string, url: string) => {
        calls.push(["callback", server, url]);
        if (!url.includes("state=right")) throw new Error("OAuth state mismatch");
        return {};
      },
      reconnectMcpServer: async (server: string) => void calls.push(["reconnect", server]),
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  await provider.initialize();
  await provider.request("thread/start");
  expect(object(await provider.request("session/controls"))["mcpSignIn"]).toBe(true);
  expect(await provider.request("mcp/authenticate", { server: "claude.ai Gmail" })).toEqual({
    url: "https://claude.ai/start-auth/gmail",
    callback: false,
  });
  expect(await provider.request("mcp/authenticate", { server: "figma" })).toEqual({
    url: "https://figma.example/oauth",
    callback: true,
  });
  await expect(
    provider.request("mcp/oauthCallback", {
      server: "figma",
      callbackUrl: "http://localhost:53771/callback?code=c&state=wrong",
    }),
  ).rejects.toThrow(/did not finish signing in to figma.*state mismatch/);
  await provider.request("mcp/oauthCallback", {
    server: "figma",
    callbackUrl: "http://localhost:53771/callback?code=c&state=right",
  });
  await provider.request("mcp/reconnect", { server: "claude.ai Gmail" });
  expect(calls.map((call) => call.slice(0, 2).join(" "))).toEqual([
    "authenticate claude.ai Gmail",
    "authenticate figma",
    "callback figma",
    "callback figma",
    "reconnect claude.ai Gmail",
  ]);
});

it("never takes Claude Code's <synthetic> model for the chat's, and recovers a chat that did", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-claude-synthetic-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, process.platform === "win32" ? "claude.cmd" : "claude"), "", {
    mode: 0o755,
  });
  vi.stubEnv("PATH", directory);
  let emit: (value: unknown) => void = () => undefined;
  const models: (string | undefined)[] = [];
  const createQuery = vi.fn(() => {
    const messages = new PassThrough({ objectMode: true });
    emit = (value) => messages.write(value);
    return Object.assign(messages, {
      initializationResult: async () => ({
        models: [{ value: "default", displayName: "Default" }],
      }),
      getContextUsage: async () => ({ model: "claude-opus-5-5" }),
      setModel: async (model?: string) => void models.push(model),
      setPermissionMode: async () => undefined,
      close: () => {
        messages.end();
      },
    }) as unknown as Query;
  });
  const provider = new ClaudeProvider(directory, vi.fn(), createQuery);
  const { notifications } = observe(provider);
  await provider.initialize();
  await provider.request("thread/start");
  await provider.request("turn/start", turn);
  // The limit message Claude Code writes itself.
  emit({
    type: "assistant",
    error: "rate_limit",
    message: {
      id: "limit",
      model: "<synthetic>",
      content: [{ type: "text", text: "You've hit your 5-hour limit" }],
    },
  });
  await expect.poll(() => notifications.some((n) => n.method === "item/completed")).toBe(true);
  expect(
    notifications.filter((n) => n.method === "session/model/updated").map((n) => n.params["model"]),
  ).not.toContain("<synthetic>");
  // A chat that took it before this fix sends it back: the default model is used instead.
  emit({ type: "result", subtype: "success", result: "", modelUsage: {} });
  await expect.poll(() => notifications.some((n) => n.method === "turn/completed")).toBe(true);
  await provider.request("turn/start", { ...turn, model: "<synthetic>" });
  expect(models.at(-1)).toBeUndefined();
});

it("recognises placeholder model names, and only those", () => {
  expect(isPlaceholderModel("<synthetic>")).toBe(true);
  expect(isPlaceholderModel(" <synthetic> ")).toBe(true);
  expect(isPlaceholderModel("claude-opus-5-5")).toBe(false);
  expect(isPlaceholderModel("opus")).toBe(false);
  expect(isPlaceholderModel("claude-fable-5-1[1m]")).toBe(false);
});

it("puts the reason Claude Code gave on stderr into its bare exit error", async () => {
  const { explainExit } = await import("./claude.ts");
  const exit = new Error("Claude Code process exited with code 1");
  const explained = explainExit(
    exit,
    "warning: something minor\nNo conversation found with session ID: abc\n\n",
  ) as Error;
  expect(explained.message).toBe(
    "Claude Code process exited with code 1: No conversation found with session ID: abc",
  );
  expect(explainExit(exit, "")).toBe(exit);
  const other = new Error("Prompt is too long");
  expect(explainExit(other, "ignored")).toBe(other);
});
