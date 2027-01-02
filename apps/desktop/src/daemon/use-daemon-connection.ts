import { WorkspaceOperationSchema } from "@concors/protocol";
import {
  DisconnectedError,
  type DaemonConnection,
  type ConnectionState,
  type DaemonEndpoint,
} from "@concors/daemon-client";
import type { ClientInfo, WorkspaceSnapshot, WorkspaceOperation } from "@concors/protocol";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { detectPlatform } from "@/lib/platform";
import { api } from "@/auth/api";
import { connectHost } from "./connect-host";
import { DISCONNECTED, HostConnectionPool } from "./connection-pool";
import { APP_VERSION } from "@/version";

const CLIENT_INFO: ClientInfo = {
  kind: "desktop",
  name: "concors-desktop",
  version: APP_VERSION,
  platform: detectPlatform(),
};

export interface DaemonConnectionHandle {
  readonly state: ConnectionState;
  readonly transport: DaemonConnection | null;
  readonly workspace: WorkspaceSnapshot | null;
  readonly workspaceReady: boolean;
  readonly execute: (operation: WorkspaceOperation) => Promise<void>;
  /**
   * What to tell the user. A dropped connection that is being restored stays "connected" for
   * `RECONNECT_NOTICE_MS` so routine blips (token rotation) never flash a notice, then turns
   * "reconnecting", and "offline" once it has lasted `UNREACHABLE_MS`. Gate edits on `state`, not
   * on this.
   */
  readonly link: "connected" | "reconnecting" | "offline";
  /**
   * A failure that needs the user; transient errors while reconnecting are not reported. It holds
   * through the retries that follow, so what is said about it does not come and go with each.
   */
  readonly error: string | null;
  /**
   * This machine could not be reached, as opposed to still being reached at launch. It holds
   * through the retries that follow a failure, until the connection is ready again.
   */
  readonly failed: boolean;
  /** Retry immediately instead of waiting for the current backoff. */
  readonly reconnectNow: () => void;
}

const RECONNECT_NOTICE_MS = 2_000;
/** A restart or an update is over by now; a machine away longer is out of reach. */
const UNREACHABLE_MS = 60_000;
/** A tick this late means the device slept or the app was suspended, even with the window up. */
const WAKE_TICK_MS = 10_000;
const WAKE_GAP_MS = 30_000;

/**
 * A machine left behind stays connected this long, so switching back is instant. Idle sockets are
 * cheap (a workspace subscription and a token renewal every few minutes); a handful is the cap.
 */
const pool = new HostConnectionPool({ idleMs: 10 * 60_000, maxIdle: 4 });
if (typeof window !== "undefined") {
  window.addEventListener("offline", () => pool.offline());
  window.addEventListener("online", () => pool.resume());
  // Sleep and App Nap hold timers back, so token renewal can miss its window unnoticed; the
  // gateway then cuts the socket while the device cannot hear it. Catch up when the app returns.
  window.addEventListener("focus", () => pool.wake());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pool.wake();
  });
  let tick = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - tick > WAKE_GAP_MS) pool.wake();
    tick = now;
  }, WAKE_TICK_MS);
}

function connectionKey(endpoint: DaemonEndpoint | null, machineId: string, scope: string) {
  // A restarted local gateway may get the same port with a new token.
  return `${scope}:${machineId}:${endpoint?.url}:${endpoint?.token ?? ""}`;
}

/** Check an exact endpoint during machine discovery without opening a new connection. */
export function hasEstablishedConnection(
  endpoint: DaemonEndpoint | null,
  machineId: string,
  scope: string,
): boolean {
  if (!endpoint) return false;
  const snapshot = pool.peek(connectionKey(endpoint, machineId, scope));
  return !!snapshot && (snapshot.state.status === "ready" || snapshot.restoringSince !== null);
}

function acquire(
  endpoint: DaemonEndpoint,
  machineId: string,
  scope: string,
  listener: () => void,
): () => void {
  return pool.acquire(
    { key: connectionKey(endpoint, machineId, scope), scope, machineId },
    (handlers) =>
      connectHost({
        endpoint,
        machineId,
        api,
        client: CLIENT_INFO,
        isOnline: () => navigator.onLine,
        ...handlers,
      }),
    listener,
  );
}

