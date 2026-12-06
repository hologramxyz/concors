import type { DaemonConnection } from "@concors/daemon-client";
import { newRequestId } from "@concors/client-core";
import { RESOURCES_CAPABILITY, type ProcessSnapshot } from "@concors/protocol";

export interface ProcessState {
  snapshot: ProcessSnapshot | null;
  error: string | null;
  loading: boolean;
}
export const EMPTY_PROCESSES: ProcessState = { snapshot: null, error: null, loading: false };
/** A machine says it cannot list processes only in this sentence, which every daemon sends. */
export const isInspectionWarning = (warning: string) =>
  warning.startsWith("Process inspection is available on Linux");
export const canInspectProcesses = (snapshot: ProcessSnapshot) =>
  !snapshot.warnings.some(isInspectionWarning);
const stores = new WeakMap<DaemonConnection, ReturnType<typeof createProcessStore>>();
export function processStore(connection: DaemonConnection) {
  let store = stores.get(connection);
  if (!store) {
    store = createProcessStore(connection);
    stores.set(connection, store);
  }
  return store;
}
export function createProcessStore(
  connection: Pick<
    DaemonConnection,
    "state" | "workspace" | "requestResource" | "subscribe" | "subscribeWorkspace"
  >,
) {
  let state: ProcessState = EMPTY_PROCESSES;
  let pending: { machineId: string; epoch: string } | null = null;
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;
  let unsubscribeWorkspace: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const update = (next: ProcessState) => {
    state = next;
    for (const notify of listeners) notify();
  };
  const stopObserving = () => {
    unsubscribe?.();
    unsubscribeWorkspace?.();
    unsubscribe = unsubscribeWorkspace = undefined;
  };
  const invalidateWorkspace = () => {
    const workspace = connection.workspace;
    if (
      pending &&
      (pending.machineId !== workspace?.machineId || pending.epoch !== workspace.epoch)
    ) {
      pending = null;
      return true;
    }
    return false;
  };
  const read = async () => {
    if (!listeners.size) return;
    clearTimeout(timer);
    if (connection.state.status !== "ready") {
      pending = null;
      update({
        snapshot: null,
        loading: false,
        error: "Connect to a machine to inspect its resources.",
      });
      return;
    }
    if (!connection.state.daemon.capabilities?.includes(RESOURCES_CAPABILITY)) {
      pending = null;
      update({
        snapshot: null,
        loading: false,
        error: "Update the machine daemon to inspect processes.",
      });
      return;
    }
    invalidateWorkspace();
    const workspace = connection.workspace;
    if (!workspace) return;
    if (pending) {
      if (!state.snapshot && !state.loading) update({ snapshot: null, error: null, loading: true });
      return;
    }
    const request = { machineId: workspace.machineId, epoch: workspace.epoch };
    pending = request;
    if (!state.snapshot) update({ snapshot: null, error: null, loading: true });
    try {
      const result = await connection.requestResource({ kind: "processes" }, newRequestId());
      if (pending !== request || !listeners.size) return;
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      if (result.outcome.status !== "processes") throw new Error("Unexpected process response.");
      update({ snapshot: result.outcome.snapshot, error: null, loading: false });
    } catch (error) {
      if (pending === request && listeners.size)
        update({
          snapshot: null,
          loading: false,
          error: error instanceof Error ? error.message : "Could not inspect processes.",
        });
    } finally {
      if (pending === request) {
        pending = null;
        if (listeners.size) timer = setTimeout(() => void read(), 3000);
        else stopObserving();
      }
    }
  };
  return {
    scope: newRequestId(),
    getSnapshot: () => state,
    refresh() {
      pending = null;
      if (!listeners.size) stopObserving();
      return read();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      if (listeners.size === 1) {
        update(EMPTY_PROCESSES);
        if (!unsubscribe) {
          unsubscribe = connection.subscribe(() => {
            if (connection.state.status !== "ready") {
              pending = null;
              stalled = true;
              clearTimeout(timer);
              if (!listeners.size) return stopObserving();
              // Keep the last list on screen through a reconnect; the workspace resync refreshes it.
              update(
                state.snapshot
                  ? { ...state, loading: false }
                  : {
                      snapshot: null,
                      loading: false,
                      error: "Machine disconnected. Reconnect to inspect resources.",
                    },
              );
            } else void read();
          });
          unsubscribeWorkspace = connection.subscribeWorkspace(() => {
            const invalidated = invalidateWorkspace();
            if (!listeners.size) {
              if (!pending) stopObserving();
            } else if (!state.snapshot || stalled || invalidated) {
              stalled = false;
              void read();
            }
          });
        }
        void read();
      }
      return () => {
        listeners.delete(notify);
        if (!listeners.size) {
          clearTimeout(timer);
          // Watch for connection or workspace changes until an unobserved read settles.
          if (!pending) stopObserving();
        }
      };
    },
  };
}
