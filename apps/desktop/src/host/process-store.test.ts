import { afterEach, expect, it, vi } from "vitest";
import type { DaemonConnection, ConnectionState } from "@concors/daemon-client";
import { canInspectProcesses, createProcessStore } from "./process-store";

afterEach(() => vi.useRealTimers());
function fixture() {
  let stateListener: (state: ConnectionState) => void = () => undefined;
  let workspaceListener: () => void = () => undefined;
  const connection: Parameters<typeof createProcessStore>[0] = {
    state: {
      status: "ready",
      daemon: {
        protocolVersion: "v1",
        daemonVersion: "0.1.0",
        status: "ready",
        capabilities: ["machine-resources"],
      },
    },
    workspace: {
      schemaVersion: 1,
      machineId: "11111111-1111-4111-8111-111111111111",
      epoch: "11111111-1111-4111-8111-111111111111",
      revision: 1,
      projects: [],
      selection: null,
    },
    requestResource: vi.fn<DaemonConnection["requestResource"]>(async (_, requestId) => ({
      type: "resource.result",
      requestId,
      outcome: {
        status: "processes",
        snapshot: { sampledAt: Date.now(), processes: [], warnings: [] },
      },
    })),
    subscribe: (listener) => {
      stateListener = listener;
      return () => {
        stateListener = () => undefined;
      };
    },
    subscribeWorkspace: (listener) => {
      workspaceListener = () => listener(connection.workspace!);
      if (connection.workspace) workspaceListener();
      return () => {
        workspaceListener = () => undefined;
      };
    },
  };
  const ready = connection.state;
  const workspace = connection.workspace;
  return {
    connection,
    disconnect: () => {
      Object.assign(connection, { state: { status: "disconnected" }, workspace: null });
      stateListener(connection.state);
    },
    reconnect: () => {
      Object.assign(connection, { state: ready });
      stateListener(connection.state);
      Object.assign(connection, { workspace });
      workspaceListener();
    },
    resetWorkspace: () => {
      Object.assign(connection, {
        workspace: { ...workspace, epoch: "22222222-2222-4222-8222-222222222222" },
      });
      workspaceListener();
    },
  };
}

