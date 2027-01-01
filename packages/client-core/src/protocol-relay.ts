import type { DaemonConnection } from "@concors/daemon-client";
import {
  parseClientMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type DaemonMessage,
} from "@concors/protocol";
import { newRequestId } from "./connection.ts";

/**
 * An offline UI can use the real DaemonConnection through this protocol-only relay.
 * The native host retains the authenticated socket, tokens, tickets and lifecycle.
 * Disposal removes observers and detaches viewers; it never stops machine processes.
 */
export type RelayConnection = Pick<
  DaemonConnection,
  | "state"
  | "workspace"
  | "terminals"
  | "agents"
  | "subscribeWorkspace"
  | "onSchedules"
  | "requestSchedule"
  | "requestWatch"
  | "onTriggers"
  | "requestTrigger"
  | "requestSupervisor"
  | "onAgent"
  | "onTerminal"
  | "subscribeProjectSetups"
  | "subscribeHostUsage"
  | "executeWorkspace"
  | "requestAgent"
  | "requestProject"
  | "requestFile"
  | "requestProvider"
  | "requestThemes"
  | "requestResource"
  | "requestPullRequests"
  | "requestGit"
  | "requestTerminal"
  | "sendTerminalInput"
  | "onUpload"
  | "requestUpload"
  | "sendUploadChunk"
  | "onDictation"
  | "requestDictation"
  | "sendDictationAudio"
