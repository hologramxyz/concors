import { describe, expect, it, vi } from "vitest";
import { createProtocolRelay, type RelayConnection } from "./protocol-relay.ts";
import type { DaemonMessage } from "@concors/protocol";

const id = "11111111-1111-4111-8111-111111111111";
const hello = {
  type: "client.hello",
  protocolVersion: "v1",
  client: { kind: "mobile", name: "ui", version: "0.1.0" },
};
function setup(beforeSend?: Parameters<typeof createProtocolRelay>[2]) {
  const off = vi.fn();
  const dictation: { current?: Parameters<RelayConnection["onDictation"]>[0] } = {};
  const connection: RelayConnection = {
    state: {
      status: "ready",
      daemon: { protocolVersion: "v1", daemonVersion: "1", status: "ready" },
    },
    workspace: {
      schemaVersion: 1,
      machineId: id,
      epoch: id,
      revision: 1,
      projects: [],
      selection: null,
    },
    terminals: [],
    agents: [],
    subscribeWorkspace: vi.fn(() => off),
    onAgent: vi.fn(() => off),
    onSchedules: vi.fn(() => off),
    onTriggers: vi.fn(() => off),
    requestTrigger: vi.fn<RelayConnection["requestTrigger"]>(async (_, requestId) => ({
      type: "trigger.result",
      requestId,
      outcome: { status: "ok", triggers: [] },
    })),
    requestSupervisor: vi.fn<RelayConnection["requestSupervisor"]>(async (_, requestId) => ({
      type: "supervisor.result",
      requestId,
      outcome: { status: "ok", deliveries: [] },
    })),
    requestSchedule: vi.fn<RelayConnection["requestSchedule"]>(async (_, requestId) => ({
      type: "schedule.result",
      requestId,
      outcome: { status: "ok", schedules: [] },
    })),
    onTerminal: vi.fn(() => off),
    subscribeProjectSetups: vi.fn(() => off),
    subscribeHostUsage: vi.fn(() => off),
    executeWorkspace: vi.fn<RelayConnection["executeWorkspace"]>(async (command) => ({
      type: "workspace.result",
      commandId: command.commandId,
      outcome: { status: "rejected", code: "INVALID_OPERATION", message: "fixture" },
    })),
    requestWatch: vi.fn<RelayConnection["requestWatch"]>(async () => ({ kind: "revoked" })),
    requestAgent: vi.fn<RelayConnection["requestAgent"]>(async (_, requestId) => ({
      type: "agent.result",
      requestId,
      outcome: { status: "error", message: "fixture" },
    })),
    requestProject: vi.fn<RelayConnection["requestProject"]>(async (_, requestId) => ({
      type: "project.result",
      requestId,
      outcome: { status: "error", message: "fixture" },
    })),
    requestThemes: vi.fn<RelayConnection["requestThemes"]>(async (requestId) => ({
      type: "theme.result",
      requestId,
      catalog: { directory: "/themes", themes: [], issues: [] },
    })),
    requestProvider: vi.fn<RelayConnection["requestProvider"]>(async (_, requestId) => ({
      type: "provider.result",
      requestId,
      outcome: { status: "error", message: "fixture" },
    })),
    requestFile: vi.fn<RelayConnection["requestFile"]>(async (_, requestId) => ({
      type: "file.result",
      requestId,
      outcome: { status: "error", message: "fixture" },
    })),
    requestTerminal: vi.fn<RelayConnection["requestTerminal"]>(async (_, requestId) => ({
      type: "terminal.result",
      requestId,
      outcome: { status: "ok", sessions: [] },
    })),
    sendTerminalInput: vi.fn(),
    requestResource: vi.fn<RelayConnection["requestResource"]>(async (_, requestId) => ({
      type: "resource.result",
      requestId,
      outcome: { status: "error", message: "fixture" },
    })),
    requestPullRequests: vi.fn<RelayConnection["requestPullRequests"]>(async (_, requestId) => ({
      type: "pull-request.result",
      requestId,
      outcome: { status: "signed-out", message: "fixture" },
    })),
    requestGit: vi.fn<RelayConnection["requestGit"]>(async (_, requestId) => ({
      type: "git.result",
      requestId,
      outcome: { status: "no-repository" },
    })),
    onUpload: vi.fn(() => off),
    requestUpload: vi.fn<RelayConnection["requestUpload"]>(async (_, requestId) => ({
      type: "upload.result",
      requestId,
      outcome: { status: "ok" },
    })),
    sendUploadChunk: vi.fn(),
    onDictation: vi.fn<RelayConnection["onDictation"]>((listener) => {
      dictation.current = listener;
      return off;
    }),
    requestDictation: vi.fn<RelayConnection["requestDictation"]>(async (_, requestId) => ({
      type: "dictation.result",
      requestId,
      outcome: { status: "ok", model: { state: "ready" } },
    })),
    sendDictationAudio: vi.fn(),
  };
  const messages: DaemonMessage[] = [];
  const relay = createProtocolRelay(connection, (message) => messages.push(message), beforeSend);
  return { connection, messages, relay, off, dictation };
}
const dictationId = "22222222-2222-4222-8222-222222222222";
const pcm = "AAAA";
it("does not dispatch a denied AI request and returns its matching result", async () => {
  const { relay, connection, messages } = setup(async () => ({
    type: "agent.result",
    requestId: id,
    outcome: { status: "error", message: "Permission declined" },
  }));
  await relay.receive(hello);
  await relay.receive({
    type: "agent.request",
    requestId: id,
    operation: { kind: "send", sessionId: id, text: "private prompt" },
  });
  expect(connection.requestAgent).not.toHaveBeenCalled();
  expect(messages.at(-1)).toMatchObject({
    type: "agent.result",
    requestId: id,
    outcome: { status: "error" },
  });
});
it("drops an approved request if its relay was disposed while the permission UI was open", async () => {
  let finish!: (value: null) => void;
  const { relay, connection } = setup(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await relay.receive(hello);
  const waiting = relay.receive({
    type: "agent.request",
    requestId: id,
    operation: { kind: "send", sessionId: id, text: "private prompt" },
  });
  relay.dispose();
  finish(null);
  await waiting;
  expect(connection.requestAgent).not.toHaveBeenCalled();
});
const dictate = (kind: "start" | "finish" | "cancel") => ({
  type: "dictation.request",
  requestId: crypto.randomUUID(),
  operation: { kind, dictationId },
});
const audio = (seq: number) => ({ type: "dictation.audio", dictationId, seq, pcm });
describe("offline UI protocol relay", () => {
  it("relays a recording both ways and drops audio arriving after it ended", async () => {
    const { connection, relay, messages, dictation } = setup();
    await relay.receive(hello);
    const start = dictate("start");
    await relay.receive(start);
    expect(connection.requestDictation).toHaveBeenCalledWith(start.operation, start.requestId);
    expect(messages).toContainEqual(
      expect.objectContaining({ type: "dictation.result", requestId: start.requestId }),
    );
    await relay.receive(audio(0));
    expect(connection.sendDictationAudio).toHaveBeenCalledWith(dictationId, 0, pcm);
    const partial = {
      type: "dictation.transcript",
      dictationId,
      text: "Hello",
      final: false,
    } as const;
    dictation.current?.(partial);
    expect(messages).toContainEqual(partial);
    await relay.receive(audio(1));
    expect(connection.sendDictationAudio).toHaveBeenCalledTimes(2);
    dictation.current?.({ ...partial, final: true });
    await relay.receive(audio(2));
    expect(connection.sendDictationAudio).toHaveBeenCalledTimes(2);
    // It has ended, so leaving has nothing to cancel.
    relay.dispose();
    expect(connection.requestDictation).toHaveBeenCalledTimes(1);
  });
  it("cancels a recording still open when the UI goes away, since the socket stays", async () => {
    const { connection, relay } = setup();
    await relay.receive(hello);
    await relay.receive(dictate("start"));
    relay.dispose();
    expect(connection.requestDictation).toHaveBeenLastCalledWith(
      { kind: "cancel", dictationId },
      expect.any(String),
    );
  });
  it("relays a chat-sharing request, so a phone can share a chat", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    const operation = { kind: "revoke", grantId: id } as const;
    await relay.receive({ type: "watch.request", requestId: id, operation });
    expect(connection.requestWatch).toHaveBeenCalledWith(operation);
    expect(messages.at(-1)).toEqual({
      type: "watch.result",
      requestId: id,
      outcome: { kind: "revoked" },
    });
  });
  it("relays resource requests without changing process identities", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    const operation = { kind: "stop", id: "123:456" } as const;
    await relay.receive({ type: "resource.request", requestId: id, operation });
    expect(connection.requestResource).toHaveBeenCalledWith(operation, id);
    expect(messages.at(-1)?.type).toBe("resource.result");
  });
  it("says nothing for a request the machine never answered, so the connection survives it", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    vi.mocked(connection.requestResource).mockRejectedValueOnce(
      new Error("Resource request timed out."),
    );
    const before = messages.length;
    // A rejection here would reach the renderer as an error on the connection, which ends it.
    await expect(
      relay.receive({ type: "resource.request", requestId: id, operation: { kind: "processes" } }),
    ).resolves.toBeUndefined();
    expect(messages).toHaveLength(before);
    await relay.receive({
      type: "resource.request",
      requestId: id,
      operation: { kind: "processes" },
    });
    expect(messages.at(-1)?.type).toBe("resource.result");
  });
  it("relays pull request listings with the original request ID", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    const operation = { kind: "list", epoch: id, projects: [{ projectId: id }] } as const;
    await relay.receive({ type: "pull-request.request", requestId: id, operation });
    expect(connection.requestPullRequests).toHaveBeenCalledWith(operation, id);
    expect(messages.at(-1)).toMatchObject({ type: "pull-request.result", requestId: id });
  });
  it("relays Git review and ship requests with the original request ID", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    const operation = { kind: "commit", epoch: id, projectId: id, message: "Ship it" } as const;
    await relay.receive({ type: "git.request", requestId: id, operation });
    expect(connection.requestGit).toHaveBeenCalledWith(operation, id);
    expect(messages.at(-1)).toMatchObject({ type: "git.result", requestId: id });
  });
  it("relays opt-in resource usage and detaches on disposal", async () => {
    const { connection, relay, messages, off } = setup();
    await relay.receive(hello);
    expect(connection.subscribeHostUsage).not.toHaveBeenCalled();
    await relay.receive({ type: "host.subscribe", enabled: true });
    await relay.receive({ type: "host.subscribe", enabled: true });
    expect(connection.subscribeHostUsage).toHaveBeenCalledOnce();
    const listener = vi.mocked(connection.subscribeHostUsage).mock.calls[0]![0];
    listener(null);
    expect(messages.at(-1)).toEqual({ type: "host.usage", usage: null });
    await relay.receive({ type: "host.subscribe", enabled: false });
    expect(off).toHaveBeenCalledOnce();
    await relay.receive({ type: "host.subscribe", enabled: true });
    relay.dispose();
    expect(off).toHaveBeenCalledTimes(10);
    const count = messages.length;
    listener(null);
    expect(messages).toHaveLength(count);
  });
  it("replays current sessions before the snapshot when the renderer subscribes", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    connection.agents.push({ id } as RelayConnection["agents"][number]);
    Object.assign(connection, { terminals: [{ id }] });
    await relay.receive({ type: "workspace.subscribe" });
    expect(messages.slice(-4)).toEqual([
      { type: "terminal.state", session: { id } },
      { type: "agent.list", agents: [] },
      { type: "agent.state", agent: { id } },
      { type: "workspace.snapshot", snapshot: connection.workspace },
    ]);
    relay.dispose();
  });
  it("sends no layout before the renderer asks, so a reconnect cannot retire its sessions", async () => {
    const { connection, relay, messages } = setup();
    // Like the real connection, the mock hands the layout it holds to a new subscriber at once.
    const layout: { push?: Parameters<RelayConnection["subscribeWorkspace"]>[0] } = {};
    vi.mocked(connection.subscribeWorkspace).mockImplementation((listener) => {
      layout.push = listener;
      listener(connection.workspace!);
      return () => undefined;
    });
    await relay.receive(hello);
    expect(messages.map((message) => message.type)).not.toContain("workspace.snapshot");
    await relay.receive({ type: "workspace.subscribe" });
    expect(messages.at(-1)).toEqual({ type: "workspace.snapshot", snapshot: connection.workspace });
    // Once asked, later layouts go through as they arrive.
    const next = { ...connection.workspace!, revision: 2 };
    layout.push?.(next);
    expect(messages.at(-1)).toEqual({ type: "workspace.snapshot", snapshot: next });
    relay.dispose();
  });
  it("requires a valid handshake and refuses unknown messages", async () => {
    const { relay } = setup();
    await expect(relay.receive({ type: "workspace.subscribe" })).rejects.toThrow("handshake");
    await expect(relay.receive({ type: "fetch", url: "https://evil.test" })).rejects.toThrow(
      "Invalid",
    );
    await relay.receive(hello);
    await relay.receive(hello);
    relay.dispose();
  });
  it("forwards the exact request ID and validated operation for safe retries", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    // Use a terminal request to exercise correlation without inventing a new wire contract.
    await relay.receive({
      type: "terminal.request",
      requestId: id,
      operation: { kind: "attach", sessionId: id },
    });
    expect(connection.requestTerminal).toHaveBeenCalledWith({ kind: "attach", sessionId: id }, id);
    expect(messages.at(-1)).toMatchObject({ type: "terminal.result", requestId: id });
    relay.dispose();
  });
  it("relays theme catalogs with the original request ID", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    await relay.receive({ type: "theme.request", requestId: id });
    expect(connection.requestThemes).toHaveBeenCalledWith(id);
    expect(messages.at(-1)).toMatchObject({
      type: "theme.result",
      requestId: id,
      catalog: { directory: "/themes" },
    });
    relay.dispose();
  });
  it("detaches subscribed terminals on disposal, never stops them, and drops stale input", async () => {
    const { connection, relay, off } = setup();
    await relay.receive(hello);
    await expect(
      relay.receive({ type: "terminal.input", sessionId: id, data: "ls" }),
    ).rejects.toThrow("Attach");
    await relay.receive({
      type: "terminal.request",
      requestId: id,
      operation: { kind: "attach", sessionId: id },
    });
    await relay.receive({ type: "terminal.input", sessionId: id, data: "ls" });
    expect(connection.sendTerminalInput).toHaveBeenCalledOnce();
    relay.dispose();
    relay.dispose();
    expect(off).toHaveBeenCalledTimes(8);
    expect(connection.requestTerminal).toHaveBeenLastCalledWith(
      { kind: "detach", sessionId: id },
      expect.any(String),
    );
    await relay.receive({ type: "terminal.input", sessionId: id, data: "danger" });
    expect(connection.sendTerminalInput).toHaveBeenCalledOnce();
  });
  it("relays validated file operations with their original IDs and drops results after disposal", async () => {
    const { connection, relay, messages } = setup();
    await relay.receive(hello);
    const operation = { kind: "read", projectId: id, epoch: id, path: "README.md" } as const;
    await relay.receive({ type: "file.request", requestId: id, operation });
    expect(connection.requestFile).toHaveBeenCalledWith(operation, id);
    expect(messages.at(-1)).toMatchObject({ type: "file.result", requestId: id });
    await expect(
      relay.receive({
        type: "file.request",
        requestId: id,
        operation: { kind: "delete", path: "/" },
      }),
    ).rejects.toThrow("Invalid");
    type Result = Awaited<ReturnType<RelayConnection["requestFile"]>>;
    let finish: ((result: Result) => void) | undefined;
    const pendingResult = new Promise<Result>((resolve) => {
      finish = resolve;
    });
    vi.mocked(connection.requestFile).mockReturnValueOnce(pendingResult);
    const pendingRequest = relay.receive({ type: "file.request", requestId: id, operation });
    const count = messages.length;
    relay.dispose();
    finish?.({
      type: "file.result",
      requestId: id,
      outcome: { status: "error", message: "late fixture result" },
    });
    await pendingRequest;
    await relay.receive({ type: "file.request", requestId: id, operation });
    expect(messages).toHaveLength(count);
    expect(connection.requestFile).toHaveBeenCalledTimes(2);
  });
});

