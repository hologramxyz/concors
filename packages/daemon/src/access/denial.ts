import { createProtocolError, type ClientMessage, type DaemonMessage } from "@concors/protocol";

/**
 * The answer to a request the sender may not make: the same result shape a failure of that request
 * has, so clients show the reason where they show any other error. Something that is not shared
 * reads as missing, so a refusal never confirms that a hidden chat or workspace exists.
 */
export function denial(
  message: ClientMessage,
  reason: string,
  notFound: boolean,
): DaemonMessage | null {
  const error = { status: "error" as const, message: reason };
  switch (message.type) {
    case "workspace.command":
      return {
        type: "workspace.result",
        commandId: message.commandId,
        outcome: {
          status: "rejected",
          code: notFound ? "NOT_FOUND" : "INVALID_OPERATION",
          message: reason,
        },
      };
    case "agent.request":
      return { type: "agent.result", requestId: message.requestId, outcome: error };
    case "file.request":
      return { type: "file.result", requestId: message.requestId, outcome: error };
    case "terminal.request":
      return { type: "terminal.result", requestId: message.requestId, outcome: error };
    case "project.request":
      return { type: "project.result", requestId: message.requestId, outcome: error };
    case "provider.request":
      return { type: "provider.result", requestId: message.requestId, outcome: error };
    case "schedule.request":
      return { type: "schedule.result", requestId: message.requestId, outcome: error };
    case "trigger.request":
      return { type: "trigger.result", requestId: message.requestId, outcome: error };
    case "bot.request":
      return { type: "bot.result", requestId: message.requestId, outcome: error };
    case "supervisor.request":
      return { type: "supervisor.result", requestId: message.requestId, outcome: error };
    case "resource.request":
      return { type: "resource.result", requestId: message.requestId, outcome: error };
    case "pull-request.request":
      return { type: "pull-request.result", requestId: message.requestId, outcome: error };
    case "changes.request":
      return { type: "changes.result", requestId: message.requestId, outcome: error };
    case "upload.request":
      return { type: "upload.result", requestId: message.requestId, outcome: error };
    case "dictation.request":
      return { type: "dictation.result", requestId: message.requestId, outcome: error };
    case "terminal.input":
      return { type: "terminal.error", sessionId: message.sessionId, message: reason };
    case "upload.chunk":
    case "dictation.audio":
      // Pieces of a refused upload or dictation: its start was already refused with a reason.
      return null;
    default:
      return { type: "error", error: createProtocolError("INVALID_MESSAGE", reason) };
  }
}
