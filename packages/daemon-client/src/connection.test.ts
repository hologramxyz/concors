import {
  KANBAN_CAPABILITY,
  ATTACHMENT_UPLOADS_CAPABILITY,
  MAX_UPLOAD_BYTES,
  UPLOAD_CHUNK_BYTES,
  parseClientMessage,
  type ClientInfo,
  type DaemonMessage,
} from "@concors/protocol";
import { describe, expect, it, vi } from "vitest";

import {
  DaemonConnection,
  DaemonConnectionError,
  DisconnectedError,
  type WebSocketLike,
} from "./connection.ts";
import { describeDaemonEndpoint } from "./endpoint.ts";

/** In-memory WebSocket double that lets a test play the daemon's side of the conversation. */
class FakeWebSocket implements WebSocketLike {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  bufferedAmount = 0;
  readonly sent: string[] = [];
  readonly closed: { code: number | undefined; reason: string | undefined }[] = [];
  readonly #listeners = new Map<string, ((event: never) => void)[]>();

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.closed.push({ code, reason });
  }

  addEventListener(type: string, listener: (event: never) => void): void {
    const existing = this.#listeners.get(type) ?? [];
    existing.push(listener);
    this.#listeners.set(type, existing);
  }

  // ── test-side controls (the "daemon") ──
  serverOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.#emit("open", undefined);
  }
  serverSend(message: DaemonMessage | string): void {
    this.#emit("message", {
      data: typeof message === "string" ? message : JSON.stringify(message),
    });
  }
  serverClose(code = 1000, reason = ""): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.#emit("close", { code, reason });
  }
  serverError(): void {
    this.#emit("error", undefined);
  }

  #emit(type: string, event: unknown): void {
    for (const listener of this.#listeners.get(type) ?? []) {
      listener(event as never);
    }
  }
}

const client: ClientInfo = { kind: "test", name: "vitest", version: "0.0.0" };

const READY: DaemonMessage = {
  type: "daemon.ready",
  protocolVersion: "v1",
  daemonVersion: "0.1.0",
  status: "ready",
};

/** Creates a connection wired to FakeWebSocket and starts `connect()`. */
function startConnection() {
  const sockets: FakeWebSocket[] = [];
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("wss://daemon.example/ws"),
    client,
    handshakeTimeoutMs: 50,
    webSocketFactory: (url) => {
      const socket = new FakeWebSocket(url);
      sockets.push(socket);
      return socket;
    },
  });
  const states: string[] = [];
  connection.subscribe((state) => states.push(state.status));

  const ready = connection.connect();
  const socket = sockets[0]!;
  return { connection, states, ready, socket, sockets };
}

