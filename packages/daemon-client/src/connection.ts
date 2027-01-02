import {
  SUPERVISOR_CAPABILITY,
  SupervisorRequestSchema,
  type SupervisorOperation,
  type SupervisorResult,
  type SupervisorSharing,
} from "@concors/protocol";
import {
  KANBAN_CAPABILITY,
  type KanbanInput,
  SCHEDULES_CAPABILITY,
  ScheduleRequestSchema,
  type AgentSchedule,
  type ScheduleOperation,
  type ScheduleResult,
} from "@concors/protocol";
import { ThemeRequestSchema, type ThemeResult } from "@concors/protocol";
import {
  WEBHOOK_TRIGGERS_CAPABILITY,
  TriggerRequestSchema,
  type AgentTrigger,
  type TriggerRequest,
  type TriggerResult,
} from "@concors/protocol";
import { AUTH_REFRESH_CAPABILITY } from "@concors/protocol";
import { PREVIEW_LOGIN_CAPABILITY, PREVIEW_LOGIN_PATH } from "@concors/protocol";
import {
  HEARTBEAT_CAPABILITY,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_SILENCE_MS,
} from "@concors/protocol";
import {
  DICTATION_CAPABILITY,
  DictationAudioSchema,
  DictationRequestSchema,
  type DictationEvent,
  type DictationModel,
  type DictationOperation,
  type DictationResult,
} from "@concors/protocol";
import {
  RESOURCES_CAPABILITY,
  ResourceRequestSchema,
  type ProcessPreview,
  type ResourceOperation,
  type ResourceResult,
} from "@concors/protocol";
import {
  ProviderRequestSchema,
  type ProviderOperation,
  type ProviderResult,
} from "@concors/protocol";
import { FileRequestSchema, type FileOperation, type FileResult } from "@concors/protocol";
import {
  ATTACHMENT_UPLOADS_CAPABILITY,
  MAX_UPLOAD_BYTES,
  UPLOAD_CHUNK_BYTES,
  UPLOAD_WINDOW_CHUNKS,
  UploadChunkSchema,
  UploadRequestSchema,
  type AgentUpload,
  type UploadEvent,
  type UploadOperation,
  type UploadResult,
} from "@concors/protocol";
import {
  PULL_REQUESTS_CAPABILITY,
  PULL_REQUEST_ACTIONS_CAPABILITY,
  PULL_REQUEST_STATES_CAPABILITY,
  GIT_REVIEW_CAPABILITY,
  GitRequestSchema,
  type GitOperation,
  type GitResult,
  PullRequestRequestSchema,
  type PullRequestOperation,
  type PullRequestResult,
} from "@concors/protocol";
import {
  AGENT_USAGE_CAPABILITY,
  AgentRequestSchema,
  WATCH_EXPORT_CAPABILITY,
  WatchRequestSchema,
  type WatchOperation,
  type WatchResult,
  type AgentInfo,
  type AgentEvent,
  type AgentOperation,
  type AgentResult,
} from "@concors/protocol";
import {
  ProjectRequestSchema,
  type ProjectSetup,
  type ProjectOperation,
  type ProjectResult,
} from "@concors/protocol";
import {
  PROTOCOL_VERSION,
  HOST_USAGE_CAPABILITY,
  type HostUsage,
  TerminalRequestSchema,
  TerminalInputSchema,
  type TerminalEvent,
  type TerminalInfo,
  type TerminalOperation,
  type TerminalResult,
  createProtocolError,
  parseDaemonMessage,
  type ClientHelloMessage,
  type ClientInfo,
  type DaemonInfo,
  type ProtocolError,
  type ProtocolVersion,
  type WorkspaceSnapshot,
  type WorkspaceCommand,
  type WorkspaceResult,
} from "@concors/protocol";

import type { DaemonEndpoint } from "./endpoint.ts";

/**
 * How long a workspace command may wait in all, across reconnects, before it is reported lost:
 * long enough for a heartbeat watchdog to notice a dead socket and the host to reconnect. An agent
 * request left without a socket waits as long for the next one.
 */
const WORKSPACE_COMMAND_DEADLINE_MS = 60_000;
/**
 * Against a daemon without heartbeats, how long total silence after a command means the socket is
 * dead. A slow machine (a small server busy running agents) can go quiet for seconds, so this is
 * generous; a daemon with heartbeats is judged by the watchdog alone.
 */
const WORKSPACE_COMMAND_PROBE_MS = 20_000;
const WATCHDOG_CHECK_MS = 5_000;
/**
 * While something waits for an answer, silence this long means the socket is dead: a daemon with
 * heartbeats is never quiet for more than one interval. A VPN or proxy that stops passing traffic
 * without closing the socket is noticed in seconds instead of only after `HEARTBEAT_SILENCE_MS`.
 */
const ANSWER_SILENCE_MS = HEARTBEAT_INTERVAL_MS + 5_000;
/** How long an agent request waits for its answer once the socket has sent it. */
const AGENT_ANSWER_MS = 35_000;
/**
 * Reading a chat changes nothing, so one that goes unanswered is asked once more before it is
 * reported. A page before or after a row comes straight from the machine's database. The latest
 * page can first wait for the chat's agent to start, so it keeps the whole wait; asked again
 * meanwhile, the machine answers with what it has saved.
 */
const PAGE_ANSWER_MS = 15_000;
const PAGE_REPEAT_MS = AGENT_ANSWER_MS - PAGE_ANSWER_MS;
const LATEST_REPEAT_MS = 10_000;
function agentWaits(operation: AgentOperation): { timeout: number; repeat?: number } {
  switch (operation.kind) {
    case "provider-catalog":
    case "switch-provider":
      return { timeout: 100_000 };
    case "list-messages":
      return { timeout: PAGE_ANSWER_MS, repeat: PAGE_REPEAT_MS };
    case "read":
      return operation.before === undefined && operation.after === undefined
        ? { timeout: AGENT_ANSWER_MS, repeat: LATEST_REPEAT_MS }
        : { timeout: PAGE_ANSWER_MS, repeat: PAGE_REPEAT_MS };
    default:
      return { timeout: AGENT_ANSWER_MS };
  }
}
/** Only a request that changes something leaves the person to check whether it did. */
function lostRequest(
  reads: boolean,
  reason: string,
  next = "Check the conversation, then try again.",
): Error {
  return new Error(reads ? `${reason}.` : `${reason}, so this may not have gone through. ${next}`);
}

/**
 * Minimal subset of the WHATWG WebSocket used by `DaemonConnection`. Browsers, React Native and
 * Node ≥ 22 all provide a compatible global `WebSocket`; tests can inject a fake.
 */
/** How often a request still uploading checks whether its bytes have left the socket. */
const UPLOAD_POLL_MS = 250;
/** An upload whose chunks the machine has stopped confirming for this long is given up. */
const UPLOAD_STALL_MS = 30_000;

export interface WebSocketLike {
  readonly readyState: number;
  /** Bytes queued by `send` that have not reached the network yet (absent in some test doubles). */
  readonly bufferedAmount?: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open" | "error", listener: () => void): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(
    type: "close",
    listener: (event: { code: number; reason: string }) => void,
  ): void;
}

export type WebSocketFactory = (url: string, protocols?: string | string[]) => WebSocketLike;

export type ConnectionState =
  | { readonly status: "disconnected"; readonly reason?: string; readonly closeCode?: number }
  | { readonly status: "connecting" }
  | { readonly status: "handshaking" }
  | { readonly status: "ready"; readonly daemon: DaemonInfo }
  | { readonly status: "error"; readonly error: ProtocolError };

export type ConnectionStateListener = (state: ConnectionState) => void;

