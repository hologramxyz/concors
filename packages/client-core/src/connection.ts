import { ApiError } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import {
  HEARTBEAT_CAPABILITY,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_SILENCE_MS,
  type AgentInfo,
  type TerminalInfo,
  type WorkspaceSnapshot,
} from "@concors/protocol";
/**
 * How long a socket the app came back to has to answer before it is replaced. One that survived
 * the suspension answers at once; one iOS dropped without closing never does.
 */
export const WAKE_PROBE_MS = 2_000;
/** A user action is required; repeating the same access request must not loop indefinitely. */
export class ConnectionAccessError extends Error {}
/** A fresh machine listing can resolve this pause. A refusal must wait for an explicit retry. */
export class MachineUnavailableError extends ConnectionAccessError {}
/** What a failed connection says while it retries by itself; any other error has stopped. */
export const CONNECTION_RETRYING =
  "Could not connect. Retrying automatically; your sessions stay on the machine.";
interface Shown {
  readonly phase: string;
  readonly message: string | null;
}
/** Why the machine refused this device, or null while the connection is fine or still retrying. */
export function connectionRefusal({ phase, message }: Shown): string | null {
  return phase === "error" && message && message !== CONNECTION_RETRYING ? message : null;
}
/**
 * The one notice the app shows about its machine. What stopped the machine comes first: it is what
 * the screen is about. A list that failed to load says nothing over a machine that is in use: it is
 * asked for again, and until then the notice would call a working chat broken.
 */
