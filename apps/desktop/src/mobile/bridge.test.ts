import { afterEach, expect, it, vi } from "vitest";

async function setup() {
  vi.useFakeTimers();
  vi.resetModules();
  const nativeWindow = {
    addEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    ReactNativeWebView: { postMessage: vi.fn() },
    concorsMobileReceive: undefined as undefined | ((message: unknown) => void),
  };
  vi.stubGlobal("window", nativeWindow);
  const { embeddedConnection } = await import("./bridge");
  const connection = embeddedConnection(() => "native-session");
  const result = connection.connect().then(
    () => "ready",
    (error: unknown) => error,
  );
  await vi.advanceTimersByTimeAsync(0);
  return { connection, nativeWindow, result };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("accepts a native bridge reply delayed by cold WebView startup", async () => {
  const { connection, nativeWindow, result } = await setup();
  await vi.advanceTimersByTimeAsync(6_000);
  expect(connection.state.status).toBe("handshaking");
  nativeWindow.concorsMobileReceive?.({
    type: "protocol",
    connectionId: "native-session",
    message: {
      type: "daemon.ready",
      protocolVersion: "v1",
      daemonVersion: "0.2.0",
      status: "ready",
    },
  });
  expect(await result).toBe("ready");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(connection.state.status).toBe("ready");
  connection.disconnect();
});

it("leaves silence to the native host, which hears the machine's heartbeats", async () => {
  const { connection, nativeWindow, result } = await setup();
  nativeWindow.concorsMobileReceive?.({
    type: "protocol",
    connectionId: "native-session",
    message: {
      type: "daemon.ready",
      protocolVersion: "v1",
      daemonVersion: "0.2.0",
      status: "ready",
      capabilities: ["heartbeat"],
    },
  });
  expect(await result).toBe("ready");
  // No heartbeat crosses the bridge. Giving up here would strand the replica on a good socket.
  await vi.advanceTimersByTimeAsync(120_000);
  expect(connection.state.status).toBe("ready");
  connection.disconnect();
});

it("keeps one replica through a native reconnect, speaking through the new socket", async () => {
  vi.useFakeTimers();
  vi.resetModules();
  const nativeWindow = {
    addEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    ReactNativeWebView: { postMessage: vi.fn() },
    concorsMobileReceive: undefined as undefined | ((message: unknown) => void),
  };
  vi.stubGlobal("window", nativeWindow);
  const { embeddedConnection } = await import("./bridge");
  const link = { connectionId: "first" as string | null };
  const connection = embeddedConnection(() => link.connectionId);
  const states: string[] = [];
  connection.subscribe((state) => states.push(state.status));
  const ready = (connectionId: string) =>
    nativeWindow.concorsMobileReceive?.({
      type: "protocol",
      connectionId,
      message: {
        type: "daemon.ready",
        protocolVersion: "v1",
        daemonVersion: "0.2.0",
        status: "ready",
      },
    });
  const sent = () =>
    nativeWindow.ReactNativeWebView.postMessage.mock.calls
      .map(([raw]) => JSON.parse(raw as string) as { type: string; connectionId?: string })
      .filter((message) => message.type === "protocol")
      .map((message) => message.connectionId);
  const first = connection.connect();
  await vi.advanceTimersByTimeAsync(0);
  ready("first");
  await first;
  // The native host replaced its socket: the old ID goes, a new one arrives.
  link.connectionId = null;
  connection.disconnect({ reconnecting: true });
  link.connectionId = "second";
  nativeWindow.ReactNativeWebView.postMessage.mockClear();
  const second = connection.connect();
  await vi.advanceTimersByTimeAsync(0);
  ready("first");
  expect(connection.state.status).toBe("handshaking");
  ready("second");
  await second;
  expect(sent()).toEqual(expect.arrayContaining(["second"]));
  expect(sent()).not.toContain("first");
  expect(states.at(-1)).toBe("ready");
  connection.disconnect();
});

it("still fails when the native bridge never answers", async () => {
  const { connection, result } = await setup();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await result).toMatchObject({ error: { code: "HANDSHAKE_TIMEOUT" } });
  expect(connection.state.status).toBe("error");
  connection.disconnect();
});

it("only forwards foreground events from the current account scope", async () => {
  const { connection, nativeWindow, result } = await setup();
  nativeWindow.concorsMobileReceive?.({ type: "foreground", scope: "old-account" });
  expect(nativeWindow.dispatchEvent).not.toHaveBeenCalled();
  nativeWindow.concorsMobileReceive?.({
    type: "state",
    state: {
      scope: "current-account",
      me: null,
      organizations: [],
      machines: [],
      machineId: null,
      connectionId: null,
      phase: "idle",
      message: null,
      capabilities: {
        version: 1,
        remoteAccess: false,
        pushNotifications: false,
        accountDeletion: false,
      },
      demo: false,
      native: true,
      systemDark: false,
      preferences: { theme: "system", corners: "subtle", sound: false },
      pushEnabled: false,
      target: {},
      supportUrl: "https://example.test/support",
      privacyUrl: "https://example.test/privacy",
      apiUrl: "https://example.test",
      endpointLabel: "Not connected",
    },
  });
  nativeWindow.concorsMobileReceive?.({ type: "foreground", scope: "old-account" });
  expect(nativeWindow.dispatchEvent).not.toHaveBeenCalled();
  nativeWindow.concorsMobileReceive?.({ type: "foreground", scope: "current-account" });
  expect(nativeWindow.dispatchEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "concors-foreground" }),
  );
  connection.disconnect();
  await result;
});

it("allows cancelling an organization change before any host request is sent", async () => {
  const { connection, nativeWindow, result } = await setup();
  const { guardMobileLeave, hostAction } = await import("./bridge");
  const guard = vi.fn().mockResolvedValue(false);
  const off = guardMobileLeave(guard);
  nativeWindow.ReactNativeWebView.postMessage.mockClear();
  await hostAction({ kind: "switch-organization", organizationId: "another-org" });
  expect(guard).toHaveBeenCalledOnce();
  expect(nativeWindow.ReactNativeWebView.postMessage).not.toHaveBeenCalled();
  off();
  connection.disconnect();
  await result;
});
