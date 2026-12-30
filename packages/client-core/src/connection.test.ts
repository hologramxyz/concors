import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DaemonConnection,
  describeDaemonEndpoint,
  type WebSocketLike,
} from "@concors/daemon-client";
import { HEARTBEAT_CAPABILITY, HEARTBEAT_SILENCE_MS } from "@concors/protocol";
import {
  CONNECTION_RETRYING,
  ConnectionAccessError,
  ConnectionController,
  WAKE_PROBE_MS,
  connectionNotice,
  connectionRefusal,
} from "./connection.ts";

const machineId = "11111111-1111-4111-8111-111111111111";
const snapshot = {
  schemaVersion: 1,
  machineId,
  epoch: machineId,
  revision: 1,
  projects: [],
  selection: null,
};
class Socket implements WebSocketLike {
  readyState = 0;
  sent: unknown[] = [];
  listeners = new Map<
    string,
    ((event: { data: unknown; code: number; reason: string }) => void)[]
  >();
  addEventListener(
    type: string,
    listener: (event: { data: unknown; code: number; reason: string }) => void,
  ) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }
  close() {
    this.readyState = 3;
  }
  event(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? [])
      listener({ data, code: 1006, reason: "network lost" });
  }
  message(data: unknown) {
    this.event("message", JSON.stringify(data));
  }
  ready(id = machineId, capabilities?: string[]) {
    this.readyState = 1;
    this.event("open");
    this.message({
      type: "daemon.ready",
      protocolVersion: "v1",
      daemonVersion: "0.1.0",
      status: "ready",
      ...(capabilities ? { capabilities } : {}),
    });
    this.message({ type: "workspace.snapshot", snapshot: { ...snapshot, machineId: id } });
  }
}
function setup() {
  const sockets: Socket[] = [];
  const create = vi.fn(
    async () =>
      new DaemonConnection({
        endpoint: describeDaemonEndpoint("wss://gateway.example/ws"),
        client: { kind: "mobile", name: "test", version: "0.1.0" },
        webSocketFactory: () => {
          const socket = new Socket();
          sockets.push(socket);
          return socket;
        },
      }),
  );
  const controller = new ConnectionController(create, machineId);
  return { controller, create, sockets };
}
afterEach(() => vi.useRealTimers());
describe("mobile connection lifecycle", () => {
  it("stops automatically retrying revoked access until the user retries", async () => {
    vi.useFakeTimers();
    const create = vi.fn(async () => {
      throw new ConnectionAccessError("Sign in again");
    });
    const controller = new ConnectionController(create);
    controller.setAvailable(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      message: "Sign in again",
      transport: null,
    });
    controller.retry();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(create).toHaveBeenCalledTimes(2);
    controller.dispose();
  });
  it("keeps a read-only snapshot in background and obtains fresh credentials on resume", async () => {
    const { controller, sockets, create } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready();
    expect(controller.getSnapshot().phase).toBe("ready");
    controller.setAvailable(false);
    expect(sockets[0]!.readyState).toBe(3);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      transport: null,
      workspace: snapshot,
    });
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[1]!.ready();
    expect(create).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().phase).toBe("ready");
    controller.dispose();
  });
  it("retries with backoff and ignores callbacks from a disconnected socket", async () => {
    vi.useFakeTimers();
    const { controller, sockets, create } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready();
    sockets[0]!.event("close");
    expect(controller.getSnapshot().phase).toBe("error");
    await vi.advanceTimersByTimeAsync(1000);
    expect(create).toHaveBeenCalledTimes(2);
    sockets[0]!.message({ type: "workspace.snapshot", snapshot: { ...snapshot, revision: 999 } });
    sockets[1]!.ready();
    expect(controller.getSnapshot().workspace?.revision).toBe(1);
    controller.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(create).toHaveBeenCalledTimes(2);
  });
  it("keeps a live socket when the app comes back, and replaces a dead one without waiting", async () => {
    vi.useFakeTimers();
    const { controller, sockets, create } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready();
    controller.wake();
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().phase).toBe("ready");
    // The socket dies while the app is suspended, and fails again while it is still away.
    sockets[0]!.event("close");
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.resolve();
    sockets[1]!.event("close");
    expect(create).toHaveBeenCalledTimes(2);
    // Back in front: no waiting out the two-second backoff.
    controller.wake();
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(3);
    sockets[2]!.ready();
    expect(controller.getSnapshot().phase).toBe("ready");
    controller.dispose();
  });
  it("replaces a socket that died silently while the app was away, and keeps one that answers", async () => {
    vi.useFakeTimers();
    const { controller, sockets, create } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready();
    // Even a healthy socket gets a fresh layout on return, without a liveness probe.
    await vi.advanceTimersByTimeAsync(0);
    const sent = sockets[0]!.sent.length;
    controller.wake();
    expect(sockets[0]!.sent.slice(sent)).toEqual([{ type: "workspace.subscribe" }]);
    sockets[0]!.message({ type: "agent.list", agents: [] });
    sockets[0]!.message({ type: "workspace.snapshot", snapshot });
    // Suspended past a heartbeat on a socket that still answers: it is kept.
    await vi.advanceTimersByTimeAsync(20_000);
    controller.wake();
    const probe = sockets[0]!.sent.at(-1) as { type: string; requestId: string };
    expect(probe.type).toBe("terminal.request");
    // Until it answers, it is not known to be alive, so nothing may look sendable.
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", verifying: true });
    sockets[0]!.message({
      type: "terminal.result",
      requestId: probe.requestId,
      outcome: { status: "ok", sessions: [] },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().verifying).toBe(false);
    await vi.advanceTimersByTimeAsync(WAKE_PROBE_MS);
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().phase).toBe("ready");
    // Suspended again, and iOS dropped the socket without closing it: replaced in seconds,
    // not after the 45 s heartbeat watchdog.
    await vi.advanceTimersByTimeAsync(20_000);
    controller.wake();
    expect(controller.getSnapshot().verifying).toBe(true);
    // The dead socket is never published as sendable on its way out.
    const sendable = vi.fn();
    const stop = controller.subscribe(() => {
      const { phase, verifying } = controller.getSnapshot();
      if (phase === "ready" && !verifying) sendable();
    });
    await vi.advanceTimersByTimeAsync(WAKE_PROBE_MS);
    stop();
    expect(sendable).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toMatchObject({ phase: "reconnecting", verifying: false });
    sockets[1]!.ready();
    expect(controller.getSnapshot().phase).toBe("ready");
    controller.dispose();
  });
  it("replaces a socket silent past the heartbeat limit as soon as the app is back", async () => {
    vi.useFakeTimers();
    const { controller, sockets, create } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready(machineId, [HEARTBEAT_CAPABILITY]);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_SILENCE_MS + 1);
    controller.wake();
    await Promise.resolve();
    // No probe to wait out and no backoff: the new socket is already being opened.
    expect(create).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toMatchObject({ phase: "reconnecting", workspace: snapshot });
    sockets[1]!.ready();
    expect(controller.getSnapshot().phase).toBe("ready");
    controller.dispose();
  });
  it("asks a machine without heartbeats before replacing its socket, however long it was quiet", async () => {
    vi.useFakeTimers();
    const { controller, sockets, create } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_SILENCE_MS + 1);
    controller.wake();
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    const probe = sockets[0]!.sent.at(-1) as { type: string; requestId: string };
    expect(probe.type).toBe("terminal.request");
    sockets[0]!.message({
      type: "terminal.result",
      requestId: probe.requestId,
      outcome: { status: "ok", sessions: [] },
    });
    await vi.advanceTimersByTimeAsync(WAKE_PROBE_MS);
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", verifying: false });
    controller.dispose();
  });
  it("discards a connection ticket resolved after the user left the machine", async () => {
    const { sockets, create } = setup();
    let resolve: (connection: DaemonConnection) => void = () => undefined;
    const controller = new ConnectionController(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    controller.setAvailable(true);
    controller.dispose();
    resolve(await create());
    await Promise.resolve();
    expect(sockets).toHaveLength(0);
  });
  it("refuses workspace data from a different machine", async () => {
    const { controller, sockets } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    sockets[0]!.ready("22222222-2222-4222-8222-222222222222");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      workspace: null,
      transport: null,
    });
    controller.dispose();
  });
  it("times out a socket that never opens rather than hanging forever", async () => {
    vi.useFakeTimers();
    const { controller, sockets } = setup();
    controller.setAvailable(true);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(controller.getSnapshot().phase).toBe("error");
    expect(sockets[0]!.readyState).toBe(3);
    controller.dispose();
  });
});

describe("what the app says about its machine", () => {
  const lists = { machines: true, organizations: true };
  const loaded = { machines: false, organizations: false };
  it("says nothing about a failed list over a machine that is in use", () => {
    expect(connectionNotice({ phase: "ready", message: null }, lists)).toBeNull();
  });
  it("says a list failed to load while there is no machine to use", () => {
    expect(connectionNotice({ phase: "connecting", message: null }, lists)).toBe(
      "Could not load machines. Retry when connected.",
    );
    expect(
      connectionNotice({ phase: "idle", message: null }, { ...loaded, organizations: true }),
    ).toBe("Could not load organizations. Retry when connected.");
  });
  it("puts what stopped the machine before a failed list", () => {
    expect(connectionNotice({ phase: "error", message: "Access revoked" }, lists)).toBe(
      "Access revoked",
    );
  });
  it("calls a connection refused only once it has stopped retrying", () => {
    expect(connectionRefusal({ phase: "error", message: "Access revoked" })).toBe("Access revoked");
    expect(connectionRefusal({ phase: "error", message: CONNECTION_RETRYING })).toBeNull();
    expect(connectionRefusal({ phase: "ready", message: null })).toBeNull();
  });
});