describe("DaemonConnection", () => {
  it("keeps Kanban access scoped to the bound session, user and team", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: [KANBAN_CAPABILITY] });
    await ready;
    const sessionId = crypto.randomUUID();
    const call = {
      type: "kanban.call",
      sessionId,
      requestId: crypto.randomUUID(),
      input: { action: "list" },
    } as const;
    const handler = vi.fn().mockResolvedValue({ tasks: [] });
    connection.useTaskBoards("me", { teamId: "one", personalId: undefined }, handler);
    connection.bindTeamBoard(sessionId, "one", "me");
    socket.serverSend(call);
    await vi.waitFor(() => expect(socket.sent.at(-1)).toContain('"isError":false'));
    socket.serverSend({ ...call, sessionId: crypto.randomUUID() });
    connection.useTaskBoards("someone", { teamId: "one", personalId: undefined }, handler);
    socket.serverSend(call);
    const cleanup = connection.useTaskBoards(
      "me",
      { teamId: "two", personalId: undefined },
      handler,
    );
    socket.serverSend(call);
    cleanup();
    socket.serverSend(call);
    await vi.waitFor(() =>
      expect(socket.sent.filter((v) => v.includes('"isError":true'))).toHaveLength(4),
    );
    expect(handler).toHaveBeenCalledTimes(1);
  });
  it("routes each agent to its bound board with or without a shared team", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: [KANBAN_CAPABILITY] });
    await ready;
    const personal = crypto.randomUUID();
    const shared = crypto.randomUUID();
    const handler = vi.fn().mockResolvedValue({ tasks: [] });
    const input = { action: "list" } as const;
    const call = (sessionId: string) =>
      socket.serverSend({
        type: "kanban.call",
        sessionId,
        requestId: crypto.randomUUID(),
        input,
      });
    const select = (teamId: string | undefined, personalId: string | undefined = "mine") =>
      connection.useTaskBoards("me", { teamId, personalId }, handler);
    const previous = select(undefined);
    connection.bindTeamBoard(personal, "mine", "me");
    connection.bindTeamBoard(shared, "studio", "me");
    call(personal);
    call(shared);
    select("studio");
    previous();
    call(personal);
    call(shared);
    select("design");
    call(shared);
    call(personal);
    const stop = select("studio", "other");
    call(personal);
    stop();
    call(shared);
    await vi.waitFor(() =>
      expect(socket.sent.filter((v) => v.includes('"isError":true'))).toHaveLength(4),
    );
    expect(handler.mock.calls).toEqual([
      ["mine", input],
      ["mine", input],
      ["studio", input],
      ["mine", input],
    ]);
  });
  it("keeps remote preview credentials in URL fragments and opens local previews directly", () => {
    const remote = new DaemonConnection({
      endpoint: describeDaemonEndpoint("wss://m-example.dev.concors.app/ws"),
      client,
      protocols: ["concors.bearer.preview-token"],
    });
    const remoteUrl = new URL(remote.previewUrl({ port: 5173, protocol: "http" })!);
    expect(remoteUrl.origin).toBe("https://5173.m-example.dev.concors.app");
    expect(remoteUrl.search).toBe("");
    expect(new URLSearchParams(remoteUrl.hash.slice(1)).get("access_token")).toBe("preview-token");
    expect(
      new DaemonConnection({
        endpoint: describeDaemonEndpoint("ws://127.0.0.1:7420/ws"),
        client,
      }).previewUrl({ port: 5173, protocol: "http" }),
    ).toBe("http://127.0.0.1:5173/");
    expect(
      new DaemonConnection({
        endpoint: describeDaemonEndpoint("wss://preview.example/path/ws"),
        client,
        protocols: ["concors.bearer.preview-token"],
      }).previewUrl({ port: 5173, protocol: "http" }),
    ).toBeNull();
  });

  it("opens remote previews through the gateway's login page when the daemon reserves it", async () => {
    const sockets: FakeWebSocket[] = [];
    const connection = new DaemonConnection({
      endpoint: describeDaemonEndpoint("wss://m-example.dev.concors.app/ws"),
      client,
      protocols: ["concors.bearer.preview-token"],
      webSocketFactory: (url) => {
        const socket = new FakeWebSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    // Until the daemon says it reserves the path, the link opens the app's root.
    expect(new URL(connection.previewUrl({ protocol: "http", port: 5173 })!).pathname).toBe("/");
    const ready = connection.connect();
    sockets[0]!.serverOpen();
    sockets[0]!.serverSend({ ...READY, capabilities: ["preview-login-path"] });
    await ready;
    const url = new URL(connection.previewUrl({ protocol: "https", port: 8443 })!);
    expect(url.pathname).toBe("/__concors/preview-auth");
    expect(url.hostname.startsWith("https-8443.")).toBe(true);
    expect(new URLSearchParams(url.hash.slice(1)).get("access_token")).toBe("preview-token");
  });

  it("resubscribes after reconnect without accepting the old socket's readings", async () => {
    const { connection, socket, ready, sockets } = startConnection();
    const listener = vi.fn();
    connection.subscribeHostUsage(listener);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["host-usage"] });
    await ready;
    socket.serverClose();
    const reconnected = connection.connect();
    const next = sockets[1]!;
    next.serverOpen();
    next.serverSend({ ...READY, capabilities: ["host-usage"] });
    await reconnected;
    expect(next.sent.map((raw) => JSON.parse(raw))).toContainEqual({
      type: "host.subscribe",
      enabled: true,
    });
    const count = listener.mock.calls.length;
    socket.serverSend({ type: "host.usage", usage: null });
    expect(listener).toHaveBeenCalledTimes(count);
    connection.disconnect();
  });
  it("opts into host usage once, clears disconnected readings, and stops after the last observer", async () => {
    const { connection, socket, ready } = startConnection();
    const first = vi.fn(),
      second = vi.fn();
    const offFirst = connection.subscribeHostUsage(first);
    expect(socket.sent).toEqual([]);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["host-usage"] });
    await ready;
    const usage = {
      sampledAt: 1,
      cpuPercent: 80,
      cpuCount: 2,
      memory: { usedBytes: 6, totalBytes: 8 },
    };
    socket.serverSend({ type: "host.usage", usage });
    expect(first).toHaveBeenLastCalledWith(usage);
    const offSecond = connection.subscribeHostUsage(second);
    expect(second).toHaveBeenLastCalledWith(usage);
    expect(
      socket.sent
        .map((raw) => JSON.parse(raw))
        .filter((message) => message.type === "host.subscribe"),
    ).toEqual([{ type: "host.subscribe", enabled: true }]);
    offFirst();
    offSecond();
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({ type: "host.subscribe", enabled: false });
    connection.subscribeHostUsage(second);
    expect(second).toHaveBeenLastCalledWith(null);
    socket.serverSend({ type: "host.usage", usage });
    socket.serverClose();
    expect(second).toHaveBeenLastCalledWith(null);
  });

  it("does not request metrics from older daemons or without subscribers", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    const off = connection.subscribeHostUsage(vi.fn());
    off();
    expect(socket.sent).toHaveLength(1);
    connection.disconnect();
  });

  it("ignores malformed usage and replaces failed readings with unavailable", async () => {
    const { connection, socket, ready } = startConnection();
    const listener = vi.fn();
    connection.subscribeHostUsage(listener);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["host-usage"] });
    await ready;
    socket.serverSend(JSON.stringify({ type: "host.usage", usage: { cpuPercent: 500 } }));
    expect(connection.state.status).toBe("ready");
    expect(listener).toHaveBeenCalledTimes(2);
    socket.serverSend({ type: "host.usage", usage: null });
    expect(listener).toHaveBeenLastCalledWith(null);
    connection.disconnect();
  });

  it.each([
    { protocols: "concors.bearer.test-token" },
    { protocols: ["concors.bearer.test-token"] as const },
    { protocols: undefined },
  ])("preserves subprotocol values for custom transports: %j", async ({ protocols }) => {
    const socket = new FakeWebSocket("wss://daemon.example/ws");
    const factory = vi.fn(() => socket);
    const connection = new DaemonConnection({
      endpoint: describeDaemonEndpoint(socket.url),
      client,
      ...(protocols === undefined ? {} : { protocols }),
      webSocketFactory: factory,
    });
    const ready = connection.connect();
    expect(factory).toHaveBeenCalledWith(socket.url, protocols);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    connection.disconnect();
  });

  it("copies subprotocol arrays before the caller can mutate them", async () => {
    const socket = new FakeWebSocket("wss://daemon.example/ws");
    const factory = vi.fn(() => socket);
    const protocols = ["concors.bearer.test-token"];
    const connection = new DaemonConnection({
      endpoint: describeDaemonEndpoint(socket.url),
      client,
      protocols,
      webSocketFactory: factory,
    });
    protocols.push("unexpected-protocol");
    const ready = connection.connect();
    expect(factory).toHaveBeenCalledWith(socket.url, ["concors.bearer.test-token"]);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    connection.disconnect();
  });

  it.each([
    { protocols: "concors.bearer.test-token" },
    { protocols: ["concors.bearer.test-token"] as const },
  ])(
    "passes bearer protocols %j to the native WebSocket constructor without changing the URL",
    async ({ protocols }) => {
      const socket = new FakeWebSocket("wss://daemon.example/ws");
      const constructor = vi.fn(function () {
        return socket;
      });
      vi.stubGlobal("WebSocket", constructor);
      try {
        const connection = new DaemonConnection({
          endpoint: describeDaemonEndpoint(socket.url),
          client,
          protocols,
        });
        const ready = connection.connect();
        expect(constructor).toHaveBeenCalledWith(socket.url, protocols);
        socket.serverOpen();
        socket.serverSend(READY);
        await ready;
        connection.disconnect();
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("sends client.hello on open and becomes ready on daemon.ready", async () => {
    const { connection, socket, states, ready } = startConnection();

    socket.serverOpen();
    const hello = parseClientMessage(socket.sent[0]);
    expect(hello.success).toBe(true);
    if (hello.success) {
      expect(hello.data).toMatchObject({ type: "client.hello", protocolVersion: "v1", client });
    }

    socket.serverSend(READY);

    await expect(ready).resolves.toEqual({
      protocolVersion: "v1",
      daemonVersion: "0.1.0",
      status: "ready",
    });
    expect(connection.state.status).toBe("ready");
    expect(states).toEqual(["connecting", "handshaking", "ready"]);
  });

  it("surfaces a protocol error from the daemon and closes the socket", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend({
      type: "error",
      error: { code: "PROTOCOL_VERSION_UNSUPPORTED", message: "nope" },
    });

    await expect(ready).rejects.toBeInstanceOf(DaemonConnectionError);
    expect(connection.state).toEqual({
      status: "error",
      error: { code: "PROTOCOL_VERSION_UNSUPPORTED", message: "nope" },
    });
    expect(socket.closed).toHaveLength(1);
  });

  it("fails with INVALID_MESSAGE when the daemon sends garbage during the handshake", async () => {
    const { socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend("{ definitely not json");

    await expect(ready).rejects.toMatchObject({ error: { code: "INVALID_MESSAGE" } });
  });

  it("times out if daemon.ready never arrives", async () => {
    vi.useFakeTimers();
    try {
      const { socket, ready } = startConnection();
      socket.serverOpen();
      const assertion = expect(ready).rejects.toMatchObject({
        error: { code: "HANDSHAKE_TIMEOUT" },
      });
      await vi.advanceTimersByTimeAsync(60);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a clean disconnect after being ready", async () => {
    const { connection, socket, states, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;

    socket.serverClose(1001, "daemon going away");
    expect(connection.state).toEqual({
      status: "disconnected",
      reason: "daemon going away",
      closeCode: 1001,
    });
    expect(states.at(-1)).toBe("disconnected");
  });

  it("rejects when the socket errors before opening", async () => {
    const { socket, ready } = startConnection();
    socket.serverError();
    await expect(ready).rejects.toMatchObject({ error: { code: "INTERNAL_ERROR" } });
  });

  it("disconnect() is idempotent and rejects a pending connect()", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    connection.disconnect();
    connection.disconnect();
    expect(socket.closed).toHaveLength(1);
    expect(connection.state.status).toBe("disconnected");
    await expect(ready).rejects.toBeInstanceOf(DaemonConnectionError);
    // A late close event from the torn-down socket must not disturb the state.
    socket.serverClose(1000, "client disconnect");
    expect(connection.state.status).toBe("disconnected");
  });

  it("can connect again after disconnecting", async () => {
    const { connection, socket, sockets, states, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    connection.disconnect();

    const second = connection.connect();
    const socket2 = sockets[1]!;
    socket2.serverOpen();
    socket2.serverSend(READY);
    await expect(second).resolves.toMatchObject({ daemonVersion: "0.1.0" });
    expect(states.filter((s) => s === "ready")).toHaveLength(2);
  });

  it("reconnects the same instance with a fresh token after the socket drops", async () => {
    const sockets: FakeWebSocket[] = [];
    const factory = vi.fn((url: string) => {
      const socket = new FakeWebSocket(url);
      sockets.push(socket);
      return socket;
    });
    const connection = new DaemonConnection({
      endpoint: describeDaemonEndpoint("wss://daemon.example/ws"),
      client,
      protocols: ["concors.bearer.first"],
      webSocketFactory: factory,
    });
    const first = connection.connect();
    sockets[0]!.serverOpen();
    sockets[0]!.serverSend(READY);
    await first;
    expect(connection.lastMessageAt).toBeGreaterThan(0);
    sockets[0]!.serverClose(1006);

    const second = connection.connect(["concors.bearer.second"]);
    expect(factory).toHaveBeenLastCalledWith("wss://daemon.example/ws", ["concors.bearer.second"]);
    sockets[1]!.serverOpen();
    sockets[1]!.serverSend(READY);
    await second;
    expect(connection.previewUrl({ protocol: "http", port: 3000 })).toContain(
      "access_token=second",
    );
  });
});

describe("in-place access renewal", () => {
  it("renews only through a gateway that offers it and uses the new token for previews", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["auth-refresh"] });
    await ready;
    const renewed = connection.refreshAuthorization("fresh");
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({ type: "auth.refresh", token: "fresh" });
    socket.serverSend({ type: "auth.refreshed", ok: true, expiresAt: Date.now() + 900_000 });
    await expect(renewed).resolves.toBe(true);
    expect(connection.previewUrl({ protocol: "http", port: 3000 })).toContain("access_token=fresh");
    // A daemon without the reserved login path gets links to the app's root, as before.
    expect(new URL(connection.previewUrl({ protocol: "http", port: 3000 })!).pathname).toBe("/");
    const refused = connection.refreshAuthorization("other");
    socket.serverSend({ type: "auth.refreshed", ok: false });
    await expect(refused).resolves.toBe(false);
    const cut = connection.refreshAuthorization("late");
    socket.serverClose(1006);
    await expect(cut).resolves.toBe(false);
  });

  it("never sends a renewal to a daemon that does not advertise it", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    await expect(connection.refreshAuthorization("fresh")).resolves.toBe(false);
    expect(socket.sent.some((raw) => raw.includes("auth.refresh"))).toBe(false);
  });
});

