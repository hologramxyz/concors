import type { AgentInfo, AgentOperation } from "@concors/protocol";

import type { FollowUpMode } from "@/agents/follow-ups";

// A follow-up must never grant a permission or answer a different pending question.
export function taskOperation(
  agent: AgentInfo,
  text: string,
  mode: FollowUpMode,
  alternate = false,
): AgentOperation {
  const sessionId = agent.id;
  if (
    (mode === "steer") !== alternate &&
    agent.status === "working" &&
    agent.turnId &&
    agent.controls?.steer &&
    !agent.turnId.startsWith("pending:") &&
    !agent.pending.length &&
    !text.startsWith("/")
  )
    return { kind: "steer", turnId: agent.turnId, sessionId, text };
  if (
    agent.pending.length ||
    ["starting", "working", "needs_input"].includes(agent.status) ||
    agent.queue?.length
  )
    return { kind: "queue-add", sessionId, text };
  return { kind: "send", sessionId, text };
}

/**
 * The id the daemon stores the message of `operation` under, sent as request `id`. A queued one is
 * not a message until it is delivered, so it keeps the request's.
 */
export function storedAs(operation: AgentOperation, id: string) {
  if (operation.kind === "steer") return `steer:${id}`;
  if (operation.kind === "send") return `prompt:${id}`;
  return id;
}
