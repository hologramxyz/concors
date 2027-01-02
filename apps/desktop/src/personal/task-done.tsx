import { useContext, useRef, useState } from "react";
import { Check } from "lucide-react";
import { AGENT_DONE_CAPABILITY, type AgentInfo } from "@concors/protocol";
import { Button } from "@/components/ui/button";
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
  return { set, error, available: synced || !!local };
}

/** The quiet way out of a finished task: the agent's next steps stay the main buttons. */
export function MarkDone({
  agent,
  local,
  canEdit,
  onDone,
}: {
  agent: AgentInfo;
  local: ((done: boolean) => void) | undefined;
  canEdit: boolean;
  onDone: () => void;
}) {
  const { set, error, available } = useTaskDone(agent, local, onDone);
  if (!available) return null;
  return (
    <div className="flex flex-wrap justify-end gap-ds-2">
      <Button variant="ghost" disabled={!canEdit} onClick={() => void set(true)}>
        <Check />
        Mark done
      </Button>
      {error && (
        <p role="alert" className="basis-full text-xs wrap-anywhere text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Undo on the toast, sent to the machine the task lives on. */
export function UndoDone({
  agent,
  local,
  onUndone,
}: {
  agent: AgentInfo;
  local: ((done: boolean) => void) | undefined;
  onUndone: () => void;
}) {
  const { set } = useTaskDone(agent, local, onUndone);
  return (
    <Button size="md" variant="ghost" onClick={() => void set(false)}>
      Undo
    </Button>
  );
}