describe("workspace replica lifecycle", () => {
  const snapshot = {
    schemaVersion: 1 as const,
    machineId: "00000000-0000-4000-8000-000000000001",
    epoch: "00000000-0000-4000-8000-000000000002",
    revision: 2,
    projects: [],
    selection: null,
  };

  it("keeps agents and terminals listed through a reconnect until the daemon resyncs", async () => {
    const { connection, socket, sockets, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    const lists: number[] = [];
    connection.onAgent((event) => {
      if (event.type === "agent.list") lists.push(event.agents.length);
    });
    const at = "2026-09-23T00:00:00.000Z";
    const agent = (id: string, revision: number) =>
      ({
        type: "agent.state",
        agent: {
          id,
          projectId: "00000000-0000-4000-8000-000000000010",
          provider: "codex",
          name: "Agent",
          directory: "/project",
          model: null,
          threadId: null,
          turnId: null,
          status: "idle",
          error: null,
          startedAt: at,
          turnStartedAt: null,
          updatedAt: at,
          revision,
          pending: [],
          attention: null,
        },
      }) as DaemonMessage;
    const terminal = (id: string) =>
      ({
        type: "terminal.state",
        session: {
          id,
          projectId: "00000000-0000-4000-8000-000000000010",
          profile: "shell",
          directory: "/project",
          status: "running",
          exitCode: null,
          error: null,
          startedAt: at,
          cols: 80,
          rows: 24,
        },
      }) as DaemonMessage;
    const kept = "00000000-0000-4000-8000-000000000011";
    const gone = "00000000-0000-4000-8000-000000000012";
    const sync = (target: FakeWebSocket, revision: number, ids: string[]) => {
      target.serverSend({ type: "agent.list", agents: [] });
      for (const id of ids) target.serverSend(terminal(id));
      for (const id of ids) target.serverSend(agent(id, revision));
    };
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    sync(socket, 9, [kept, gone]);
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    expect(connection.agents.map((a) => a.id)).toEqual([kept, gone]);
    socket.serverClose(1006);

    const again = connection.connect();
    sockets[1]!.serverOpen();
    sockets[1]!.serverSend(READY);
    await again;
    lists.length = 0;
    sync(sockets[1]!, 1, [kept]);
    // Mid-resync: nothing has been emptied, and a restarted daemon's lower revision still applies.
    expect(lists).toEqual([]);
    expect(connection.terminals).toHaveLength(2);
    expect(connection.agents.find((a) => a.id === kept)?.revision).toBe(1);
    sockets[1]!.serverSend({ type: "workspace.snapshot", snapshot });
    expect(lists).toEqual([1]);
    expect(connection.agents.map((a) => a.id)).toEqual([kept]);
    expect(connection.terminals.map((t) => t.id)).toEqual([kept]);

    // On foreground the socket can still be alive, but a chat was deleted in the meantime.
    const sent = sockets[1]!.sent.length;
    connection.refreshWorkspace();
    connection.refreshWorkspace();
    expect(sockets[1]!.sent.slice(sent).map((raw) => JSON.parse(raw))).toEqual([
      { type: "workspace.subscribe" },
    ]);
    sockets[1]!.serverSend({ type: "workspace.snapshot", snapshot });
    expect(lists).toEqual([1]);
    sync(sockets[1]!, 1, []);
    sockets[1]!.serverSend({ type: "workspace.snapshot", snapshot });
    expect(lists).toEqual([1, 0]);
    expect(connection.terminals).toEqual([]);
  });

  it("keeps agent requests through a disconnect made to reconnect, and fails them on a final one", async () => {
    const { connection, socket, sockets, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const sessionId = "00000000-0000-4000-8000-000000000013";
    const requestId = "00000000-0000-4000-8000-000000000014";
    const deleting = connection.requestAgent({ kind: "delete", sessionId }, requestId);
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({ requestId });

    connection.disconnect({ reconnecting: true });
    const again = connection.connect();
    sockets[1]!.serverOpen();
    sockets[1]!.serverSend(READY);
    await again;
    sockets[1]!.serverSend({ type: "workspace.snapshot", snapshot });
    // The same request goes again on the new socket, under the same ID.
    expect(sockets[1]!.sent.map((raw) => JSON.parse(raw).requestId)).toContain(requestId);
    sockets[1]!.serverSend({
      type: "agent.result",
      requestId,
      outcome: { status: "error", message: "Agent session no longer exists" },
    });
    await expect(deleting).resolves.toMatchObject({ outcome: { status: "error" } });

    const pending = connection.requestAgent(
      { kind: "delete", sessionId },
      "00000000-0000-4000-8000-000000000015",
    );
    connection.disconnect();
    await expect(pending).rejects.toThrow("Disconnected from this machine");
  });

  it("gates resource requests and rejects uncertain mutations on disconnect", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["machine-resources"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const id = "00000000-0000-4000-8000-000000000003";
    const pending = connection.requestResource({ kind: "processes" }, id);
    await expect(connection.requestResource({ kind: "processes" }, id)).rejects.toThrow(
      "already pending",
    );
    socket.serverSend({
      type: "resource.result",
      requestId: id,
      outcome: { status: "processes", snapshot: { sampledAt: 1, processes: [], warnings: [] } },
    });
    await expect(pending).resolves.toMatchObject({ outcome: { status: "processes" } });
    const stop = connection.requestResource({ kind: "stop", id: "42:100" }, id);
    const rejected = expect(stop).rejects.toThrow("may have completed");
    socket.serverClose();
    await rejected;
  });
  it("never sends resource requests to an older daemon", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    await expect(
      connection.requestResource({ kind: "processes" }, "00000000-0000-4000-8000-000000000003"),
    ).rejects.toThrow("Update");
    expect(socket.sent.some((raw) => JSON.parse(raw).type === "resource.request")).toBe(false);
    connection.disconnect();
  });

  it("never sends a watch operation to an old daemon or falls back to a history read", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const before = socket.sent.length;
    await expect(
      connection.requestWatch({ kind: "revoke", grantId: crypto.randomUUID() }),
    ).rejects.toThrow("updated machine");
    expect(socket.sent).toHaveLength(before);
    connection.disconnect();
  });

  it("does not replay a watch request after a socket drops", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["chat-watch-export-v1"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const pending = connection.requestWatch({ kind: "revoke", grantId: crypto.randomUUID() });
    expect(socket.sent.at(-1)).toContain("watch.request");
    socket.serverClose();
    await expect(pending).rejects.toThrow("Connection lost");
  });

  it("gates pull request listings on the daemon capability and settles them on disconnect", async () => {
    const operation = { kind: "list" as const, epoch: snapshot.epoch, projects: [] };
    const id = "00000000-0000-4000-8000-000000000003";
    const older = startConnection();
    older.connection.subscribeWorkspace(() => undefined);
    older.socket.serverOpen();
    older.socket.serverSend(READY);
    await older.ready;
    older.socket.serverSend({ type: "workspace.snapshot", snapshot });
    await expect(older.connection.requestPullRequests(operation, id)).rejects.toThrow("Update");
    expect(older.socket.sent.some((raw) => JSON.parse(raw).type === "pull-request.request")).toBe(
      false,
    );
    older.connection.disconnect();

    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["workspace-pull-requests"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const pending = connection.requestPullRequests(operation, id);
    socket.serverSend({
      type: "pull-request.result",
      requestId: id,
      outcome: { status: "listed", viewer: "octocat", fetchedAt: 1, workspaces: [] },
    });
    await expect(pending).resolves.toMatchObject({ outcome: { status: "listed" } });
    const merge = {
      kind: "merge" as const,
      epoch: snapshot.epoch,
      projectId: snapshot.epoch,
      repository: "hologramxyz/concors",
      number: 7,
      method: "squash" as const,
      expectedHeadSha: "a".repeat(40),
    };
    // Nor that it can list merged or closed pull requests.
    await expect(
      connection.requestPullRequests({ ...operation, state: "merged" }, id),
    ).rejects.toThrow("merged and closed");
    // Listing alone does not imply the daemon can act on pull requests.
    await expect(connection.requestPullRequests(merge, id)).rejects.toThrow("manage pull requests");
    const lost = expect(connection.requestPullRequests(operation, id)).rejects.toThrow(
      "may have completed",
    );
    socket.serverClose();
    await lost;
  });

  it("gates Git review on the daemon capability and settles a commit on disconnect", async () => {
    const id = "00000000-0000-4000-8000-000000000004";
    const status = { kind: "status" as const, epoch: snapshot.epoch, projectId: snapshot.epoch };
    const older = startConnection();
    older.connection.subscribeWorkspace(() => undefined);
    older.socket.serverOpen();
    older.socket.serverSend(READY);
    await older.ready;
    older.socket.serverSend({ type: "workspace.snapshot", snapshot });
    await expect(older.connection.requestGit(status, id)).rejects.toThrow("Update");
    expect(older.socket.sent.some((raw) => JSON.parse(raw).type === "git.request")).toBe(false);
    older.connection.disconnect();

    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["chat-git-review"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const pending = connection.requestGit(status, id);
    await expect(connection.requestGit(status, id)).rejects.toThrow("already pending");
    socket.serverSend({ type: "git.result", requestId: id, outcome: { status: "no-repository" } });
    await expect(pending).resolves.toMatchObject({ outcome: { status: "no-repository" } });
    const lost = expect(
      connection.requestGit({ ...status, kind: "commit", message: "Ship it" }, id),
    ).rejects.toThrow("may have completed");
    socket.serverClose();
    await lost;
  });

  it("never asks an older daemon for plan usage", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    await expect(
      connection.requestAgent(
        { kind: "usage", sessionId: "00000000-0000-4000-8000-000000000004" },
        "00000000-0000-4000-8000-000000000003",
      ),
    ).rejects.toThrow("plan usage");
    expect(socket.sent.some((raw) => JSON.parse(raw).type === "agent.request")).toBe(false);
    connection.disconnect();
  });

  it("times agent requests from when their upload finishes, not from when it starts", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      connection.subscribeWorkspace(() => undefined);
      socket.serverOpen();
      socket.serverSend(READY);
      await ready;
      socket.serverSend({ type: "workspace.snapshot", snapshot });
      const send = (requestId: string) =>
        connection.requestAgent(
          { kind: "send", sessionId: "00000000-0000-4000-8000-000000000004", text: "Read this" },
          requestId,
        );
      // A large prompt that takes 50 seconds to upload, still moving every few seconds.
      socket.bufferedAmount = 1_000_000;
      let settled = false;
      const slow = send("00000000-0000-4000-8000-000000000005");
      void slow.then(
        () => (settled = true),
        () => (settled = true),
      );
      for (let second = 0; second < 50; second += 5) {
        await vi.advanceTimersByTimeAsync(5_000);
        socket.bufferedAmount = Math.max(0, socket.bufferedAmount - 100_000);
      }
      socket.bufferedAmount = 0;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(settled).toBe(false);
      // Once it has left, the daemon gets the usual time to answer.
      const timedOut = expect(slow).rejects.toThrow("The machine didn’t answer");
      await vi.advanceTimersByTimeAsync(10_000);
      await timedOut;

      // An upload that stops moving times out as before.
      socket.bufferedAmount = 500_000;
      const stalled = expect(send("00000000-0000-4000-8000-000000000006")).rejects.toThrow(
        "The machine didn’t answer",
      );
      await vi.advanceTimersByTimeAsync(36_000);
      await stalled;
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  const command = {
    type: "workspace.command" as const,
    commandId: "00000000-0000-4000-8000-000000000003",
    epoch: snapshot.epoch,
    operation: {
      kind: "project.add" as const,
      projectId: "00000000-0000-4000-8000-000000000004",
      name: "Test",
      directory: "/test",
    },
  };
  const result = {
    type: "workspace.result" as const,
    commandId: command.commandId,
    outcome: { status: "accepted" as const, revision: 3 },
  };

  it("asks for the workspace behind the hello, not a round trip later", async () => {
    const { connection, socket, ready } = startConnection();
    const listener = vi.fn();
    connection.subscribeWorkspace(listener);
    socket.serverOpen();
    // Nothing has come back from the daemon yet.
    expect(socket.sent.map((raw) => JSON.parse(raw).type)).toEqual([
      "client.hello",
      "workspace.subscribe",
    ]);
    socket.serverSend(READY);
    await ready;
    expect(socket.sent).toHaveLength(2);
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("asks for the workspace once ready when nothing was watching it before", async () => {
    const { connection, socket, ready } = startConnection();
    socket.serverOpen();
    expect(socket.sent).toHaveLength(1);
    socket.serverSend(READY);
    await ready;
    connection.subscribeWorkspace(vi.fn());
    expect(socket.sent.map((raw) => JSON.parse(raw).type)).toEqual([
      "client.hello",
      "workspace.subscribe",
    ]);
  });

  it("ignores stale snapshots, and sends a pending command again after a reconnect", async () => {
    const { connection, socket, sockets, ready } = startConnection();
    const listener = vi.fn();
    connection.subscribeWorkspace(listener);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    expect(JSON.parse(socket.sent[1]!)).toEqual({ type: "workspace.subscribe" });
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    socket.serverSend({ type: "workspace.snapshot", snapshot: { ...snapshot, revision: 1 } });
    expect(connection.workspace?.revision).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
    const pending = connection.executeWorkspace(command);
    expect(socket.sent.map((raw) => JSON.parse(raw))).toContainEqual(command);
    // The socket drops before the answer: the outcome is unknown, so the command is kept.
    socket.serverClose();
    expect(connection.workspace).toBeNull();
    const reconnected = connection.connect();
    const next = sockets[1]!;
    next.serverOpen();
    next.serverSend(READY);
    await reconnected;
    expect(next.sent.map((raw) => JSON.parse(raw))).not.toContainEqual(command);
    // Once the workspace is back it goes again under the same ID, which the daemon deduplicates.
    next.serverSend({ type: "workspace.snapshot", snapshot });
    expect(next.sent.map((raw) => JSON.parse(raw))).toContainEqual(command);
    next.serverSend(result);
    await expect(pending).resolves.toEqual(result);
    connection.disconnect();
  });

  it("shows a new selection at once, then settles on the machine's answer", async () => {
    const { connection, socket, ready } = startConnection();
    const shown: (string | undefined)[] = [];
    connection.subscribeWorkspace((workspace) => shown.push(workspace.selection?.projectId));
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    const [a, b] = ["00000000-0000-4000-8000-000000000020", "00000000-0000-4000-8000-000000000021"];
    const project = (id: string) => ({
      id,
      name: "Project",
      directory: "/p",
      version: 1,
      tabs: [],
    });
    const workspace = {
      ...snapshot,
      projects: [project(a), project(b)],
      selection: { projectId: a, tabId: null },
    };
    socket.serverSend({ type: "workspace.snapshot", snapshot: workspace });
    const select = (projectId: string, commandId: string) =>
      connection.executeWorkspace({
        type: "workspace.command",
        commandId,
        epoch: snapshot.epoch,
        operation: { kind: "selection.set", projectId, tabId: null },
      });
    const accepted = select(b, "00000000-0000-4000-8000-000000000022");
    expect(connection.workspace?.selection?.projectId).toBe(b);
    // The daemon sends its state before the result, so settling shows nothing new.
    socket.serverSend({
      type: "workspace.snapshot",
      snapshot: { ...workspace, revision: 3, selection: { projectId: b, tabId: null } },
    });
    socket.serverSend({
      type: "workspace.result",
      commandId: "00000000-0000-4000-8000-000000000022",
      outcome: { status: "accepted", revision: 3 },
    });
    await accepted;
    expect(shown).toEqual([a, b, b]);
    // A rejected change goes back to what the machine has.
    const rejected = select(a, "00000000-0000-4000-8000-000000000023");
    socket.serverSend({
      type: "workspace.snapshot",
      snapshot: { ...workspace, revision: 3, selection: { projectId: b, tabId: null } },
    });
    socket.serverSend({
      type: "workspace.result",
      commandId: "00000000-0000-4000-8000-000000000023",
      outcome: { status: "rejected", code: "CONFLICT", message: "Changed elsewhere" },
    });
    await rejected;
    expect(connection.workspace?.selection?.projectId).toBe(b);
    expect(shown).toEqual([a, b, b, a, a, b]);
    connection.disconnect();
  });

  it("sends a waiting agent request again after a reconnect, under the same ID", async () => {
    const { connection, socket, sockets, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const requestId = "00000000-0000-4000-8000-000000000030";
    const pending = connection.requestAgent(
      { kind: "send", sessionId: "00000000-0000-4000-8000-000000000004", text: "Hello" },
      requestId,
    );
    const sentRequest = (raw: string) => JSON.parse(raw).requestId === requestId;
    expect(socket.sent.filter(sentRequest)).toHaveLength(1);
    // The socket drops before the answer: the request waits instead of failing.
    socket.serverClose();
    const reconnected = connection.connect();
    const next = sockets[1]!;
    next.serverOpen();
    next.serverSend(READY);
    await reconnected;
    next.serverSend({ type: "workspace.snapshot", snapshot });
    // The daemon answers a repeat from its receipt, so going again cannot send the message twice.
    expect(next.sent.filter(sentRequest)).toHaveLength(1);
    const answer = {
      type: "agent.result" as const,
      requestId,
      outcome: { status: "error" as const, message: "Answered from the receipt" },
    };
    next.serverSend(answer);
    await expect(pending).resolves.toEqual(answer);
    connection.disconnect();
  });

  it("asks for a page of a chat once more before reporting it, and never says it may have been sent", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      connection.subscribeWorkspace(() => undefined);
      socket.serverOpen();
      socket.serverSend(READY);
      await ready;
      socket.serverSend({ type: "workspace.snapshot", snapshot });
      const sessionId = "00000000-0000-4000-8000-000000000004";
      const asked = (requestId: string) =>
        socket.sent.filter((raw) => JSON.parse(raw).requestId === requestId).length;

      const lost = "00000000-0000-4000-8000-000000000032";
      const page = connection.requestAgent({ kind: "read", sessionId, after: 5 }, lost);
      await vi.advanceTimersByTimeAsync(14_000);
      expect(asked(lost)).toBe(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(asked(lost)).toBe(2);
      const answer = {
        type: "agent.result" as const,
        requestId: lost,
        outcome: { status: "error" as const, message: "Answered the second time" },
      };
      socket.serverSend(answer);
      await expect(page).resolves.toEqual(answer);

      const never = "00000000-0000-4000-8000-000000000033";
      const failed = expect(
        connection.requestAgent({ kind: "read", sessionId, after: 5 }, never),
      ).rejects.toThrow(/^The machine didn’t answer\.$/);
      await vi.advanceTimersByTimeAsync(36_000);
      await failed;
      expect(asked(never)).toBe(2);

      // The latest page can wait for the chat's agent to start, so it is not asked again early.
      const latest = "00000000-0000-4000-8000-000000000034";
      const slow = expect(
        connection.requestAgent({ kind: "read", sessionId }, latest),
      ).rejects.toThrow("The machine didn’t answer");
      await vi.advanceTimersByTimeAsync(34_000);
      expect(asked(latest)).toBe(1);
      await vi.advanceTimersByTimeAsync(12_000);
      await slow;
      expect(asked(latest)).toBe(2);

      // A message is never sent twice on a socket that is still up.
      const send = "00000000-0000-4000-8000-000000000035";
      const unsure = expect(
        connection.requestAgent({ kind: "send", sessionId, text: "Hello" }, send),
      ).rejects.toThrow("this may not have gone through");
      await vi.advanceTimersByTimeAsync(36_000);
      await unsure;
      expect(asked(send)).toBe(1);
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it("abandons a silent socket sooner while a request waits for its answer", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      connection.subscribeWorkspace(() => undefined);
      socket.serverOpen();
      socket.serverSend({ ...READY, capabilities: ["heartbeat"] });
      await ready;
      socket.serverSend({ type: "workspace.snapshot", snapshot });
      void connection
        .requestAgent(
          { kind: "send", sessionId: "00000000-0000-4000-8000-000000000004", text: "Hello" },
          "00000000-0000-4000-8000-000000000031",
        )
        .catch(() => undefined);
      // A VPN that stops passing traffic: no answer and no heartbeat, but no close either.
      await vi.advanceTimersByTimeAsync(15_000);
      expect(connection.state.status).toBe("ready");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(connection.state.status).not.toBe("ready");
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a command lost only once its deadline passes without a machine to answer", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      connection.subscribeWorkspace(() => undefined);
      socket.serverOpen();
      socket.serverSend(READY);
      await ready;
      socket.serverSend({ type: "workspace.snapshot", snapshot });
      const pending = connection.executeWorkspace(command);
      const lost = expect(pending).rejects.toThrow("Can’t reach this machine");
      socket.serverClose();
      await vi.advanceTimersByTimeAsync(59_000);
      await vi.advanceTimersByTimeAsync(2_000);
      await lost;
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it("abandons a socket that stops delivering heartbeats, so the host reconnects", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      const states: string[] = [];
      connection.subscribe((state) => states.push(state.status));
      socket.serverOpen();
      socket.serverSend({ ...READY, capabilities: ["heartbeat"] });
      await ready;
      await vi.advanceTimersByTimeAsync(30_000);
      socket.serverSend({ type: "daemon.heartbeat" });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(connection.state.status).toBe("ready");
      // Then nothing at all: a socket that died without closing.
      await vi.advanceTimersByTimeAsync(20_000);
      expect(connection.state).toMatchObject({ status: "disconnected", closeCode: 4000 });
      expect(socket.closed.at(-1)?.code).toBe(4000);
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it("replaces a socket that goes silent after a command, even without heartbeats", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      connection.subscribeWorkspace(() => undefined);
      socket.serverOpen();
      socket.serverSend(READY);
      await ready;
      socket.serverSend({ type: "workspace.snapshot", snapshot });
      void connection.executeWorkspace(command).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(19_000);
      expect(connection.state.status).toBe("ready");
      await vi.advanceTimersByTimeAsync(2_000);
      expect(connection.state).toMatchObject({ status: "disconnected", closeCode: 4000 });
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not drop a machine that sends heartbeats just because a command is slow", async () => {
    vi.useFakeTimers();
    try {
      const { connection, socket, ready } = startConnection();
      connection.subscribeWorkspace(() => undefined);
      socket.serverOpen();
      socket.serverSend({ ...READY, capabilities: ["heartbeat"] });
      await ready;
      socket.serverSend({ type: "workspace.snapshot", snapshot });
      const pending = connection.executeWorkspace(command);
      // A small server busy running agents answers late, but its heartbeats keep coming.
      for (let beat = 0; beat < 3; beat++) {
        await vi.advanceTimersByTimeAsync(14_000);
        socket.serverSend({ type: "daemon.heartbeat" });
      }
      expect(connection.state.status).toBe("ready");
      socket.serverSend(result);
      await expect(pending).resolves.toEqual(result);
      connection.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("schedule replica lifecycle", () => {
  const snapshot = {
    schemaVersion: 1 as const,
    machineId: "00000000-0000-4000-8000-000000000001",
    epoch: "00000000-0000-4000-8000-000000000002",
    revision: 0,
    projects: [],
    selection: null,
  };
  it("settles actions and clears the machine's schedule replica on disconnect", async () => {
    const { connection, socket, ready } = startConnection(),
      listener = vi.fn();
    connection.subscribeWorkspace(() => undefined);
    connection.onSchedules(listener);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["agent-schedules-v1"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    socket.serverSend({ type: "schedule.list", schedules: [] });
    expect(listener).toHaveBeenLastCalledWith([]);
    const id = "00000000-0000-4000-8000-000000000003";
    const pending = connection.requestSchedule({ kind: "list" }, id);
    socket.serverSend({
      type: "schedule.result",
      requestId: id,
      outcome: { status: "ok", schedules: [] },
    });
    await expect(pending).resolves.toMatchObject({ outcome: { status: "ok" } });
    const interrupted = connection.requestSchedule({ kind: "list" }, id);
    socket.serverClose();
    await expect(interrupted).rejects.toThrow("disconnected");
    // One lost on its way may have gone through; one asked for now was never sent.
    await expect(interrupted).rejects.not.toBeInstanceOf(DisconnectedError);
    await expect(connection.requestSchedule({ kind: "list" }, id)).rejects.toBeInstanceOf(
      DisconnectedError,
    );
    expect(connection.schedules).toBeNull();
    expect(listener).toHaveBeenLastCalledWith(null);
  });
  it("does not send schedule requests to an older daemon", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const count = socket.sent.length;
    await expect(
      connection.requestSchedule({ kind: "list" }, "00000000-0000-4000-8000-000000000003"),
    ).rejects.toThrow("Update the daemon");
    expect(socket.sent).toHaveLength(count);
    connection.disconnect();
  });
});

describe("trigger replica lifecycle", () => {
  const snapshot = {
    schemaVersion: 1 as const,
    machineId: "00000000-0000-4000-8000-000000000001",
    epoch: "00000000-0000-4000-8000-000000000002",
    revision: 0,
    projects: [],
    selection: null,
  };
  const id = "00000000-0000-4000-8000-000000000003";
  it("settles one-time secrets without storing them in the replica and clears on disconnect", async () => {
    const { connection, socket, ready } = startConnection();
    const listener = vi.fn();
    connection.subscribeWorkspace(() => undefined);
    connection.onTriggers(listener);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["webhook-triggers-v1"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    socket.serverSend({ type: "trigger.list", triggers: [] });
    expect(listener).toHaveBeenLastCalledWith([]);
    const pending = connection.requestTrigger({ kind: "list" }, id);
    socket.serverSend({
      type: "trigger.result",
      requestId: id,
      outcome: { status: "ok", triggers: [], secret: "once" },
    });
    await expect(pending).resolves.toMatchObject({ outcome: { secret: "once" } });
    expect(connection.triggers).toEqual([]);
    const interrupted = connection.requestTrigger({ kind: "list" }, id);
    socket.serverClose();
    await expect(interrupted).rejects.toThrow("disconnected");
    expect(connection.triggers).toBeNull();
    expect(listener).toHaveBeenLastCalledWith(null);
  });
  it("refuses requests to older daemons", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend(READY);
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const count = socket.sent.length;
    await expect(connection.requestTrigger({ kind: "list" }, id)).rejects.toThrow(
      "Update the daemon",
    );
    expect(socket.sent).toHaveLength(count);
    connection.disconnect();
  });
  it("returns daemon mutation errors to the caller", async () => {
    const { connection, socket, ready } = startConnection();
    connection.subscribeWorkspace(() => undefined);
    socket.serverOpen();
    socket.serverSend({ ...READY, capabilities: ["webhook-triggers-v1"] });
    await ready;
    socket.serverSend({ type: "workspace.snapshot", snapshot });
    const pending = connection.requestTrigger({ kind: "delete", id, expectedRevision: 1 }, id);
    socket.serverSend({
      type: "trigger.result",
      requestId: id,
      outcome: { status: "error", message: "Revision changed" },
    });
    await expect(pending).resolves.toMatchObject({
      outcome: { status: "error", message: "Revision changed" },
    });
    connection.disconnect();
  });
});

describe("attachment uploads", () => {
  const snapshot = {
    schemaVersion: 1 as const,
    machineId: "00000000-0000-4000-8000-000000000001",
    epoch: "00000000-0000-4000-8000-000000000002",
    revision: 0,
    projects: [],
    selection: null,
  };
  async function uploading(capabilities = [ATTACHMENT_UPLOADS_CAPABILITY]) {
    const started = startConnection();
    started.connection.subscribeWorkspace(() => undefined);
    started.socket.serverOpen();
    started.socket.serverSend({
      type: "daemon.ready",
      protocolVersion: "v1",
      daemonVersion: "0.1.0",
      status: "ready",
      capabilities,
    });
    await started.ready;
    started.socket.serverSend({ type: "workspace.snapshot", snapshot });
    return started;
  }
  const sentOf = (socket: FakeWebSocket) =>
    socket.sent.flatMap((raw) => {
      const parsed = parseClientMessage(raw);
      return parsed.success ? [parsed.data] : [];
    });
  const requests = (socket: FakeWebSocket) =>
    sentOf(socket).flatMap((message) => (message.type === "upload.request" ? [message] : []));
  const chunks = (socket: FakeWebSocket) =>
    sentOf(socket).flatMap((message) => (message.type === "upload.chunk" ? [message] : []));
  /** Plays the machine: accepts the upload, and answers `finish` with its reference. */
  function answer(socket: FakeWebSocket, kind: "begin" | "finish") {
    const request = requests(socket).find((message) => message.operation.kind === kind);
    if (!request) throw new Error(`No ${kind} sent`);
    const { operation } = request;
    socket.serverSend({
      type: "upload.result",
      requestId: request.requestId,
      outcome:
        operation.kind === "finish"
          ? {
              status: "ok",
              upload: { uploadId: operation.uploadId, name: "a.bin", mime: "x/y", size: 1 },
            }
          : { status: "ok" },
    });
    return operation.uploadId;
  }

  it("sends a file in chunks, a few at a time, and returns the machine's reference", async () => {
    const { connection, socket } = await uploading();
    const bytes = new Uint8Array(UPLOAD_CHUNK_BYTES * 6 + 10).map((_, i) => i % 251);
    const progress: number[] = [];
    const upload = connection.upload(new Blob([bytes]), {
      name: "a.bin",
      mime: "x/y",
      onProgress: (received) => progress.push(received),
    });
    await vi.waitFor(() => expect(requests(socket)).toHaveLength(1));
    expect(requests(socket)[0]).toMatchObject({ operation: { kind: "begin", size: bytes.length } });
    const uploadId = answer(socket, "begin");
    // Only the window goes out before the machine confirms anything.
    await vi.waitFor(() => expect(chunks(socket)).toHaveLength(4));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chunks(socket)).toHaveLength(4);
    let received = 0;
    for (let seq = 0; seq < 7; seq++) {
      await vi.waitFor(() => expect(chunks(socket).length).toBeGreaterThan(seq));
      received = Math.min(received + UPLOAD_CHUNK_BYTES, bytes.length);
      socket.serverSend({ type: "upload.progress", uploadId, received });
    }
    expect(chunks(socket).map((chunk) => chunk.seq)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const joined = chunks(socket).flatMap((chunk) =>
      Array.from(atob(chunk.data), (c) => c.charCodeAt(0)),
    );
    expect(joined).toEqual([...bytes]);
    await vi.waitFor(() => expect(requests(socket)).toHaveLength(2));
    answer(socket, "finish");
    await expect(upload).resolves.toMatchObject({ uploadId, name: "a.bin" });
    expect(progress.at(-1)).toBe(bytes.length);
  });

  it("refuses a file over the limit without contacting the machine", async () => {
    const { connection, socket } = await uploading();
    const sent = socket.sent.length;
    await expect(
      connection.upload({ size: MAX_UPLOAD_BYTES + 1 } as Blob, { name: "big.zip", mime: "" }),
    ).rejects.toThrow("big.zip is larger than 50 MB.");
    expect(socket.sent).toHaveLength(sent);
  });

  it("stops and tells the machine to discard the file when cancelled", async () => {
    const { connection, socket } = await uploading();
    const controller = new AbortController();
    const upload = connection.upload(new Blob([new Uint8Array(UPLOAD_CHUNK_BYTES * 8)]), {
      name: "a.bin",
      mime: "x/y",
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(requests(socket)).toHaveLength(1));
    const uploadId = answer(socket, "begin");
    await vi.waitFor(() => expect(chunks(socket)).toHaveLength(4));
    controller.abort();
    await expect(upload).rejects.toThrow();
    expect(requests(socket).at(-1)).toMatchObject({ operation: { kind: "cancel", uploadId } });
    expect(chunks(socket)).toHaveLength(4);
  });

  it("fails when the machine reports an error or the connection drops", async () => {
    const first = await uploading();
    const failed = first.connection.upload(new Blob([new Uint8Array(10)]), {
      name: "a.bin",
      mime: "x/y",
    });
    await vi.waitFor(() => expect(requests(first.socket)).toHaveLength(1));
    const uploadId = answer(first.socket, "begin");
    first.socket.serverSend({ type: "upload.error", uploadId, message: "Disk full" });
    await expect(failed).rejects.toThrow("Disk full");

    const second = await uploading();
    const dropped = second.connection.upload(new Blob([new Uint8Array(UPLOAD_CHUNK_BYTES * 8)]), {
      name: "a.bin",
      mime: "x/y",
    });
    await vi.waitFor(() => expect(requests(second.socket)).toHaveLength(1));
    answer(second.socket, "begin");
    await vi.waitFor(() => expect(chunks(second.socket)).toHaveLength(4));
    second.socket.serverClose();
    await expect(dropped).rejects.toThrow("Connection lost while uploading a.bin.");
  });

  it("never sends uploads to an older daemon", async () => {
    const { connection, socket } = await uploading([]);
    expect(connection.uploads).toBe(false);
    const sent = socket.sent.length;
    await expect(
      connection.upload(new Blob([new Uint8Array(4)]), { name: "a.bin", mime: "x/y" }),
    ).rejects.toThrow("needs a Concors update");
    expect(socket.sent).toHaveLength(sent);
  });

  it("tells the daemon it reads attachment lists longer than older clients could", async () => {
    const { socket } = await uploading();
    expect(JSON.parse(socket.sent[0]!).capabilities).toContain(ATTACHMENT_UPLOADS_CAPABILITY);
  });
});
