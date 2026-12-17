import { MachineIcon } from "@/machines/machine-icon";
import { Archive, Clock3 } from "lucide-react";
import { agentProviderName, type SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { formatDuration } from "@/agents/duration";
import { useElapsed } from "@/agents/use-elapsed";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { taskCardClass } from "@/team/task-card-class";
import { currentBrief, taskProgress, taskSummary, type PersonalTask } from "./work";
import { quickCommand, quickResponses } from "./quick-responses";
import { QuickResponses } from "./task-responses";

function TurnTime({ since }: { since: string }) {
  const seconds = useElapsed(since, true);
  return (
    <time dateTime={since} className="inline-flex shrink-0 items-center gap-ds-1 tabular-nums">
      <Clock3 className="size-ds-icon-xs" />
      <span className="sr-only">Working for </span>
      {formatDuration(seconds)}
    </time>
  );
}

function nextStep({ agent, stage }: PersonalTask) {
  if (stage === "Ready for review") return "Open chat";
  if (stage !== "Needs you") return null;
  if (agent.pending[0]?.kind === "approval") return "Review request";
  if (agent.status === "failed") return "Check error";
  if (agent.queuePaused && agent.queue?.length) return "Review queue";
  if (agent.status === "interrupted") return "Continue chat";
  return "Answer";
}

/** The session and its actions are sibling buttons. A quick answer never opens the chat. */
export function TaskCard({
  task,
  origin,
  brief,
  list,
  now,
  canEdit,
  open,
  dismiss,
  review,
}: {
  task: PersonalTask;
  origin?:
    | { label: string; local: boolean; icon?: string | null | undefined; project: string }
    | undefined;
  brief: SupervisorBrief | undefined;
  list: boolean;
  now: number;
  canEdit: boolean;
  open: () => void;
  dismiss?: () => void;
  review: (() => void) | undefined;
}) {
  const { agent, stage, project, title } = task;
  const dismissButton = dismiss && (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Dismiss task: ${title}`}
      title="Dismiss task and keep chat"
      className={cn(
        "mobile-hit-area text-fg-secondary opacity-0 group-hover/task:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        list ? "relative" : "absolute top-ds-2 right-ds-2",
      )}
      onClick={dismiss}
    >
      <Archive />
    </Button>
  );
  const heading = origin?.project ?? project;
  const machine = origin && (
    <span className="flex min-w-0 items-center gap-ds-1 text-xs text-fg-secondary">
      <MachineIcon local={origin.local} icon={origin.icon} className="size-ds-icon-xs" />
      <span className="truncate" title={origin.label}>
        {origin.label}
      </span>
    </span>
  );
  const pending = agent.pending[0];
  const choices = pending && canEdit ? quickResponses(pending) : [];
  const command = choices.length && pending?.kind === "approval" ? quickCommand(pending) : null;
  const summary = command || taskSummary(agent, brief);
  const progress = taskProgress(task);
  const files = currentBrief(agent, brief)?.files;
  const primary = nextStep(task);
  const trigger = {
    onClick: review ?? open,
    "aria-haspopup": review ? ("dialog" as const) : undefined,
  };
  const provider = agent.providerLabel ?? agentProviderName(agent.provider);
  const time =
    stage === "Working" && agent.status === "working" && agent.turnStartedAt ? (
      <TurnTime since={agent.turnStartedAt} />
    ) : (
      <time dateTime={agent.updatedAt}>{shortAge(agent.updatedAt, now)}</time>
    );
  const controls =
    pending && choices.length ? (
      <QuickResponses
        key={pending.id}
        choices={choices}
        pending={pending}
        canEdit={canEdit}
        sessionId={agent.id}
      />
    ) : (
      primary && (
        <Button
          className="relative rounded-ds-sm"
          variant={stage === "Needs you" ? "attention" : "outline"}
          size="sm"
          onClick={stage === "Needs you" && review ? review : open}
        >
          {primary}
        </Button>
      )
    );
  const extra = [files ? `${files} file${files === 1 ? "" : "s"} changed` : "", ...progress].filter(
    Boolean,
  );
  const line = summary && (choices.length > 0 || summary !== title) && (
    <span
      className={cn(
        "min-w-0 text-xs wrap-anywhere",
        stage !== "Needs you" && "text-fg-secondary",
        command && "font-mono whitespace-pre-wrap",
        !choices.length && (list ? "line-clamp-2 @3xl:line-clamp-1" : "line-clamp-3"),
      )}
      title={summary}
    >
      {summary}
    </span>
  );
  const focus =
    "min-w-0 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-1 focus-visible:after:ring-focus focus-visible:after:ring-inset";
  if (list)
    return (
      <article
        data-session-card=""
        className={cn(
          taskCardClass({ list: true }),
          "flex flex-wrap items-center gap-x-ds-3 gap-y-ds-1 px-ds-3 py-ds-2 text-ui @3xl:flex-nowrap",
        )}
      >
        <button
          type="button"
          {...trigger}
          className={cn(
            focus,
            "grid w-full flex-auto items-center gap-x-ds-4 gap-y-ds-1 after:rounded-ds-sm @3xl:w-auto @3xl:flex-1 @3xl:grid-cols-[minmax(11rem,28cqw)_minmax(0,1fr)]",
          )}
        >
          <span className="min-w-0 wrap-anywhere" title={provider}>
            <span className="text-fg-secondary">{heading} / </span>
            <span className="font-medium">{title}</span>
            {machine}
          </span>
          {line}
        </button>
        {extra.length > 0 && (
          <span className="pointer-events-none flex gap-ds-3 text-xs text-fg-secondary">
            {extra.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </span>
        )}
        {controls}
        <span className="pointer-events-none ml-auto text-right text-xs text-fg-secondary tabular-nums @3xl:ml-0 @3xl:min-w-16">
          {time}
        </span>
        {dismissButton}
      </article>
    );
  return (
    <article
      data-session-card=""
      className={cn(taskCardClass({ list: false }), "flex flex-col gap-ds-2 p-ds-3 text-ui")}
    >
      <button
        type="button"
        className={cn(focus, "flex flex-col gap-ds-2 after:rounded-ds-md")}
        {...trigger}
      >
        <span
          className={cn(
            "flex min-w-0 items-center text-xs text-fg-secondary",
            dismiss && "pr-ds-6",
          )}
        >
          <span className="flex min-w-0 gap-ds-2" title={heading + "\n" + provider}>
            <span className="min-w-0 truncate">{heading}</span>
            <span className="shrink-0">{provider}</span>
          </span>
        </span>
        {machine}
        <span className="line-clamp-2 font-medium wrap-anywhere" title={title}>
          {title}
        </span>
        {line}
      </button>
      {extra.length > 0 && (
        <span className="pointer-events-none flex flex-wrap gap-x-ds-3 text-xs text-fg-secondary">
          {extra.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-ds-2">
        {controls}
        <span className="pointer-events-none ml-auto text-xs text-fg-secondary tabular-nums">
          {time}
        </span>
      </div>
      {dismissButton}
    </article>
  );
}
