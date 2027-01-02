import { Check } from "lucide-react";
import type { AgentInfo } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { useTaskDone } from "./use-task-done";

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
