import { Clock3 } from "lucide-react";
import type { AgentItem } from "@concors/protocol";
import { BrailleSpinner, Elapsed } from "./activity";
import { useLiveVoice } from "./live-voice";
import { PlanProgress } from "./plan-progress";

export function TurnStatusDock({
  plan,
  waiting,
  tool,
  startedAt,
  compact,
  said,
}: {
  plan: AgentItem | undefined;
  waiting: string | undefined;
  tool: string | undefined;
  startedAt: string | null;
  compact: boolean;
  /** The Supervisor's own line, in plain words (see `supervisorLiveLine`), in place of the rest. */
  said?: string | undefined;
}) {
  const voice = useLiveVoice(!said && !waiting && !tool);
  const label = said ?? waiting ?? tool;
  return (
    <div data-turn-status className="min-w-0 space-y-1" aria-label="Turn status">
      {plan && (
        <PlanProgress key={plan.turnId} item={plan} compact={compact} docked animate={!waiting} />
      )}
      <div data-live-line className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
        {waiting ? <Clock3 aria-hidden="true" className="size-4 shrink-0" /> : <BrailleSpinner />}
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