it("relays an upload's requests, chunks and progress, and cancels it when disposed", async () => {
  const { connection, relay, messages } = setup();
  const uploadId = "22222222-2222-4222-8222-222222222222";
  await relay.receive(hello);
  // Not an upload begun here (or one already over): dropped, not passed on.
  await relay.receive({ type: "upload.chunk", uploadId, seq: 0, data: "AAAA" });
  expect(connection.sendUploadChunk).not.toHaveBeenCalled();
  const begin = { kind: "begin", uploadId, name: "a.bin", mime: "x/y", size: 3 } as const;
  await relay.receive({ type: "upload.request", requestId: id, operation: begin });
  expect(connection.requestUpload).toHaveBeenCalledWith(begin, id);
  expect(messages.at(-1)).toMatchObject({ type: "upload.result", requestId: id });
  await relay.receive({ type: "upload.chunk", uploadId, seq: 0, data: "AAAA" });
  expect(connection.sendUploadChunk).toHaveBeenCalledWith(uploadId, 0, "AAAA");
  const listener = vi.mocked(connection.onUpload).mock.calls[0]![0];
  listener({ type: "upload.progress", uploadId, received: 3 });
  // Another renderer's upload on the same machine connection is not this one's to see.
  listener({ type: "upload.progress", uploadId: id, received: 3 });
  expect(messages.at(-1)).toEqual({ type: "upload.progress", uploadId, received: 3 });
  relay.dispose();
  expect(connection.requestUpload).toHaveBeenLastCalledWith(
    { kind: "cancel", uploadId },
    expect.any(String),
  );
});

