import { MachineIcon } from "@/machines/machine-icon";
import { Clock3 } from "lucide-react";
import type { ReactNode } from "react";
import { agentProviderName, type AgentInfo, type SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { formatDuration } from "@/agents/duration";
import { useElapsed } from "@/agents/use-elapsed";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { BotAttention } from "@/team/bot-attention";
import { useAskingBot } from "./asking-bot";
import { AskTaskBot } from "@/team/ask-task-bot";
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

/** Its attention pill is in the colour of the bot whose work it is. */
function AskedBy({ agent, children }: { agent: AgentInfo; children: ReactNode }) {
  return <BotAttention name={useAskingBot(agent)}>{children}</BotAttention>;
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
          // The agent's next step: the attention pill while it needs the person.
          className={cn(
            "relative",
            stage === "Needs you" && "bg-attention text-on-attention hover:bg-attention",
          )}
          variant="outline"
          size="sm"
          onClick={pending && review ? review : open}
        >
          {primary}
        </Button>
      )
    );
  const actions =
    stage === "Needs you" && controls ? <AskedBy agent={agent}>{controls}</AskedBy> : controls;
  const bot = (
    <AskTaskBot
      card={{ ask }}
      target={{ kind: "chat", projectId: agent.projectId, sessionId: agent.id }}
      title={title}
    />
  );
  const extra = [files ? `${files} file${files === 1 ? "" : "s"} changed` : "", ...progress].filter(
    Boolean,
  );
  const line = summary && (choices.length > 0 || summary !== title) && (
    <span
      className={cn(
        "min-w-0 text-xs wrap-anywhere",
        stage !== "Needs you" && "text-fg-secondary",
        !list && "rounded-ds-md bg-fill-control px-ds-2 py-ds-2",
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
        {actions}
        <div className="relative ml-auto empty:hidden">{bot}</div>
        <span className="pointer-events-none ml-auto text-right text-xs text-fg-secondary tabular-nums @3xl:ml-0 @3xl:min-w-16">
          {time}
        </span>
      </article>
    );
  return (
    <article
      data-session-card=""
      className={cn(taskCardClass({ list: false }), "flex flex-col gap-ds-2 p-ds-3 text-ui")}
    >
      <button
        type="button"
        className={cn(focus, "flex flex-col gap-ds-2 after:rounded-ds-lg")}
        {...trigger}
      >
        <span className="flex min-h-ds-6 min-w-0 items-center pr-16 text-xs text-fg-secondary">
          <span className="flex min-w-0 gap-ds-3" title={heading + "\n" + provider}>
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
      <div className="absolute top-ds-2 right-ds-2 empty:hidden">{bot}</div>
      {extra.length > 0 && (
        <span className="pointer-events-none flex flex-wrap gap-x-ds-3 text-xs text-fg-secondary">
          {extra.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-ds-2">
        {actions}
        <span className="pointer-events-none ml-auto text-xs text-fg-secondary tabular-nums">
          {time}
        </span>
      </div>
    </article>
  );
}