export function connectionNotice(
  { phase, message }: Shown,
  failed: { readonly machines: boolean; readonly organizations: boolean },
): string | null {
  if (phase === "error" && message) return message;
  if (phase === "ready") return message;
  if (failed.machines) return "Could not load machines. Retry when connected.";
  if (failed.organizations) return "Could not load organizations. Retry when connected.";
  return message;
}
export interface ConnectionSnapshot {
  phase: "idle" | "connecting" | "ready" | "reconnecting" | "paused" | "error";
  /**
   * The app came back to a socket that has gone quiet, and it has not answered yet. It is still
   * the transport, but nothing should look sendable until it proves it is alive.
   */
  verifying: boolean;
  waitingForMachine?: boolean;
  transport: DaemonConnection | null;
  workspace: WorkspaceSnapshot | null;
  agents: readonly AgentInfo[];
  terminals: readonly TerminalInfo[];
  message: string | null;
}
/** One selected machine. The host supplies AppState/network availability. */
export class ConnectionController {
  private value: ConnectionSnapshot = {
    phase: "idle",
    verifying: false,
    transport: null,
    workspace: null,
    agents: [],
    terminals: [],
    message: null,
  };
  private readonly listeners = new Set<() => void>();
  private readonly create: (signal: AbortSignal) => Promise<DaemonConnection>;
  private readonly expectedMachineId: string | undefined;
  private available = false;
  private disposed = false;
  private generation = 0;
  private failures = 0;
  private authRetried = false;
  private opaqueRetried = false;
  private blocked = false;
  private abort: AbortController | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private deadline: ReturnType<typeof setTimeout> | undefined;
  private probe: ReturnType<typeof setTimeout> | undefined;
  private connection: DaemonConnection | null = null;
  private cleanup: (() => void)[] = [];
  constructor(
    create: (signal: AbortSignal) => Promise<DaemonConnection>,
    expectedMachineId?: string,
  ) {
    this.create = create;
    this.expectedMachineId = expectedMachineId;
  }
  getSnapshot = (): ConnectionSnapshot => this.value;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(update: Partial<ConnectionSnapshot>): void {
    this.value = { ...this.value, ...update };
    for (const listener of this.listeners) listener();
  }
  setAvailable(available: boolean): void {
    if (this.disposed || available === this.available) return;
    this.available = available;
    this.stopAttempt();
    if (this.blocked) return;
    if (available) {
      this.failures = 0;
      void this.attempt();
    } else
      this.publish({
        phase: "paused",
        transport: null,
        message: "Connection paused. Reconnect when the app is active and online.",
      });
  }
  /**
   * The app is back in front. A socket that survived is kept; one that died while the app was
   * away is replaced now instead of after its backoff.
   *
   * A socket can also die without closing while the app is suspended. It still looks ready, and
   * the heartbeat watchdog would take up to 45 s to give up on it, with the chat stuck meanwhile.
   * So one that has missed a heartbeat is asked something: anything back within a few seconds
   * keeps it, and silence replaces it straight away. One with heartbeats that has been silent for
   * longer than the watchdog allows is not asked at all: the watchdog is about to drop it whatever it answers, and waiting for
   * that, then for the backoff after it, only delays the reconnect the person is watching.
   */
  wake = (): void => {
    if (!this.available || this.disposed || this.blocked) return;
    const connection = this.connection;
    if (this.value.phase === "ready" && connection) {
      const since = connection.lastMessageAt;
      // A healthy heartbeat says nothing about the layout while the phone was suspended.
      if (this.probe) return;
      connection.refreshWorkspace();
      const silence = Date.now() - since;
      if (silence <= HEARTBEAT_INTERVAL_MS) return;
      // Only a machine that sends heartbeats is proven dead by that silence: one that sends none
      // can be idle that long on a healthy socket, so it is asked like any other quiet one.
      const heartbeats =
        connection.state.status === "ready" &&
        connection.state.daemon.capabilities?.includes(HEARTBEAT_CAPABILITY);
      if (heartbeats && silence > HEARTBEAT_SILENCE_MS) {
        this.stopAttempt();
        this.failures = 0;
        void this.attempt();
        return;
      }
      const generation = this.generation;
      const settle = () => {
        if (generation === this.generation && this.value.verifying)
          this.publish({ verifying: false });
      };
      void connection.requestTerminal({ kind: "list" }, newRequestId()).then(settle, () => {
        /* Only whether anything arrives matters. */
      });
      this.publish({ verifying: true });
      this.probe = setTimeout(() => {
        this.probe = undefined;
        if (
          generation !== this.generation ||
          !this.available ||
          this.disposed ||
          connection.lastMessageAt !== since
        )
          return settle();
        // Nothing answered: go straight to reconnecting, never through a snapshot that looks ready.
        this.stopAttempt();
        this.failures = 0;
        void this.attempt();
      }, WAKE_PROBE_MS);
      return;
    }
    if (this.value.phase !== "error") return;
    this.stopAttempt();
    this.failures = 0;
    void this.attempt();
  };
  retry = (): void => {
    if (!this.available || this.disposed) return;
    this.stopAttempt();
    this.failures = 0;
    this.authRetried = false;
    this.opaqueRetried = false;
    this.blocked = false;
    void this.attempt();
  };
  dispose(): void {
    this.disposed = true;
    this.available = false;
    this.stopAttempt();
    this.listeners.clear();
  }
  private stopAttempt(): void {
    this.generation++;
    this.abort?.abort();
    clearTimeout(this.timer);
    clearTimeout(this.deadline);
    clearTimeout(this.probe);
    this.probe = undefined;
    for (const off of this.cleanup) off();
    this.cleanup = [];
    this.connection?.disconnect();
    this.connection = null;
    if (this.value.verifying) this.value = { ...this.value, verifying: false };
  }
  private failed(cause?: unknown, authentication = false, opaque = false): void {
    if (!this.available || this.disposed || this.blocked) return;
    authentication ||= cause instanceof ApiError && cause.status === 401;
    if (authentication) {
      if (this.authRetried) cause = new ConnectionAccessError("Access revoked");
      this.authRetried = true;
    }
    // A socket that would not open may have been refused for a stale token, so the first is
    // retried at once with a fresh one; after that the machine or the way to it is down, and it is
    // retried with backoff until it comes back. Each attempt mints a token, so revoked access
    // still stops it.
    const fresh = opaque && !this.opaqueRetried;
    if (opaque) this.opaqueRetried = true;
    this.stopAttempt();
    this.blocked = cause instanceof ConnectionAccessError;
    this.publish({
      phase: "error",
      waitingForMachine: cause instanceof MachineUnavailableError,
      transport: null,
      message: cause instanceof ConnectionAccessError ? cause.message : CONNECTION_RETRYING,
    });
    if (cause instanceof ConnectionAccessError) return;
    const delay = authentication || fresh ? 0 : Math.min(1000 * 2 ** this.failures++, 30_000);
    this.timer = setTimeout(() => {
      void this.attempt();
    }, delay);
  }
  private async attempt(): Promise<void> {
    if (!this.available || this.disposed || this.blocked) return;
    this.abort = new AbortController();
    const generation = ++this.generation;
    const current = () => !this.disposed && this.available && generation === this.generation;
    this.publish({
      waitingForMachine: false,
      phase: this.value.workspace ? "reconnecting" : "connecting",
      transport: null,
      message: null,
    });
    this.deadline = setTimeout(() => {
      if (current()) this.failed();
    }, 15_000);
    try {
      const connection = await this.create(this.abort.signal);
      if (!current()) {
        connection.disconnect();
        return;
      }
      this.connection = connection;
      this.cleanup.push(
        connection.subscribe((state) => {
          if (!current()) return;
          if (state.status === "ready") {
            this.authRetried = false;
            this.opaqueRetried = false;
          }
          if (state.status === "disconnected") this.failed(undefined, state.closeCode === 4401);
          if (state.status === "error") {
            const details = state.error.details as Record<string, unknown> | undefined;
            this.failed(
              undefined,
              details?.["closeCode"] === 4401 || details?.["status"] === 401,
              details?.["websocketUpgradeFailed"] === true,
            );
          }
        }),
      );
      this.cleanup.push(
        connection.subscribeWorkspace((workspace) => {
          if (!current()) return;
          if (this.expectedMachineId && workspace.machineId !== this.expectedMachineId) {
            this.failed();
            return;
          }
          clearTimeout(this.deadline);
          this.failures = 0;
          this.publish({ phase: "ready", transport: connection, workspace, message: null });
        }),
      );
      this.cleanup.push(
        connection.onAgent(() => {
          if (current()) this.publish({ agents: [...connection.agents] });
        }),
      );
      this.cleanup.push(
        connection.subscribeTerminalSessions(() => {
          if (current()) this.publish({ terminals: [...connection.terminals] });
        }),
      );
      await connection.connect();
      if (current())
        void connection.requestTerminal({ kind: "list" }, newRequestId()).catch(() => {
          /* Snapshots may arrive separately. */
        });
    } catch (cause) {
      if (current()) this.failed(cause);
    }
  }
}
// React Native supplies expo-crypto; browsers use Web Crypto.
let requestId = () => globalThis.crypto.randomUUID() as string;
export function configureRequestIds(factory: () => string): void {
  requestId = factory;
}
export function newRequestId(): string {
  return requestId();
}