it("relays trigger updates and one-time mutation results through the native connection", async () => {
  const { connection, relay, messages } = setup();
  await relay.receive(hello);
  const listener = vi.mocked(connection.onTriggers).mock.calls[0]?.[0];
  expect(listener).toBeDefined();
  listener?.([]);
  expect(messages.at(-1)).toEqual({ type: "trigger.list", triggers: [] });
  vi.mocked(connection.requestTrigger).mockResolvedValueOnce({
    type: "trigger.result",
    requestId: id,
    outcome: { status: "ok", triggers: [], secret: "once" },
  });
  await relay.receive({
    type: "trigger.request",
    requestId: id,
    operation: { kind: "rotate", id, expectedRevision: 1 },
  });
  expect(connection.requestTrigger).toHaveBeenCalledWith(
    { kind: "rotate", id, expectedRevision: 1 },
    id,
  );
  expect(messages.at(-1)).toMatchObject({ type: "trigger.result", outcome: { secret: "once" } });
  relay.dispose();
  const count = messages.length;
  listener?.([]);
  expect(messages).toHaveLength(count);
});

it("relays schedule updates and mutations through the native connection", async () => {
  const { connection, relay, messages } = setup();
  await relay.receive(hello);
  const listener = vi.mocked(connection.onSchedules).mock.calls[0]![0];
  listener([]);
  expect(messages.at(-1)).toEqual({ type: "schedule.list", schedules: [] });
  await relay.receive({ type: "schedule.request", requestId: id, operation: { kind: "list" } });
  expect(connection.requestSchedule).toHaveBeenCalledWith({ kind: "list" }, id);
  expect(messages.at(-1)).toEqual({
    type: "schedule.result",
    requestId: id,
    outcome: { status: "ok", schedules: [] },
  });
  relay.dispose();
  const count = messages.length;
  listener([]);
  expect(messages).toHaveLength(count);
});
