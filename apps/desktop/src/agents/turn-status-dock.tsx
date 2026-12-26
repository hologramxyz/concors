import { Clock3 } from "lucide-react";
import type { AgentItem } from "@concors/protocol";
import { BrailleSpinner, Elapsed } from "./activity";
import { useLiveVoice } from "./live-voice";
import { PlanProgress } from "./plan-progress";
import { Reveal } from "@/components/ui/reveal";

export function TurnStatusDock({
  plan,
  waiting,
  tool,
  startedAt,
  compact,
  tasksOpen,
  onTasksOpen,
}: {
  plan: AgentItem | undefined;
  waiting: string | undefined;
  tool: string | undefined;
  startedAt: string | null;
  compact: boolean;
  /** How the reader left the tasks; unset, they open as the pane's size has them. */
  tasksOpen?: boolean | undefined;
  onTasksOpen?: (open: boolean) => void;
}) {
  const voice = useLiveVoice(!waiting && !tool);
  const label = waiting ?? tool;
  return (
    <div data-turn-status className="min-w-0" aria-label="Turn status">
      <Reveal show={!!plan}>
        {plan && (
          <div className="pb-1">
            <PlanProgress
              key={plan.turnId}
              item={plan}
              compact={compact}
              docked
              animate={!waiting}
              open={tasksOpen}
              onOpenChange={onTasksOpen}
            />
          </div>
        )}
      </Reveal>
      <div
        data-live-line
        className="flex items-center gap-2 px-3 py-1 text-sm text-muted-foreground"
      >
        {waiting ? (
          <Clock3 aria-hidden="true" className="size-ds-icon-sm shrink-0" />
        ) : (
          <BrailleSpinner />
        )}
        <span
          role="status"
          className={`min-w-0 truncate ${waiting ? "" : "agent-shimmer"}`}
          title={label}
        >
          {label ??
            (voice ? (
              <>
                <span aria-hidden="true">{voice.line}…</span>
                <span className="sr-only">{voice.first}…</span>
              </>
            ) : (
              "Working…"
            ))}
        </span>
        {!waiting && <Elapsed startedAt={startedAt} />}
      </div>
    </div>
  );
}