/** Starts connecting before the user commits (e.g. on hover), so selecting the machine is quicker. */
export function prewarmDaemonConnection(
  endpoint: DaemonEndpoint | null,
  machineId: string,
  scope: string,
) {
  if (endpoint && scope) acquire(endpoint, machineId, scope, () => undefined)();
}

/**
 * Keeps one `DaemonConnection` alive for the given endpoint, reconnecting with exponential backoff
 * when it drops. Backoff policy lives here (in the client app) on purpose: a bundled local daemon
 * and a remote VPS deserve different treatment, and that is a product decision, not a protocol one.
 * Every caller asking for the same machine shares one connection, and it outlives them briefly.
 */
export function useDaemonConnection(
  endpoint: DaemonEndpoint | null,
  machineId = "local",
  scope = "",
): DaemonConnectionHandle {
  const key = connectionKey(endpoint, machineId, scope);
  const subscribe = useCallback(
    (listener: () => void) =>
      endpoint === null ? () => undefined : acquire(endpoint, machineId, scope, listener),
    [endpoint, machineId, scope],
  );
  const snapshot = useSyncExternalStore(subscribe, () =>
    endpoint === null ? DISCONNECTED : (pool.peek(key) ?? DISCONNECTED),
  );
  // Runs after any connection released in the same commit, so those are closed, not kept.
  useEffect(() => pool.setScope(scope), [scope]);

  const { state: current, transport, restoringSince } = snapshot;
  const [drop, setDrop] = useState<{ id: string; link: "reconnecting" | "offline" } | null>(null);
  const restoring = restoringSince === null ? null : `${key}:${restoringSince}`;
  useEffect(() => {
    if (restoring === null || restoringSince === null) return;
    const after = (ms: number, link: "reconnecting" | "offline") =>
      setTimeout(
        () => setDrop({ id: restoring, link }),
        Math.max(0, restoringSince + ms - Date.now()),
      );
    const timers = [after(RECONNECT_NOTICE_MS, "reconnecting"), after(UNREACHABLE_MS, "offline")];
    return () => timers.forEach(clearTimeout);
  }, [restoring, restoringSince]);
  const dropped = restoring !== null && drop?.id === restoring ? drop.link : null;

  const message = current.status === "error" && restoring === null ? current.error.message : null;
  const [failure, setFailure] = useState<{ key: string; message: string | null } | null>(null);
  const known = failure?.key === key ? failure : null;
  if (current.status === "ready") {
    if (known) setFailure(null);
  } else if (message !== null ? known?.message !== message : dropped !== null && !known)
    setFailure({ key, message });
  // A retry that got past the failure and lost the machine anyway is a drop like any other.
  const held = current.status === "ready" || dropped !== null ? null : known?.message;
  const error = message ?? held ?? null;
  const failed = error !== null || dropped !== null || known !== null;
  return useMemo<DaemonConnectionHandle>(
    () => ({
      state: current,
      transport: transport?.endpoint.url === endpoint?.url ? transport : null,
      workspace: snapshot.workspace,
      workspaceReady: snapshot.workspaceReady,
      execute: async (operation) => {
        const connection = pool.peek(key)?.transport;
        if (!connection?.workspace || connection.endpoint.url !== endpoint?.url)
          throw new DisconnectedError("Reconnect to edit this project");
        const result = await connection.executeWorkspace({
          type: "workspace.command",
          commandId: crypto.randomUUID(),
          epoch: connection.workspace.epoch,
          operation: WorkspaceOperationSchema.parse(operation),
        });
        if (result.outcome.status === "rejected") throw new Error(result.outcome.message);
      },
      link:
        current.status === "ready"
          ? "connected"
          : restoring === null
            ? "offline"
            : (dropped ?? "connected"),
      error,
      failed,
      reconnectNow: () => pool.reconnect(key),
    }),
    [key, current, transport, endpoint?.url, snapshot, restoring, dropped, error, failed],
  );
}

/** Machines this device currently holds a live connection to, whether shown or idle. */
export function useReadyMachines(scope: string): ReadonlySet<string> {
  const ids = useSyncExternalStore(
    (listener) => pool.watch(listener),
    () => [...pool.readyMachines(scope)].sort().join("\n"),
  );
  return useMemo(() => new Set(ids ? ids.split("\n") : []), [ids]);
}