export interface DaemonConnectionOptions {
  readonly endpoint: DaemonEndpoint;
  /** Identity presented to the daemon during the handshake. */
  readonly client: ClientInfo;
  readonly protocolVersion?: ProtocolVersion;
  /** Authentication subprotocols stay in the host transport, never in the endpoint URL. */
  readonly protocols?: string | readonly string[];
  /** Preview routing supplied by simulated or path-hosted transports. */
  readonly previewUrl?: (preview: ProcessPreview) => string | null;
  /** How long to wait for `daemon.ready` after the socket opens. */
  readonly handshakeTimeoutMs?: number;
  /**
   * False for a replica that speaks through another connection in the same process. That one
   * hears the heartbeats and replaces a dead socket; this one hears none of them, and giving up on
   * its own would leave it disconnected beside a socket that is fine, with nothing to bring it back.
   */
  readonly watchesSilence?: boolean;
  /** Override the WebSocket implementation (tests, custom transports). */
  readonly webSocketFactory?: WebSocketFactory;
}

export class DaemonConnectionError extends Error {
  override readonly name = "DaemonConnectionError";
  readonly error: ProtocolError;

  constructor(error: ProtocolError) {
    super(`${error.code}: ${error.message}`);
    this.error = error;
  }
}

/**
 * The machine was away, so this was never sent. Nothing is in doubt: whoever already shows that the
 * connection is down has nothing more to say, unlike for a request that was lost on its way.
 */
export class DisconnectedError extends Error {
  override readonly name = "DisconnectedError";
}

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 5_000;

/**
 * A single connection to one daemon, local or remote. Speaks only `@concors/protocol`.
 *
 * Lifecycle: `disconnected → connecting → handshaking → ready → disconnected`, with `error` as a
 * terminal state for a failed attempt. Once an attempt has ended, `connect()` may be called again
 * on the same instance so subscribers stay attached across a reconnect; reconnection policy
 * (backoff, UI prompts) belongs to the host application.
 */