function deferReads(connection: Parameters<typeof createProcessStore>[0]) {
  const replies: ((sampledAt: number) => void)[] = [];
  vi.mocked(connection.requestResource).mockImplementation(
    (_, requestId) =>
      new Promise((resolve) => {
        replies.push((sampledAt) =>
          resolve({
            type: "resource.result",
            requestId,
            outcome: { status: "processes", snapshot: { sampledAt, processes: [], warnings: [] } },
          }),
        );
      }),
  );
  return replies;
}
it("shares one polling loop and stops after the last observer", async () => {
  vi.useFakeTimers();
  const { connection } = fixture();
  const store = createProcessStore(connection);
  const first = store.subscribe(vi.fn());
  const second = store.subscribe(vi.fn());
  await vi.advanceTimersByTimeAsync(0);
  expect(connection.requestResource).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000);
  expect(connection.requestResource).toHaveBeenCalledTimes(2);
  first();
  second();
  await vi.advanceTimersByTimeAsync(9000);
  expect(connection.requestResource).toHaveBeenCalledTimes(2);
});
it("keeps readings through a reconnect and ignores requests resolving after disposal", async () => {
  vi.useFakeTimers();
  const { connection, disconnect, reconnect } = fixture();
  const store = createProcessStore(connection);
  const off = store.subscribe(vi.fn());
  await vi.advanceTimersByTimeAsync(0);
  expect(store.getSnapshot().snapshot).not.toBeNull();
  disconnect();
  expect(store.getSnapshot()).toMatchObject({ snapshot: expect.anything(), error: null });
  await vi.advanceTimersByTimeAsync(9000);
  expect(connection.requestResource).toHaveBeenCalledTimes(1);
  reconnect();
  await vi.advanceTimersByTimeAsync(0);
  expect(connection.requestResource).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(3000);
  expect(connection.requestResource).toHaveBeenCalledTimes(3);
  off();
  const next = fixture();
  let finish: (result: Awaited<ReturnType<DaemonConnection["requestResource"]>>) => void = () =>
    undefined;
  vi.mocked(next.connection.requestResource).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pendingStore = createProcessStore(next.connection);
  const dispose = pendingStore.subscribe(vi.fn());
  dispose();
  finish({
    type: "resource.result",
    requestId: "id",
    outcome: { status: "processes", snapshot: { sampledAt: 1, processes: [], warnings: [] } },
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(pendingStore.getSnapshot().snapshot).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(9000);
  expect(next.connection.requestResource).toHaveBeenCalledTimes(1);
  const resubscribed = pendingStore.subscribe(vi.fn());
  expect(next.connection.requestResource).toHaveBeenCalledTimes(2);
  expect(pendingStore.getSnapshot().snapshot).toBeNull();
  resubscribed();
});

it("rejoins a pending read on the same connection and polls three seconds after it settles", async () => {
  vi.useFakeTimers();
  const { connection } = fixture();
  const replies = deferReads(connection);
  const store = createProcessStore(connection);
  store.subscribe(vi.fn())();
  const seen = vi.fn(() => store.getSnapshot());
  const off = store.subscribe(seen);
  expect(connection.requestResource).toHaveBeenCalledTimes(1);
  expect(store.getSnapshot().loading).toBe(true);
  replies[0]!(1);
  await vi.advanceTimersByTimeAsync(2999);
  expect(seen).toHaveLastReturnedWith({
    snapshot: { sampledAt: 1, processes: [], warnings: [] },
    error: null,
    loading: false,
  });
  expect(connection.requestResource).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(connection.requestResource).toHaveBeenCalledTimes(2);
  off();
});

it.each(["reconnect", "workspace reset"])(
  "does not rejoin a pending read after a %s while unsubscribed",
  async (change) => {
    vi.useFakeTimers();
    const { connection, disconnect, reconnect, resetWorkspace } = fixture();
    const replies = deferReads(connection);
    const store = createProcessStore(connection);
    store.subscribe(vi.fn())();
    if (change === "reconnect") {
      disconnect();
      reconnect();
    } else {
      resetWorkspace();
    }
    const off = store.subscribe(vi.fn());
    expect(connection.requestResource).toHaveBeenCalledTimes(2);
    replies[0]!(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot()).toMatchObject({ snapshot: null, loading: true });
    replies[1]!(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().snapshot?.sampledAt).toBe(2);
    off();
  },
);

it.each(["subscribed", "unsubscribed"])(
  "invalidates an in-flight read on explicit refresh while %s",
  async (observers) => {
    vi.useFakeTimers();
    const { connection } = fixture();
    const replies = deferReads(connection);
    const store = createProcessStore(connection);
    let off = store.subscribe(vi.fn());
    if (observers === "unsubscribed") off();
    const refresh = store.refresh();
    if (observers === "unsubscribed") {
      expect(connection.requestResource).toHaveBeenCalledTimes(1);
      off = store.subscribe(vi.fn());
    }
    expect(connection.requestResource).toHaveBeenCalledTimes(2);
    replies[1]!(2);
    replies[0]!(1);
    await refresh;
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().snapshot?.sampledAt).toBe(2);
    off();
  },
);

it("tells a machine that cannot list processes from one with nothing to list", () => {
  const snapshot = (warnings: string[]) => ({ sampledAt: 1, processes: [], warnings });
  expect(
    canInspectProcesses(
      snapshot([
        "Process inspection is available on Linux machines. Whole-machine CPU and RAM remain available on other platforms.",
      ]),
    ),
  ).toBe(false);
  expect(canInspectProcesses(snapshot([]))).toBe(true);
  expect(
    canInspectProcesses(snapshot(["Process scan limited to 8,192 operating-system entries."])),
  ).toBe(true);
});
