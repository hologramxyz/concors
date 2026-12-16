import { MachineIcon } from "@/machines/machine-icon";
import { Clock3 } from "lucide-react";
import { agentProviderName, type SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { formatDuration } from "@/agents/duration";
import { useElapsed } from "@/agents/use-elapsed";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { AskTaskBot } from "@/team/ask-task-bot";
import { currentBrief, taskProgress, taskSummary, type PersonalTask } from "./work";
import { quickCommand, quickResponses } from "./quick-responses";
import { QuickResponses } from "./task-responses";

function TurnTime({ since }: { since: string }) {
  const seconds = useElapsed(since, true);
  return (
    <time dateTime={since} className="inline-flex shrink-0 items-center gap-1 tabular-nums">
      <Clock3 className="size-3.5" />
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
  review,
  ask,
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
  review: (() => void) | undefined;
  ask: () => void;
}) {
  const { agent, stage, project, title } = task;
  const heading = origin?.project ?? project;
  const machine = origin && (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <MachineIcon local={origin.local} icon={origin.icon} className="size-3.5" />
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
  const actions =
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
          className="relative"
          variant="outline"
          size="xs"
          onClick={pending && review ? review : open}
        >
          {primary}
        </Button>
      )
    );
  const bot = (
    <AskTaskBot
      card={{ ask }}
      target={{ kind: "chat", projectId: agent.projectId, sessionId: agent.id }}
      title={title}
    />
  );
  const extra = [files && `${files} file${files === 1 ? "" : "s"} changed`, progress]
    .filter(Boolean)
    .join(" · ");
  const line = summary && (choices.length > 0 || summary !== title) && (
    <span
      className={cn(
        "min-w-0 text-xs wrap-anywhere",
        stage !== "Needs you" && "text-muted-foreground",
        !list && "rounded-md bg-muted/55 px-2.5 py-1.5",
        command && "font-mono whitespace-pre-wrap",
        !choices.length && (list ? "line-clamp-2 @3xl:line-clamp-1" : "line-clamp-3"),
      )}
      title={summary}
    >
      {summary}
    </span>
  );
  const focus =
    "min-w-0 text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
  if (list)
    return (
      <article
        data-session-card=""
        className="relative flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-ui hover:bg-muted/45 @3xl:flex-nowrap"
      >
        <button
          type="button"
          {...trigger}
          className={cn(
            focus,
            "grid w-full flex-auto items-center gap-x-4 gap-y-1 @3xl:w-auto @3xl:flex-1 @3xl:grid-cols-[minmax(11rem,28cqw)_minmax(0,1fr)]",
          )}
        >
          <span className="min-w-0 wrap-anywhere" title={provider}>
            <span className="text-muted-foreground">{heading} / </span>
            <span className="font-medium">{title}</span>
            {machine}
          </span>
          {line}
        </button>
        {extra && (
          <span className="pointer-events-none text-xs text-muted-foreground">{extra}</span>
        )}
        {actions}
        <div className="relative ml-auto empty:hidden">{bot}</div>
        <span className="pointer-events-none ml-auto text-right text-xs text-muted-foreground tabular-nums @3xl:ml-0 @3xl:min-w-16">
          {time}
        </span>
      </article>
    );
  return (
    <article
      data-session-card=""
      className="relative flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-ui transition-colors hover:border-foreground/30"
    >
      <button type="button" className={cn(focus, "flex flex-col gap-2")} {...trigger}>
        <span className="flex min-h-6 min-w-0 items-center pr-16 text-xs text-muted-foreground">
          <span className="truncate" title={project + " · " + provider}>
            {heading} · {provider}
          </span>
        </span>
        {machine}
        <span className="line-clamp-2 font-medium wrap-anywhere" title={title}>
          {title}
        </span>
        {line}
      </button>
      <div className="absolute top-2 right-2 empty:hidden">{bot}</div>
      {extra && <span className="pointer-events-none text-xs text-muted-foreground">{extra}</span>}
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        <span className="pointer-events-none ml-auto text-xs text-muted-foreground tabular-nums">
          {time}
        </span>
      </div>
    </article>
  );
}