export class DaemonConnection {
  readonly #resourceRequests = new Map<
    string,
    {
      resolve: (result: ResourceResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  requestResource(operation: ResourceOperation, requestId: string): Promise<ResourceResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    if (!this.#state.daemon.capabilities?.includes(RESOURCES_CAPABILITY))
      return Promise.reject(new Error("Update the machine daemon to inspect processes."));
    if (this.#resourceRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    const request = ResourceRequestSchema.parse({ type: "resource.request", requestId, operation });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.#resourceRequests.delete(requestId);
          reject(
            new Error(
              "Resource request timed out. Refresh before retrying; a stop request may have completed.",
            ),
          );
        },
        operation.kind === "processes" ? 10_000 : 60_000,
      );
      this.#resourceRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#resourceRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  readonly #gitRequests = new Map<
    string,
    {
      resolve: (result: GitResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  /** A folder's Git state and changes, and commit, push and create pull request. */
  requestGit(operation: GitOperation, requestId: string): Promise<GitResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    if (!this.#state.daemon.capabilities?.includes(GIT_REVIEW_CAPABILITY))
      return Promise.reject(new Error("Update the machine daemon to review and ship changes."));
    if (this.#gitRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    const request = GitRequestSchema.parse({ type: "git.request", requestId, operation });
    const changing = ["commit", "push", "create-pull-request"].includes(operation.kind);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.#gitRequests.delete(requestId);
          reject(
            new Error(
              changing
                ? "The machine took too long to answer. Refresh to see whether the change was applied."
                : "The machine took too long to read the changes. Try again.",
            ),
          );
        },
        // Commit hooks and a push may each take the two minutes the daemon allows them.
        changing ? 150_000 : 60_000,
      );
      this.#gitRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#gitRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  readonly #pullRequestRequests = new Map<
    string,
    {
      resolve: (result: PullRequestResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  requestPullRequests(
    operation: PullRequestOperation,
    requestId: string,
  ): Promise<PullRequestResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    if (!this.#state.daemon.capabilities?.includes(PULL_REQUESTS_CAPABILITY))
      return Promise.reject(new Error("Update the machine daemon to see pull requests."));
    if (
      operation.kind !== "list" &&
      !this.#state.daemon.capabilities.includes(PULL_REQUEST_ACTIONS_CAPABILITY)
    )
      return Promise.reject(new Error("Update the machine daemon to manage pull requests."));
    if (
      operation.kind === "list" &&
      operation.state &&
      operation.state !== "open" &&
      !this.#state.daemon.capabilities.includes(PULL_REQUEST_STATES_CAPABILITY)
    )
      return Promise.reject(
        new Error("Update the machine daemon to see merged and closed pull requests."),
      );
    if (this.#pullRequestRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    const request = PullRequestRequestSchema.parse({
      type: "pull-request.request",
      requestId,
      operation,
    });
    return new Promise((resolve, reject) => {
      // Discovery plus a GitHub round trip for every uncached repository.
      const timer = setTimeout(() => {
        this.#pullRequestRequests.delete(requestId);
        reject(
          new Error(
            operation.kind === "list" || operation.kind === "detail"
              ? "GitHub took too long to answer. Pull requests will refresh shortly."
              : "GitHub took too long to answer. Refresh to see whether the change was applied.",
          ),
        );
      }, 45_000);
      this.#pullRequestRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#pullRequestRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  readonly #dictationRequests = new Map<
    string,
    {
      resolve: (result: DictationResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #dictationListeners = new Set<(event: DictationEvent) => void>();
  #dictationModel: DictationModel | null = null;

  /** Whether this daemon transcribes dictation itself (older daemons do not). */
  get dictation(): boolean {
    return (
      this.#state.status === "ready" &&
      !!this.#state.daemon.capabilities?.includes(DICTATION_CAPABILITY)
    );
  }

  /** The latest speech-model state the daemon reported, or null before it has said. */
  get dictationModel(): DictationModel | null {
    return this.#dictationModel;
  }

  onDictation(listener: (event: DictationEvent) => void): () => void {
    this.#dictationListeners.add(listener);
    return () => {
      this.#dictationListeners.delete(listener);
    };
  }

  requestDictation(operation: DictationOperation, requestId: string): Promise<DictationResult> {
    if (!this.dictation) return Promise.reject(new Error("Dictation is not available here"));
    if (this.#dictationRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    const request = DictationRequestSchema.parse({
      type: "dictation.request",
      requestId,
      operation,
    });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#dictationRequests.delete(requestId);
        reject(new Error("The machine did not answer. Try dictating again."));
      }, 10_000);
      this.#dictationRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#dictationRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** Fire-and-forget: a lost chunk surfaces as a `dictation.error` for that recording. */
  sendDictationAudio(dictationId: string, seq: number, pcm: string): void {
    if (!this.dictation) throw new Error("Dictation is not available here");
    this.#socket?.send(
      JSON.stringify(
        DictationAudioSchema.parse({ type: "dictation.audio", dictationId, seq, pcm }),
      ),
    );
  }

  readonly #uploadRequests = new Map<
    string,
    {
      resolve: (result: UploadResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #uploadListeners = new Set<(event: UploadEvent) => void>();

  /** Whether this machine takes files uploaded ahead of a message; older ones take them inline. */
  get uploads(): boolean {
    return (
      this.#state.status === "ready" &&
      !!this.#state.daemon.capabilities?.includes(ATTACHMENT_UPLOADS_CAPABILITY)
    );
  }

  /** Progress and failures of every upload on this connection, including relayed ones. */
  onUpload(listener: (event: UploadEvent) => void): () => void {
    this.#uploadListeners.add(listener);
    return () => {
      this.#uploadListeners.delete(listener);
    };
  }

  requestUpload(operation: UploadOperation, requestId: string): Promise<UploadResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Machine is disconnected"));
    if (!this.uploads)
      return Promise.reject(new Error("This machine needs a Concors update to take uploads."));
    if (this.#uploadRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    const request = UploadRequestSchema.parse({ type: "upload.request", requestId, operation });
    return new Promise((resolve, reject) => {
      // Finishing waits for the last chunks to reach the disk, which a busy machine can delay.
      const timer = setTimeout(() => {
        this.#uploadRequests.delete(requestId);
        reject(new Error("The machine did not answer. Attach the file again."));
      }, 20_000);
      this.#uploadRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#uploadRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** Fire-and-forget: a lost chunk surfaces as an `upload.error` for that upload. */
  sendUploadChunk(uploadId: string, seq: number, data: string): void {
    if (!this.uploads) throw new Error("This machine needs a Concors update to take uploads.");
    this.#socket?.send(
      JSON.stringify(UploadChunkSchema.parse({ type: "upload.chunk", uploadId, seq, data })),
    );
  }

  /**
   * Streams a file to the machine and resolves with the reference a message carries instead of
   * its bytes. Only a few chunks are ever unconfirmed, so other messages are not held up behind
   * the file, and progress counts what the machine has written. Aborting `signal`, a dropped
   * connection or a stalled machine rejects; the machine discards the partial file.
   *
   * Reads the file with `Blob.slice`, so it runs where Blobs can be read (browsers, webviews).
   */
  async upload(
    file: Blob,
    options: {
      name: string;
      mime: string;
      signal?: AbortSignal;
      onProgress?: (received: number) => void;
    },
  ): Promise<AgentUpload> {
    const { name, mime, signal } = options;
    if (file.size > MAX_UPLOAD_BYTES)
      throw new Error(`${name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
    signal?.throwIfAborted();
    const uploadId = crypto.randomUUID();
    const request = async (operation: UploadOperation) => {
      const result = await this.requestUpload(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      return result.outcome;
    };
    let confirmed = 0;
    let failure: Error | null = null;
    let wake: (() => void) | null = null;
    const stopEvents = this.onUpload((event) => {
      if (event.uploadId !== uploadId) return;
      if (event.type === "upload.progress") {
        confirmed = event.received;
        options.onProgress?.(confirmed);
      } else failure ??= new Error(event.message);
      wake?.();
    });
    const stopState = this.subscribe((state) => {
      if (state.status === "ready") return;
      failure ??= new Error(`Connection lost while uploading ${name}.`);
      wake?.();
    });
    const aborted = () => wake?.();
    signal?.addEventListener("abort", aborted);
    let begun = false;
    try {
      await request({ kind: "begin", uploadId, name, mime, size: file.size });
      begun = true;
      let sent = 0;
      let seq = 0;
      for (;;) {
        signal?.throwIfAborted();
        if (failure) throw failure;
        if (sent < file.size && sent - confirmed < UPLOAD_WINDOW_CHUNKS * UPLOAD_CHUNK_BYTES) {
          const end = Math.min(sent + UPLOAD_CHUNK_BYTES, file.size);
          const data = toBase64(await file.slice(sent, end).arrayBuffer());
          signal?.throwIfAborted();
          if (failure) throw failure;
          this.sendUploadChunk(uploadId, seq++, data);
          sent = end;
          continue;
        }
        if (confirmed >= file.size) break;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            failure ??= new Error(`The machine stopped receiving ${name}. Attach it again.`);
            resolve();
          }, UPLOAD_STALL_MS);
          wake = () => {
            clearTimeout(timer);
            wake = null;
            resolve();
          };
        });
      }
      const outcome = await request({ kind: "finish", uploadId });
      if (!outcome.upload) throw new Error(`The machine did not keep ${name}. Attach it again.`);
      return outcome.upload;
    } catch (error) {
      // The machine removes a partial file itself when the connection drops.
      if (begun && this.uploads)
        void this.requestUpload({ kind: "cancel", uploadId }, crypto.randomUUID()).catch(
          () => undefined,
        );
      throw error;
    } finally {
      stopEvents();
      stopState();
      signal?.removeEventListener("abort", aborted);
    }
  }

  #hostUsage: HostUsage | null = null;
  readonly #hostUsageListeners = new Set<(usage: HostUsage | null) => void>();

  /** Shared opt-in stream. Older daemons receive no unsupported subscription messages. */
  subscribeHostUsage(listener: (usage: HostUsage | null) => void): () => void {
    const first = this.#hostUsageListeners.size === 0;
    this.#hostUsageListeners.add(listener);
    listener(this.#hostUsage);
    if (first) this.#subscribeHostUsage(true);
    return () => {
      this.#hostUsageListeners.delete(listener);
      if (!this.#hostUsageListeners.size) {
        this.#subscribeHostUsage(false);
        this.#hostUsage = null;
      }
    };
  }

  #subscribeHostUsage(enabled: boolean): void {
    if (
      this.#state.status === "ready" &&
      this.#state.daemon.capabilities?.includes(HOST_USAGE_CAPABILITY)
    )
      this.#socket?.send(JSON.stringify({ type: "host.subscribe", enabled }));
  }
  readonly endpoint: DaemonEndpoint;

  #state: ConnectionState = { status: "disconnected" };
  #socket: WebSocketLike | null = null;
  #lastMessageAt = 0;
  /** Messages received on any socket; a command's probe compares it with the count at sending. */
  #received = 0;
  #authRefresh: ((ok: boolean) => void) | null = null;
  /**
   * Agents and terminals seen since the last `workspace.subscribe`. The daemon answers with
   * `agent.list []`, per-item states, then the snapshot; replicas keep their previous contents
   * until the snapshot so a resubscribe (reconnect) never shows empty lists in between.
   */
  #resync: { agents: Set<string>; terminals: Set<string>; awaitingList?: boolean } | null = null;
  /** Rejects the in-flight `connect()` promise, if any. */
  #abortPending: ((error: ProtocolError) => void) | null = null;
  #workspace: WorkspaceSnapshot | null = null;
  /**
   * A selection change shows at once instead of after a round trip to the machine. The daemon
   * sends its snapshot before the command's result, so dropping this on the result never flickers.
   */
  #selecting: { commandId: string; selection: WorkspaceSnapshot["selection"] } | null = null;
  #projectSetups: ProjectSetup[] = [];
  #agents: AgentInfo[] = [];
  #boards = new Map<string, { teamId: string; userId: string }>();
  #boardAccess:
    | {
        userId: string;
        teamId: string | undefined;
        personalId: string | undefined;
        handle: (boardId: string, input: KanbanInput) => Promise<unknown>;
      }
    | undefined;
  // A personal agent keeps working while the user views or switches a shared team.
  // Only the binding issued at session start chooses the destination of a call.
  useTaskBoards(
    userId: string,
    { teamId, personalId }: { teamId: string | undefined; personalId: string | undefined },
    handle: (boardId: string, input: KanbanInput) => Promise<unknown>,
  ) {
    const access = { userId, teamId, personalId, handle };
    this.#boardAccess = access;
    return () => {
      if (this.#boardAccess === access) this.#boardAccess = undefined;
    };
  }
  bindTeamBoard(sessionId: string, teamId: string, userId: string) {
    if (
      this.#state.status !== "ready" ||
      !this.#state.daemon.capabilities?.includes(KANBAN_CAPABILITY)
    )
      return;
    this.#boards.set(sessionId, { teamId, userId });
    this.#socket?.send(JSON.stringify({ type: "kanban.bind", sessionId }));
  }
  async #callBoard(sessionId: string, input: KanbanInput) {
    const bound = this.#boards.get(sessionId);
    const access = this.#boardAccess;
    if (
      !bound ||
      !access ||
      access.userId !== bound.userId ||
      (bound.teamId !== access.teamId && bound.teamId !== access.personalId)
    )
      return { isError: true, text: "Open the original team to use its board." };
    try {
      const text = JSON.stringify(await access.handle(bound.teamId, input));
      if (text && text.length <= 64000) return { isError: false, text };
    } catch {
      /* Account data and raw API errors stay out of tool output. */
    }
    return {
      isError: true,
      text: "Board request failed. Verify team access and task fields, then check the board before retrying.",
    };
  }
  #schedules: AgentSchedule[] | null = null;
  #triggers: AgentTrigger[] | null = null;
  readonly #triggerListeners = new Set<(triggers: AgentTrigger[] | null) => void>();
  readonly #triggerRequests = new Map<
    string,
    {
      resolve: (result: TriggerResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #scheduleListeners = new Set<(schedules: AgentSchedule[] | null) => void>();
  readonly #scheduleRequests = new Map<
    string,
    {
      resolve: (result: ScheduleResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #supervisorRequests = new Map<
    string,
    {
      resolve: (result: SupervisorResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  #terminals: TerminalInfo[] = [];
  readonly #terminalSessionListeners = new Set<() => void>();
  readonly #agentListeners = new Set<(event: AgentEvent) => void>();
  readonly #agentRequests = new Map<
    string,
    {
      request: string;
      timeout: number;
      /** How long to wait after asking once more; unset once asked, or when it must not go again. */
      repeat?: number | undefined;
      reads: boolean;
      resolve: (result: AgentResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout> | undefined;
      /** Runs while there is no socket to send on; see `WORKSPACE_COMMAND_DEADLINE_MS`. */
      deadline: ReturnType<typeof setTimeout> | undefined;
      sent: boolean;
    }
  >();
  readonly #fileRequests = new Map<
    string,
    {
      resolve: (result: FileResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #watchRequests = new Map<
    string,
    {
      resolve: (result: WatchResult["outcome"]) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #providerRequests = new Map<
    string,
    {
      resolve: (result: ProviderResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #themeRequests = new Map<
    string,
    {
      resolve: (result: ThemeResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #projectListeners = new Set<(setups: ProjectSetup[]) => void>();
  readonly #projectRequests = new Map<
    string,
    {
      resolve: (result: ProjectResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #terminalListeners = new Set<(event: TerminalEvent) => void>();
  readonly #terminalRequests = new Map<
    string,
    {
      resolve: (result: TerminalResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  readonly #workspaceListeners = new Set<(snapshot: WorkspaceSnapshot) => void>();
  /**
   * Workspace commands awaiting their result. They outlive a dropped socket: once the workspace is
   * back they are sent again under the same ID, which the daemon answers from its receipt instead
   * of applying twice. `sent` is false while there is no socket to send them on.
   */
  readonly #commands = new Map<
    string,
    {
      command: WorkspaceCommand;
      resolve: (result: WorkspaceResult) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      probe: ReturnType<typeof setTimeout> | undefined;
      sent: boolean;
    }
  >();
  #watchdog: ReturnType<typeof setInterval> | undefined;
  readonly #listeners = new Set<ConnectionStateListener>();
  readonly #client: ClientInfo;
  readonly #protocolVersion: ProtocolVersion;
  readonly #handshakeTimeoutMs: number;
  readonly #watchesSilence: boolean;
  #protocols: string | string[] | undefined;
  readonly #previewUrl: ((preview: ProcessPreview) => string | null) | undefined;
  readonly #createSocket: WebSocketFactory;

  constructor(options: DaemonConnectionOptions) {
    this.endpoint = options.endpoint;
    this.#client = options.client;
    this.#protocolVersion = options.protocolVersion ?? PROTOCOL_VERSION;
    this.#handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
    this.#watchesSilence = options.watchesSilence ?? true;
    this.#protocols =
      typeof options.protocols === "string"
        ? options.protocols
        : (options.protocols?.slice() ??
          (options.endpoint.token ? [`concors.bearer.${options.endpoint.token}`] : undefined));
    this.#previewUrl = options.previewUrl;
    this.#createSocket = options.webSocketFactory ?? defaultWebSocketFactory;
  }

  /** A browser URL for a daemon-confirmed preview. Remote credentials stay in the fragment. */
  previewUrl(preview: ProcessPreview): string | null {
    if (this.#previewUrl) return this.#previewUrl(preview);
    const daemon = new URL(this.endpoint.url);
    if (this.endpoint.kind === "local") return `${preview.protocol}://127.0.0.1:${preview.port}/`;
    if (daemon.protocol !== "wss:" || daemon.pathname !== "/ws") return null;
    const protocols =
      typeof this.#protocols === "string" ? [this.#protocols] : (this.#protocols ?? []);
    const bearer = protocols.find((value) => value.startsWith("concors.bearer."));
    if (!bearer) return null;
    const label = preview.protocol === "https" ? `https-${preview.port}` : String(preview.port);
    const url = new URL(`https://${label}.${daemon.hostname}/`);
    // A daemon that reserves the login path opens the app only after taking access out of the
    // address; on others the app's own page would load with it still there.
    if (
      this.#state.status === "ready" &&
      this.#state.daemon.capabilities?.includes(PREVIEW_LOGIN_CAPABILITY)
    )
      url.pathname = PREVIEW_LOGIN_PATH;
    url.hash = new URLSearchParams({
      access_token: bearer.slice("concors.bearer.".length),
    }).toString();
    return url.href;
  }

  get state(): ConnectionState {
    return this.#state;
  }

  /** Whether this socket can renew its access in place (a managed gateway advertises it). */
  get canRefreshAuthorization(): boolean {
    return (
      this.#state.status === "ready" &&
      !!this.#state.daemon.capabilities?.includes(AUTH_REFRESH_CAPABILITY)
    );
  }

  /**
   * Hands a freshly minted token to the gateway on the live socket. Resolves `false` when the
   * gateway refuses it, cannot be asked, or does not answer; the socket then expires as before.
   */
  refreshAuthorization(token: string): Promise<boolean> {
    if (!this.canRefreshAuthorization || this.#authRefresh) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(false), 10_000);
      const settle = (ok: boolean) => {
        clearTimeout(timer);
        this.#authRefresh = null;
        if (ok) this.#protocols = [`concors.bearer.${token}`];
        resolve(ok);
      };
      this.#authRefresh = settle;
      try {
        this.#socket?.send(JSON.stringify({ type: "auth.refresh", token }));
      } catch {
        settle(false);
      }
    });
  }

  /** When the current socket last delivered anything; a liveness hint for flaky networks. */
  get lastMessageAt(): number {
    return this.#lastMessageAt;
  }

  get terminals(): readonly TerminalInfo[] {
    return this.#terminals;
  }

  subscribeTerminalSessions(listener: () => void): () => void {
    this.#terminalSessionListeners.add(listener);
    return () => {
      this.#terminalSessionListeners.delete(listener);
    };
  }

  private updateTerminal(session: TerminalInfo): void {
    this.#terminals = [...this.#terminals.filter((item) => item.id !== session.id), session];
    for (const listener of this.#terminalSessionListeners) listener();
  }

  get workspace(): WorkspaceSnapshot | null {
    return this.#workspace && this.#shown(this.#workspace);
  }

  #shown(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
    return this.#selecting ? { ...snapshot, selection: this.#selecting.selection } : snapshot;
  }

  #emitWorkspace(): void {
    if (!this.#workspace) return;
    const shown = this.#shown(this.#workspace);
    for (const listener of this.#workspaceListeners) listener(shown);
  }

  #settleSelection(commandId: string): void {
    if (this.#selecting?.commandId !== commandId) return;
    const { selection } = this.#selecting;
    this.#selecting = null;
    const actual = this.#workspace?.selection ?? null;
    if (actual?.projectId !== selection?.projectId || actual?.tabId !== selection?.tabId)
      this.#emitWorkspace();
  }

  /** A subscription always refreshes from the daemon; cached state is never a write authority. */
  subscribeWorkspace(listener: (snapshot: WorkspaceSnapshot) => void): () => void {
    const first = this.#workspaceListeners.size === 0;
    this.#workspaceListeners.add(listener);
    if (this.#workspace) listener(this.#shown(this.#workspace));
    if (first && this.#state.status === "ready") this.#subscribeWorkspace();
    return () => {
      this.#workspaceListeners.delete(listener);
    };
  }

  /** Retrying an uncertain outcome must reuse this exact command, including its ID. */
  executeWorkspace(command: WorkspaceCommand): Promise<WorkspaceResult> {
    if (this.#state.status !== "ready" || !this.#workspace || this.#workspaceListeners.size === 0)
      return Promise.reject(new DisconnectedError("Workspace is not connected"));
    if (this.#commands.has(command.commandId))
      return Promise.reject(new Error("Command is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this.#commands.get(command.commandId);
        clearTimeout(pending?.probe);
        this.#commands.delete(command.commandId);
        this.#settleSelection(command.commandId);
        reject(
          new Error(
            "Can’t reach this machine, so this change may not have been saved. Check your connection, then the workspace, and try again.",
          ),
        );
      }, WORKSPACE_COMMAND_DEADLINE_MS);
      this.#commands.set(command.commandId, {
        command,
        resolve,
        reject,
        timer,
        probe: undefined,
        sent: false,
      });
      try {
        this.#sendCommand(command.commandId);
      } catch (error) {
        clearTimeout(timer);
        this.#commands.delete(command.commandId);
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      const { operation } = command;
      const project =
        operation.kind === "selection.set"
          ? this.#workspace?.projects.find((p) => p.id === operation.projectId)
          : undefined;
      if (
        operation.kind === "selection.set" &&
        project &&
        (operation.tabId === null || project.tabs.some((tab) => tab.id === operation.tabId))
      ) {
        this.#selecting = {
          commandId: command.commandId,
          selection: { projectId: operation.projectId, tabId: operation.tabId },
        };
        this.#emitWorkspace();
      }
    });
  }

  /**
   * Sends a pending command. If nothing at all arrives for a while after it, the socket is taken
   * to be dead and replaced; the command goes again on the new one. A daemon that is merely slow
   * keeps sending other traffic, so it is not mistaken for a dead socket.
   */
  #sendCommand(commandId: string): void {
    const pending = this.#commands.get(commandId);
    if (!pending || !this.#socket) return;
    this.#socket.send(JSON.stringify(pending.command));
    pending.sent = true;
    clearTimeout(pending.probe);
    pending.probe = undefined;
    // A daemon that sends heartbeats is watched by the watchdog: a slow answer is not a dead socket.
    if (
      !this.#watchesSilence ||
      (this.#state.status === "ready" &&
        this.#state.daemon.capabilities?.includes(HEARTBEAT_CAPABILITY))
    )
      return;
    const received = this.#received;
    pending.probe = setTimeout(() => {
      if (this.#commands.get(commandId) === pending && this.#received === received)
        this.#abandon("The machine stopped answering");
    }, WORKSPACE_COMMAND_PROBE_MS);
  }

  #awaitingAnswer(): boolean {
    for (const pending of this.#agentRequests.values()) if (pending.sent) return true;
    for (const pending of this.#commands.values()) if (pending.sent) return true;
    return false;
  }

  /** Workspace commands that were waiting when the socket dropped go again on this one. */
  #resendCommands(): void {
    for (const [requestId, pending] of this.#agentRequests)
      if (!pending.sent) {
        try {
          this.#sendAgent(requestId);
        } catch {
          // The next socket sends it; the deadline still bounds the wait.
        }
      }
    for (const [commandId, pending] of this.#commands)
      if (!pending.sent) {
        try {
          this.#sendCommand(commandId);
        } catch {
          // The next socket sends it; the deadline still bounds the wait.
        }
      }
  }

  /**
   * Gives up on a socket that has stopped delivering anything, without waiting for a close that
   * may never come, and reports the connection lost so the host reconnects. Pending workspace
   * commands are kept for the next socket.
   */
  #abandon(reason: string): void {
    if (this.#state.status !== "ready" || !this.#socket) return;
    this.#teardown(4000, reason);
    this.#setState({ status: "disconnected", reason, closeCode: 4000 });
  }

  subscribeProjectSetups(listener: (setups: ProjectSetup[]) => void): () => void {
    this.#projectListeners.add(listener);
    listener(this.#projectSetups);
    return () => {
      this.#projectListeners.delete(listener);
    };
  }
  requestProject(operation: ProjectOperation, requestId: string): Promise<ProjectResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    const request = ProjectRequestSchema.parse({ type: "project.request", requestId, operation });
    if (this.#projectRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#projectRequests.delete(requestId);
        reject(new Error("Request timed out; check project setup history before retrying"));
      }, 10000);
      this.#projectRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#projectRequests.delete(requestId);
        reject(error);
      }
    });
  }

  requestFile(operation: FileOperation, requestId: string): Promise<FileResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    const request = FileRequestSchema.parse({ type: "file.request", requestId, operation });
    if (this.#fileRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#fileRequests.delete(requestId);
        reject(
          new Error(
            operation.kind === "write"
              ? "File request timed out. Reload from disk before retrying a save."
              : "File request timed out. Try again.",
          ),
        );
      }, 10000);
      this.#fileRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#fileRequests.delete(requestId);
        reject(error);
      }
    });
  }

  /** An export is never retried after losing the socket. Check sharing again first. */
  async requestWatch(operation: WatchOperation): Promise<WatchResult["outcome"]> {
    if (
      this.#state.status !== "ready" ||
      !this.#workspace ||
      !this.#state.daemon.capabilities?.includes(WATCH_EXPORT_CAPABILITY)
    )
      throw new Error("Connect an updated machine to share this chat.");
    const requestId = crypto.randomUUID();
    const request = WatchRequestSchema.parse({ type: "watch.request", requestId, operation });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#watchRequests.delete(requestId);
        reject(new Error("Chat sharing timed out."));
      }, 5000);
      this.#watchRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#watchRequests.delete(requestId);
        reject(error);
      }
    });
  }

  requestProvider(operation: ProviderOperation, requestId: string): Promise<ProviderResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    const request = ProviderRequestSchema.parse({ type: "provider.request", requestId, operation });
    if (this.#providerRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.#providerRequests.delete(requestId);
          reject(new Error("Provider request timed out. Reload settings before retrying."));
        },
        // Session discovery may start a CLI; the daemon gives it 15 seconds before answering.
        operation.kind === "usage" || operation.kind === "sessions-list" ? 20000 : 10000,
      );
      this.#providerRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#providerRequests.delete(requestId);
        reject(error);
      }
    });
  }

  get schedules(): AgentSchedule[] | null {
    return this.#schedules;
  }
  get triggers(): AgentTrigger[] | null {
    return this.#triggers;
  }
  onTriggers(listener: (triggers: AgentTrigger[] | null) => void): () => void {
    this.#triggerListeners.add(listener);
    listener(this.#triggers);
    return () => {
      this.#triggerListeners.delete(listener);
    };
  }
  requestTrigger(
    operation: TriggerRequest["operation"],
    requestId: string,
  ): Promise<TriggerResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Machine is disconnected"));
    if (!this.#state.daemon.capabilities?.includes(WEBHOOK_TRIGGERS_CAPABILITY))
      return Promise.reject(new Error("Update the daemon on this machine to use webhooks"));
    const request = TriggerRequestSchema.parse({ type: "trigger.request", requestId, operation });
    if (this.#triggerRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#triggerRequests.delete(requestId);
        reject(
          new Error(
            "Webhook request timed out. Check Webhooks before retrying. Rotate again if the secret was lost.",
          ),
        );
      }, 15000);
      this.#triggerRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#triggerRequests.delete(requestId);
        reject(error);
      }
    });
  }
  onSchedules(listener: (schedules: AgentSchedule[] | null) => void): () => void {
    this.#scheduleListeners.add(listener);
    listener(this.#schedules);
    return () => {
      this.#scheduleListeners.delete(listener);
    };
  }
  requestSchedule(operation: ScheduleOperation, requestId: string): Promise<ScheduleResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Machine is disconnected"));
    if (!this.#state.daemon.capabilities?.includes(SCHEDULES_CAPABILITY))
      return Promise.reject(new Error("Update the daemon on this machine to use schedules"));
    const request = ScheduleRequestSchema.parse({ type: "schedule.request", requestId, operation });
    if (this.#scheduleRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#scheduleRequests.delete(requestId);
        reject(new Error("Schedule request timed out. Check Schedules before retrying."));
      }, 15000);
      this.#scheduleRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#scheduleRequests.delete(requestId);
        reject(error);
      }
    });
  }

  requestSupervisor(operation: SupervisorOperation, requestId: string): Promise<SupervisorResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Machine is disconnected"));
    if (!this.#state.daemon.capabilities?.includes(SUPERVISOR_CAPABILITY))
      return Promise.reject(new Error("Update the daemon on this machine to use Supervisor"));
    const request = SupervisorRequestSchema.parse({
      type: "supervisor.request",
      requestId,
      operation,
    });
    if (this.#supervisorRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#supervisorRequests.delete(requestId);
        reject(new Error("Supervisor request timed out. Check Supervisor before retrying."));
      }, 15000);
      this.#supervisorRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#supervisorRequests.delete(requestId);
        reject(error);
      }
    });
  }

  requestThemes(requestId: string): Promise<ThemeResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    const request = ThemeRequestSchema.parse({ type: "theme.request", requestId });
    if (this.#themeRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#themeRequests.delete(requestId);
        reject(new Error("Theme request timed out. Reload settings before retrying."));
      }, 10000);
      this.#themeRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#themeRequests.delete(requestId);
        reject(error);
      }
    });
  }

  get agents(): AgentInfo[] {
    return this.#agents;
  }
  onAgent(listener: (event: AgentEvent) => void): () => void {
    this.#agentListeners.add(listener);
    listener({ type: "agent.list", agents: this.#agents });
    return () => {
      this.#agentListeners.delete(listener);
    };
  }
  requestAgent(
    operation: AgentOperation,
    requestId: string,
    sharing?: SupervisorSharing,
  ): Promise<AgentResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is disconnected"));
    if (
      operation.kind === "usage" &&
      !this.#state.daemon.capabilities?.includes(AGENT_USAGE_CAPABILITY)
    )
      return Promise.reject(new Error("Update the machine daemon to see plan usage."));
    const request = AgentRequestSchema.parse({
      type: "agent.request",
      requestId,
      operation,
      ...(sharing ? { sharing } : {}),
    });
    if (this.#agentRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      this.#agentRequests.set(requestId, {
        request: JSON.stringify(request),
        ...agentWaits(operation),
        reads: operation.kind === "read" || operation.kind === "list-messages",
        resolve,
        reject,
        timer: undefined,
        deadline: undefined,
        sent: false,
      });
      try {
        this.#sendAgent(requestId);
      } catch (error) {
        this.#agentRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /**
   * Sends a pending agent request. If its socket drops, it waits for the next one and goes again
   * under the same ID: the daemon keeps a receipt for every request it starts, so it answers a
   * repeat from that receipt instead of acting twice.
   */
  #sendAgent(requestId: string): void {
    const pending = this.#agentRequests.get(requestId);
    const socket = this.#socket;
    if (!pending || !socket) return;
    socket.send(pending.request);
    pending.sent = true;
    clearTimeout(pending.deadline);
    pending.deadline = undefined;
    const expire = () => {
      if (this.#agentRequests.get(requestId) !== pending) return;
      if (pending.repeat !== undefined) {
        pending.timeout = pending.repeat;
        pending.repeat = undefined;
        try {
          this.#sendAgent(requestId);
          return;
        } catch {
          // It cannot go again, so it is reported now.
        }
      }
      this.#agentRequests.delete(requestId);
      pending.reject(lostRequest(pending.reads, "The machine didn’t answer"));
    };
    // The daemon can only answer once the whole request has arrived, and a prompt with
    // attachments can take a while to upload on a slow link. Count from when the socket has
    // sent it; an upload that stops moving for as long still times out.
    let queued = socket.bufferedAmount ?? 0,
      movedAt = Date.now();
    const sent = () => {
      if (this.#agentRequests.get(requestId) !== pending || this.#socket !== socket) return;
      const left = socket.bufferedAmount ?? 0;
      if (left === 0) {
        pending.timer = setTimeout(expire, pending.timeout);
        return;
      }
      if (left < queued) movedAt = Date.now();
      queued = left;
      if (Date.now() - movedAt >= pending.timeout) expire();
      else pending.timer = setTimeout(sent, UPLOAD_POLL_MS);
    };
    sent();
  }

  onTerminal(listener: (event: TerminalEvent) => void): () => void {
    this.#terminalListeners.add(listener);
    return () => {
      this.#terminalListeners.delete(listener);
    };
  }

  requestTerminal(operation: TerminalOperation, requestId: string): Promise<TerminalResult> {
    if (this.#state.status !== "ready" || !this.#workspace)
      return Promise.reject(new DisconnectedError("Workspace is not connected"));
    const request = TerminalRequestSchema.parse({ type: "terminal.request", requestId, operation });
    if (this.#terminalRequests.has(requestId))
      return Promise.reject(new Error("Request is already pending"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#terminalRequests.delete(requestId);
        reject(new Error("Terminal request timed out; retry launches with the same request ID"));
      }, 10_000);
      this.#terminalRequests.set(requestId, { resolve, reject, timer });
      try {
        this.#socket?.send(JSON.stringify(request));
      } catch (error) {
        clearTimeout(timer);
        this.#terminalRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  sendTerminalInput(sessionId: string, data: string): void {
    if (this.#state.status !== "ready") throw new DisconnectedError("Terminal is disconnected");
    this.#socket?.send(
      JSON.stringify(TerminalInputSchema.parse({ type: "terminal.input", sessionId, data })),
    );
  }

  /** Subscribe to state changes. Returns an unsubscribe function. */
  subscribe(listener: ConnectionStateListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Opens the socket and performs the handshake. Resolves with the daemon's self-description once
   * `daemon.ready` is received; rejects with `DaemonConnectionError` otherwise. `protocols`
   * replaces the authentication subprotocols for this and later attempts (e.g. a fresh token).
   */
  connect(protocols?: string | readonly string[]): Promise<DaemonInfo> {
    if (this.#socket !== null) {
      return Promise.reject(
        new DaemonConnectionError(
          createProtocolError("INTERNAL_ERROR", "connect() called while already connected"),
        ),
      );
    }

    if (protocols !== undefined)
      this.#protocols = typeof protocols === "string" ? protocols : protocols.slice();
    this.#setState({ status: "connecting" });

    return new Promise<DaemonInfo>((resolve, reject) => {
      let settled = false;
      // Whether this socket asked for the workspace behind its hello.
      let asked = false;
      let handshakeTimer: ReturnType<typeof setTimeout> | undefined;
      let socket: WebSocketLike | null = null;

      /** Events from a socket that has been torn down (e.g. after `disconnect()`) are stale. */
      const isCurrent = (): boolean => socket !== null && this.#socket === socket;

      const settleReject = (error: ProtocolError): void => {
        clearTimeout(handshakeTimer);
        if (!settled) {
          settled = true;
          this.#abortPending = null;
          reject(new DaemonConnectionError(error));
        }
      };
      this.#abortPending = settleReject;

      const fail = (error: ProtocolError): void => {
        settleReject(error);
        this.#setState({ status: "error", error });
        this.#teardown(1002, error.code);
      };

      try {
        socket = this.#createSocket(this.endpoint.url, this.#protocols);
      } catch (cause) {
        fail(
          createProtocolError("INTERNAL_ERROR", "Could not open WebSocket", {
            ...(cause && typeof cause === "object" && "status" in cause
              ? { status: cause.status }
              : {}),
          }),
        );
        return;
      }
      this.#socket = socket;

      socket.addEventListener("open", () => {
        if (!isCurrent() || socket === null) return;
        this.#setState({ status: "handshaking" });
        const hello: ClientHelloMessage = {
          type: "client.hello",
          capabilities: [
            "agent-providers-v2",
            SCHEDULES_CAPABILITY,
            WEBHOOK_TRIGGERS_CAPABILITY,
            DICTATION_CAPABILITY,
            ATTACHMENT_UPLOADS_CAPABILITY,
            SUPERVISOR_CAPABILITY,
          ],
          protocolVersion: this.#protocolVersion,
          client: this.#client,
        };
        socket.send(JSON.stringify(hello));
        // The daemon reads messages in order, so the workspace can be asked for behind the hello
        // instead of a round trip later, once it has answered.
        if (this.#workspaceListeners.size > 0) {
          this.#askForWorkspace();
          asked = true;
        }
        handshakeTimer = setTimeout(() => {
          fail(
            createProtocolError(
              "HANDSHAKE_TIMEOUT",
              `Daemon did not complete the handshake within ${this.#handshakeTimeoutMs}ms`,
            ),
          );
        }, this.#handshakeTimeoutMs);
      });

      socket.addEventListener("message", (event) => {
        if (!isCurrent()) return;
        this.#lastMessageAt = Date.now();
        this.#received++;
        const parsed = parseDaemonMessage(event.data);
        if (!parsed.success) {
          if (this.#state.status === "handshaking") {
            fail(
              createProtocolError("INVALID_MESSAGE", "Daemon sent an invalid message", {
                issues: parsed.error.issues,
              }),
            );
          }
          // After the handshake, unknown/extra messages are ignored for forward compatibility.
          return;
        }

        const message = parsed.data;
        switch (message.type) {
          case "daemon.ready": {
            clearTimeout(handshakeTimer);
            const daemon: DaemonInfo = {
              protocolVersion: message.protocolVersion,
              daemonVersion: message.daemonVersion,
              status: message.status,
              ...(message.capabilities ? { capabilities: message.capabilities } : {}),
            };
            this.#setState({ status: "ready", daemon });
            if (this.#watchesSilence && daemon.capabilities?.includes(HEARTBEAT_CAPABILITY)) {
              // Timers held back by sleep fire on wake: a socket silent since then is abandoned.
              clearInterval(this.#watchdog);
              this.#watchdog = setInterval(() => {
                const silence = Date.now() - this.#lastMessageAt;
                if (silence > HEARTBEAT_SILENCE_MS) this.#abandon("No heartbeat from the machine");
                else if (silence > ANSWER_SILENCE_MS && this.#awaitingAnswer())
                  this.#abandon("The machine stopped answering");
              }, WATCHDOG_CHECK_MS);
            }
            if (this.#hostUsageListeners.size > 0) this.#subscribeHostUsage(true);
            if (this.#workspaceListeners.size > 0) this.#subscribeWorkspace(asked);
            else this.#forgetSessions();
            if (!settled) {
              settled = true;
              this.#abortPending = null;
              resolve(daemon);
            }
            break;
          }
          case "auth.refreshed":
            this.#authRefresh?.(message.ok);
            break;
          case "host.usage":
            if (this.#state.status === "ready" && this.#hostUsageListeners.size > 0) {
              this.#hostUsage = message.usage;
              for (const listener of this.#hostUsageListeners) listener(message.usage);
            }
            break;
          case "schedule.list":
            if (this.#state.status === "ready") {
              this.#schedules = message.schedules;
              for (const listener of this.#scheduleListeners) listener(this.#schedules);
            }
            break;
          case "trigger.list":
            if (this.#state.status === "ready") {
              this.#triggers = message.triggers;
              for (const listener of this.#triggerListeners) listener(this.#triggers);
            }
            break;
          case "trigger.result": {
            const pending = this.#triggerRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#triggerRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "kanban.call": {
            void this.#callBoard(message.sessionId, message.input).then((result) => {
              if (isCurrent())
                socket.send(
                  JSON.stringify({
                    type: "kanban.result",
                    requestId: message.requestId,
                    ...result,
                  }),
                );
            });
            break;
          }
          case "schedule.result": {
            const pending = this.#scheduleRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#scheduleRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "supervisor.result": {
            const pending = this.#supervisorRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#supervisorRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "agent.list":
          case "agent.state":
          case "agent.item":
            if (this.#state.status !== "ready") break;
            if (message.type === "agent.list") {
              if (this.#resync) {
                this.#resync.awaitingList = false;
                for (const agent of message.agents) this.#resync.agents.add(agent.id);
                this.#agents = [
                  ...this.#agents.filter((a) => !message.agents.some((b) => b.id === a.id)),
                  ...message.agents,
                ];
                break;
              }
              this.#agents = message.agents;
            }
            if (message.type === "agent.state") {
              const prior = this.#agents.find((a) => a.id === message.agent.id);
              // A restarted daemon may count revisions from scratch; its resync is authoritative.
              const resynced = this.#resync?.agents.has(message.agent.id) === false;
              this.#resync?.agents.add(message.agent.id);
              if (prior && !resynced && prior.revision > message.agent.revision) break;
              this.#agents = [
                ...this.#agents.filter((a) => a.id !== message.agent.id),
                message.agent,
              ];
            }
            for (const listener of this.#agentListeners) listener(message);
            break;
          case "agent.result": {
            const pending = this.#agentRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#agentRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "dictation.result": {
            const pending = this.#dictationRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#dictationRequests.delete(message.requestId);
              if (message.outcome.status === "ok") this.#dictationModel = message.outcome.model;
              pending.resolve(message);
            }
            break;
          }
          case "upload.result": {
            const pending = this.#uploadRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#uploadRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "upload.progress":
          case "upload.error":
            if (this.#state.status !== "ready") break;
            for (const listener of this.#uploadListeners) listener(message);
            break;
          case "dictation.model":
          case "dictation.transcript":
          case "dictation.error":
            if (this.#state.status !== "ready") break;
            if (message.type === "dictation.model") this.#dictationModel = message.model;
            for (const listener of this.#dictationListeners) listener(message);
            break;
          case "project.setups":
            if (this.#state.status === "ready") {
              this.#projectSetups = message.setups;
              for (const listener of this.#projectListeners) listener(message.setups);
            }
            break;
          case "resource.result": {
            const pending = this.#resourceRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#resourceRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "git.result": {
            const pending = this.#gitRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#gitRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "pull-request.result": {
            const pending = this.#pullRequestRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#pullRequestRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "file.result": {
            const pending = this.#fileRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#fileRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "watch.result": {
            const pending = this.#watchRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#watchRequests.delete(message.requestId);
              pending.resolve(message.outcome);
            }
            break;
          }
          case "provider.result": {
            const pending = this.#providerRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#providerRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "theme.result": {
            const pending = this.#themeRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#themeRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "project.result": {
            const pending = this.#projectRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#projectRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "terminal.result": {
            if (this.#state.status === "ready" && message.outcome.status === "ok")
              for (const session of message.outcome.sessions) this.updateTerminal(session);
            const pending = this.#terminalRequests.get(message.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              this.#terminalRequests.delete(message.requestId);
              pending.resolve(message);
            }
            break;
          }
          case "terminal.snapshot":
          case "terminal.output":
          case "terminal.state":
          case "terminal.owner":
          case "terminal.error":
            if (this.#state.status === "ready") {
              if (message.type === "terminal.state" || message.type === "terminal.snapshot") {
                this.#resync?.terminals.add(message.session.id);
                this.updateTerminal(message.session);
              }
              for (const listener of this.#terminalListeners) listener(message);
            }
            break;
          case "workspace.snapshot":
            if (this.#state.status !== "ready") break;
            if (
              this.#workspace?.epoch === message.snapshot.epoch &&
              this.#workspace.revision > message.snapshot.revision
            )
              break;
            this.#workspace = message.snapshot;
            if (this.#resync && !this.#resync.awaitingList) this.#finishResync(this.#resync);
            this.#emitWorkspace();
            this.#resendCommands();
            break;
          case "workspace.result": {
            const pending = this.#commands.get(message.commandId);
            if (pending) {
              clearTimeout(pending.timer);
              clearTimeout(pending.probe);
              this.#commands.delete(message.commandId);
              this.#settleSelection(message.commandId);
              pending.resolve(message);
            }
            break;
          }
          case "error":
            fail(message.error);
            break;
        }
      });

      socket.addEventListener("error", () => {
        // The WHATWG event carries no detail; the subsequent `close` event has the code.
        if (isCurrent() && this.#state.status === "connecting") {
          fail(
            createProtocolError(
              "INTERNAL_ERROR",
              `Could not reach daemon at ${this.endpoint.url}`,
              { websocketUpgradeFailed: true },
            ),
          );
        }
      });

      socket.addEventListener("close", (event) => {
        const wasCurrent = isCurrent();
        if (wasCurrent) this.#socket = null;

        if (!settled) {
          // Closed before daemon.ready: the connect() attempt failed. If the host already moved us
          // to a terminal state (disconnect() / fail()), keep it; otherwise record the error.
          const error = createProtocolError(
            "INTERNAL_ERROR",
            `Connection closed before handshake completed (code ${event.code})`,
            { closeCode: event.code, websocketUpgradeFailed: this.#state.status === "connecting" },
          );
          if (wasCurrent) this.#setState({ status: "error", error });
          settleReject(error);
          return;
        }

        if (wasCurrent && this.#state.status === "ready") {
          this.#setState({
            status: "disconnected",
            reason: event.reason || `closed (${event.code})`,
            closeCode: event.code,
          });
        }
      });
    });
  }

  /**
   * Closes the connection. Safe to call in any state; a pending `connect()` rejects. With
   * `reconnecting`, the caller is about to `connect()` again, so agent requests keep waiting for
   * the next socket (within their deadline) instead of failing now.
   */
  disconnect({ reconnecting = false }: { reconnecting?: boolean } = {}): void {
    this.#teardown(1000, "client disconnect");
    if (this.#state.status !== "disconnected") {
      this.#setState({ status: "disconnected", reason: "client disconnect" });
    }
    this.#abortPending?.(
      createProtocolError("INTERNAL_ERROR", "Disconnected by client before handshake completed"),
    );
    if (reconnecting) return;
    // Nothing reconnects this connection, so what still waits will never be answered.
    for (const pending of this.#agentRequests.values()) {
      clearTimeout(pending.timer);
      clearTimeout(pending.deadline);
      pending.reject(lostRequest(pending.reads, "Disconnected from this machine"));
    }
    this.#agentRequests.clear();
  }

  /** Reconcile on foreground without dropping a live socket or rebinding its boards. */
  refreshWorkspace(): void {
    if (this.#state.status !== "ready" || !this.#workspaceListeners.size || this.#resync) return;
    // A layout broadcast already in flight is not the end of this replay.
    this.#resync = { agents: new Set(), terminals: new Set(), awaitingList: true };
    this.#socket?.send(JSON.stringify({ type: "workspace.subscribe" }));
  }

  #askForWorkspace(): void {
    this.#resync = { agents: new Set(), terminals: new Set() };
    this.#socket?.send(JSON.stringify({ type: "workspace.subscribe" }));
  }

  /** `asked` when this socket already carried the request behind its hello. */
  #subscribeWorkspace(asked = false): void {
    if (!asked) this.#askForWorkspace();
    for (const [sessionId, { teamId, userId }] of this.#boards)
      this.bindTeamBoard(sessionId, teamId, userId);
  }

  /** Drops what the daemon no longer reports and publishes the settled lists at once. */
  #finishResync(resync: { agents: Set<string>; terminals: Set<string> }): void {
    this.#resync = null;
    this.#terminals = this.#terminals.filter((session) => resync.terminals.has(session.id));
    for (const listener of this.#terminalSessionListeners) listener();
    this.#agents = this.#agents.filter((agent) => resync.agents.has(agent.id));
    const list: AgentEvent = { type: "agent.list", agents: this.#agents };
    for (const listener of this.#agentListeners) listener(list);
  }

  /** Without a workspace subscription nothing will refresh these, so they cannot be kept. */
  #forgetSessions(): void {
    this.#terminals = [];
    for (const listener of this.#terminalSessionListeners) listener();
  }

  #teardown(code: number, reason: string): void {
    const socket = this.#socket;
    this.#socket = null;
    if (socket !== null) {
      try {
        socket.close(code, reason);
      } catch {
        // Closing an already-closed socket is not an error we care about.
      }
    }
  }

  #setState(state: ConnectionState): void {
    this.#state = state;
    if (state.status !== "ready") {
      this.#resync = null;
      this.#authRefresh?.(false);
      this.#hostUsage = null;
      for (const listener of this.#hostUsageListeners) listener(null);
      this.#workspace = null;
      // Agent requests wait for the next socket and go again, like workspace commands.
      for (const [requestId, pending] of this.#agentRequests) {
        clearTimeout(pending.timer);
        pending.timer = undefined;
        pending.sent = false;
        pending.deadline ??= setTimeout(() => {
          if (this.#agentRequests.get(requestId) !== pending) return;
          this.#agentRequests.delete(requestId);
          pending.reject(
            lostRequest(
              pending.reads,
              "Can’t reach this machine",
              "Check your connection, then the conversation, and try again.",
            ),
          );
        }, WORKSPACE_COMMAND_DEADLINE_MS);
      }
      // Workspace commands wait for the next socket; their deadline still runs.
      for (const pending of this.#commands.values()) {
        clearTimeout(pending.probe);
        pending.probe = undefined;
        pending.sent = false;
      }
      clearInterval(this.#watchdog);
      this.#watchdog = undefined;
      for (const pending of this.#terminalRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection lost; terminal launch outcome may be unknown"));
      }
      this.#terminalRequests.clear();
      for (const pending of this.#projectRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection lost; check setup history after reconnecting"));
      }
      this.#projectRequests.clear();
      for (const pending of this.#fileRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(
            "Connection lost. Your draft is kept; reload from disk before retrying a save.",
          ),
        );
      }
      this.#fileRequests.clear();
      for (const pending of this.#watchRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection lost while sharing this chat."));
      }
      this.#watchRequests.clear();
      for (const pending of this.#providerRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection lost. Reload provider settings before retrying."));
      }
      this.#providerRequests.clear();
      for (const pending of this.#themeRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection lost. Reload theme settings before retrying."));
      }
      this.#themeRequests.clear();
      for (const pending of this.#scheduleRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Machine disconnected. Check schedules before retrying."));
      }
      this.#scheduleRequests.clear();
      for (const pending of this.#triggerRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(
            "Machine disconnected. Check Webhooks before retrying. Rotate again if the secret was lost.",
          ),
        );
      }
      this.#triggerRequests.clear();
      this.#triggers = null;
      for (const listener of this.#triggerListeners) listener(null);
      for (const pending of this.#supervisorRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Machine disconnected. Check Supervisor before retrying."));
      }
      this.#supervisorRequests.clear();
      this.#schedules = null;
      for (const listener of this.#scheduleListeners) listener(null);
      for (const pending of this.#resourceRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(
            "Connection lost. Refresh resources before retrying; the operation may have completed.",
          ),
        );
      }
      this.#resourceRequests.clear();
      for (const pending of this.#gitRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(
            "Connection lost. Refresh after reconnecting; a commit, push or pull request may have completed.",
          ),
        );
      }
      this.#gitRequests.clear();
      for (const pending of this.#pullRequestRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(
            "Connection lost. Pull requests refresh after reconnecting; a merge or close may have completed.",
          ),
        );
      }
      this.#pullRequestRequests.clear();
      for (const pending of this.#dictationRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Machine disconnected. Dictation stopped."));
      }
      this.#dictationRequests.clear();
      this.#dictationModel = null;
      for (const pending of this.#uploadRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Connection lost while uploading. Attach the file again."));
      }
      this.#uploadRequests.clear();
    }
    for (const listener of this.#listeners) {
      listener(state);
    }
  }
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  // In slices, since spreading a whole chunk into one call can exceed the argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function defaultWebSocketFactory(url: string, protocols?: string | string[]): WebSocketLike {
  if (typeof WebSocket === "undefined") {
    throw new Error("No global WebSocket implementation available; pass `webSocketFactory`.");
  }
  return new WebSocket(url, protocols);
}
