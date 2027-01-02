import { useContext, useRef, useState } from "react";
import { AGENT_DONE_CAPABILITY, type AgentInfo } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { DaemonConnectionHandle } from "@/daemon/use-daemon-connection";

/** Whether the machine keeps Done on the chat, so every device agrees. Older ones cannot. */
export function keepsDone(state: DaemonConnectionHandle["state"] | undefined) {
  return state?.status === "ready" && !!state.daemon.capabilities?.includes(AGENT_DONE_CAPABILITY);
}

/**
 * Marks a task done or moves it back, on the machine that runs its chat. A machine from before
 * Done was kept on the chat falls back to `local`, which remembers it on this device only.
 * Call it inside the task's MachineScope.
 */
export function useTaskDone(
  agent: AgentInfo,
  local: ((done: boolean) => void) | undefined,
  changed?: (done: boolean) => void,
) {
  const connection = useContext(TerminalConnectionContext);
  const sending = useRef(false);
  const [error, setError] = useState("");
  const synced = keepsDone(connection?.state);
  const set = async (done: boolean) => {
    if (sending.current) return;
    setError("");
    if (!connection || !synced) {
      local?.(done);
      changed?.(done);
      return;
    }
    sending.current = true;
    try {
      const result = await connection.requestAgent(
        { kind: "done", sessionId: agent.id, done },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      // A task marked done has been dealt with, so its result no longer counts as unread.
      if (done && agent.attention && !agent.attention.seen)
        void connection.requestAgent(
          { kind: "seen", sessionId: agent.id, attentionId: agent.attention.id },
          crypto.randomUUID(),
        );
      changed?.(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change this task.");
    } finally {
      sending.current = false;
    }
  };
  // A machine that is not connected shows what it saved on the chat, which cannot change here.
  return {
    set,
    error,
    available: synced || (!!local && (!connection || connection.state.status === "ready")),
  };
}

/** The quiet way out of a finished task: the agent's next steps stay the main buttons. */
