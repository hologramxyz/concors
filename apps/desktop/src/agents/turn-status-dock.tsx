import { Clock3, X } from "lucide-react";
import type { Ref } from "react";
import type { AgentItem } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { modShortcut, PLATFORM } from "@/lib/platform";
import { BrailleSpinner, Elapsed } from "./activity";
import { useLiveVoice } from "./live-voice";
import { PlanProgress } from "./plan-progress";
import { isNextActionShortcut, type TurnCompletion } from "./turn-status";

export function TurnStatusDock({
  plan,
  waiting,
  tool,
  startedAt,
  compact,
}: {
  plan: AgentItem | undefined;
  waiting: string | undefined;
  tool: string | undefined;
  startedAt: string | null;
  compact: boolean;
}) {
  const voice = useLiveVoice(!waiting && !tool);
  const label = waiting ?? tool;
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

export function TurnCompletionCard({
  ref,
  completion,
  canSend,
  onSend,
  onDismiss,
}: {
  ref: Ref<HTMLElement>;
  completion: TurnCompletion;
  canSend: boolean;
  onSend: (option: string) => boolean;
  onDismiss: () => void;
}) {
  const first = completion.options[0];
  return (
    <section
      ref={ref}
      data-turn-summary
      aria-label="Turn summary"
      className="relative min-w-0 space-y-2 rounded-xl border bg-muted/50 p-3 pr-10"
      onKeyDown={(event) => {
        if (!first || !canSend || event.nativeEvent.isComposing || !isNextActionShortcut(event))
          return;
        if (onSend(first)) event.preventDefault();
      }}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-1 right-1 size-8 text-muted-foreground"
        aria-label="Dismiss turn summary"
        onClick={onDismiss}
      >
        <X className="size-4" />
      </Button>
      {completion.summary && (
        <p className="line-clamp-3 text-sm break-words text-muted-foreground">
          {completion.summary}
        </p>
      )}
      {completion.question && <p className="text-sm break-words">{completion.question}</p>}
      {!!completion.options.length && (
        <div className="flex flex-wrap gap-2">
          {completion.options.map((option, index) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={index === 0 ? "default" : "secondary"}
              className="h-auto min-w-0 py-1 whitespace-normal"
              disabled={!canSend}
              aria-keyshortcuts={
                index === 0 && canSend
                  ? `${PLATFORM === "macos" ? "Meta" : "Control"}+Enter`
                  : undefined
              }
              onClick={() => onSend(option)}
            >
              {option}
              {index === 0 && canSend && (
                <kbd
                  aria-hidden="true"
                  className="hidden shrink-0 rounded bg-background/15 px-1 text-xs sm:inline"
                >
                  {modShortcut("↵")}
                </kbd>
              )}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