>;
export function createProtocolRelay(
  connection: RelayConnection,
  deliver: (message: DaemonMessage) => void,
  beforeSend?: (message: ClientMessage) => Promise<DaemonMessage | null>,
) {
  let disposed = false;
  /**
   * Passes on the machine's answer to one request. One that never comes is not said here: the
   * renderer counts down the same wait for it and reports that request alone. Anything said from
   * here would be an error on the connection, which ends it, over a socket that still works.
   */
  const answer = async <Result extends DaemonMessage>(
    request: Promise<Result>,
    before?: (result: Result) => void,
  ) => {
    let result: Result;
    try {
      result = await request;
    } catch {
      return;
    }
    before?.(result);
    emit(result);
  };
  let started = false;
  /**
   * A daemon sends no layout until it is asked, and then only after the sessions it holds. The
   * client takes the first layout after it asks as the end of that list, so one sent early would
   * retire every session it has, and the chat on screen with them, until the list arrived.
   */
  let subscribed = false;
  let unsubscribeUsage: (() => void) | undefined;
  const subscriptions: (() => void)[] = [];
  const viewers = new Set<string>();
  /** Uploads begun through this relay; the host's socket outlives it, so they are cancelled. */
  const uploads = new Set<string>();
  /** Recordings begun through this relay, cancelled for the same reason. */
  const dictations = new Set<string>();
  const emit = (message: DaemonMessage) => {
    if (!disposed) deliver(message);
  };
  const detach = (sessionId: string) => {
    if (connection.state.status === "ready")
      void connection
        .requestTerminal({ kind: "detach", sessionId }, newRequestId())
        .catch(() => undefined);
  };
  return {
    async receive(raw: unknown): Promise<void> {
      if (disposed) return;
      const parsed = parseClientMessage(raw);
      if (!parsed.success) throw new Error("Invalid embedded protocol message");
      if (connection.state.status !== "ready") throw new Error("Machine is disconnected");
      const message = parsed.data;
      if (message.type === "client.hello") {
        if (started) return;
        if (message.protocolVersion !== PROTOCOL_VERSION)
          throw new Error("Unsupported embedded protocol version");
        started = true;
        emit({ type: "daemon.ready", ...connection.state.daemon });
        subscriptions.push(
          connection.subscribeWorkspace((snapshot) => {
            if (subscribed) emit({ type: "workspace.snapshot", snapshot });
          }),
          connection.onAgent(emit),
          connection.onSchedules((schedules) => {
            if (schedules) emit({ type: "schedule.list", schedules });
          }),
          connection.onTriggers((triggers) => {
            if (triggers) emit({ type: "trigger.list", triggers });
          }),
          connection.onTerminal(emit),
          connection.subscribeProjectSetups((setups) => emit({ type: "project.setups", setups })),
          connection.onUpload((event) => {
            if (!uploads.has(event.uploadId)) return;
            if (event.type === "upload.error") uploads.delete(event.uploadId);
            emit(event);
          }),
          connection.onDictation((event) => {
            if (
              event.type === "dictation.error" ||
              (event.type === "dictation.transcript" && event.final)
            )
              dictations.delete(event.dictationId);
            emit(event);
          }),
        );
        for (const session of connection.terminals) emit({ type: "terminal.state", session });
        return;
      }
      if (!started) throw new Error("Embedded protocol handshake is required");
      if (beforeSend) {
        const rejection = await beforeSend(message);
        // An auth sheet can outlive a machine switch or renderer reload. Its result must never
        // dispatch onto the previous socket, even if the person approved it.
        if (disposed || connection.state.status !== "ready") return;
        if (rejection) {
          emit(rejection);
          return;
        }
      }
      switch (message.type) {
        case "host.subscribe":
          if (message.enabled) {
            unsubscribeUsage ??= connection.subscribeHostUsage((usage) =>
              emit({ type: "host.usage", usage }),
            );
          } else {
            unsubscribeUsage?.();
            unsubscribeUsage = undefined;
          }
          break;
        case "workspace.subscribe":
          subscribed = true;
          if (connection.workspace) {
            // The renderer reconciles session IDs at the snapshot boundary, just like a
            // socket client. Replaying only the layout would retire every live session.
            for (const session of connection.terminals) emit({ type: "terminal.state", session });
            emit({ type: "agent.list", agents: [] });
            for (const agent of connection.agents) emit({ type: "agent.state", agent });
            emit({ type: "workspace.snapshot", snapshot: connection.workspace });
          }
          break;
        case "workspace.command":
          await answer(connection.executeWorkspace(message));
          break;
        case "agent.request":
          await answer(
            connection.requestAgent(message.operation, message.requestId, message.sharing),
          );
          break;
        case "project.request":
          await answer(connection.requestProject(message.operation, message.requestId));
          break;
        case "supervisor.request":
          await answer(connection.requestSupervisor(message.operation, message.requestId));
          break;
        case "schedule.request":
          await answer(connection.requestSchedule(message.operation, message.requestId));
          break;
        case "trigger.request":
          await answer(connection.requestTrigger(message.operation, message.requestId));
          break;
        case "theme.request":
          await answer(connection.requestThemes(message.requestId));
          break;
        case "resource.request":
          await answer(connection.requestResource(message.operation, message.requestId));
          break;
        case "pull-request.request":
          await answer(connection.requestPullRequests(message.operation, message.requestId));
          break;
        case "git.request":
          emit(await connection.requestGit(message.operation, message.requestId));
          break;
        case "watch.request": {
          // Sharing a chat from the phone asks the machine for the same grant desktop does.
          const { requestId } = message;
          await answer(
            connection
              .requestWatch(message.operation)
              .then((outcome) => ({ type: "watch.result" as const, requestId, outcome })),
          );
          break;
        }
        case "provider.request":
          await answer(connection.requestProvider(message.operation, message.requestId));
          break;
        case "file.request":
          await answer(connection.requestFile(message.operation, message.requestId));
          break;
        case "upload.request": {
          const { operation } = message;
          if (operation.kind === "begin") uploads.add(operation.uploadId);
          else uploads.delete(operation.uploadId);
          await answer(connection.requestUpload(operation, message.requestId));
          break;
        }
        case "upload.chunk":
          // Chunks can still be on their way after an upload failed or was cancelled; like the
          // daemon, the relay drops them rather than failing the whole connection.
          if (uploads.has(message.uploadId))
            connection.sendUploadChunk(message.uploadId, message.seq, message.data);
          break;
        case "dictation.request": {
          const { operation } = message;
          if (operation.kind === "start") dictations.add(operation.dictationId);
          if (operation.kind === "cancel") dictations.delete(operation.dictationId);
          await answer(connection.requestDictation(operation, message.requestId), (result) => {
            if (operation.kind === "start" && result.outcome.status === "error")
              dictations.delete(operation.dictationId);
          });
          break;
        }
        case "dictation.audio":
          // As with upload chunks, audio can still be on its way after a recording ended.
          if (dictations.has(message.dictationId))
            connection.sendDictationAudio(message.dictationId, message.seq, message.pcm);
          break;
        case "terminal.request": {
          const operation = message.operation;
          if (operation.kind === "attach") viewers.add(operation.sessionId);
          if (operation.kind === "detach") viewers.delete(operation.sessionId);
          await answer(connection.requestTerminal(operation, message.requestId), () => {
            if (disposed && operation.kind === "attach") detach(operation.sessionId);
          });
          break;
        }
        case "terminal.input":
          if (!viewers.has(message.sessionId))
            throw new Error("Attach before sending terminal input");
          connection.sendTerminalInput(message.sessionId, message.data);
          break;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeUsage?.();
      for (const unsubscribe of subscriptions) unsubscribe();
      for (const sessionId of viewers) detach(sessionId);
      viewers.clear();
      for (const uploadId of uploads)
        if (connection.state.status === "ready")
          void connection
            .requestUpload({ kind: "cancel", uploadId }, newRequestId())
            .catch(() => undefined);
      uploads.clear();
      for (const dictationId of dictations)
        if (connection.state.status === "ready")
          void connection
            .requestDictation({ kind: "cancel", dictationId }, newRequestId())
            .catch(() => undefined);
      dictations.clear();
    },
  };
}
