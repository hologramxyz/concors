import { MachineIcon } from "@/machines/machine-icon";
import { Archive, Clock3 } from "lucide-react";
import { agentProviderName, type SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { formatDuration } from "@/agents/duration";
import { ProviderIcon } from "@/agents/provider-icon";
import { useElapsed } from "@/agents/use-elapsed";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { BotAvatar } from "@/team/avatars";
import { taskCardClass } from "@/team/task-card-class";
import { ProjectImage } from "@/workspace/project-image";
import { projectImageProps, type WorkspaceImage } from "@/workspace/use-project-icons";
import { currentBrief, taskCardSummary, taskProgress, type PersonalTask } from "./work";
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

/** The session and its actions are sibling buttons. A quick answer never opens the chat. */
export function TaskCard({
  task,
  origin,
  brief,
  list,
  showProject,
  showMachine,
  projectImage,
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
  showProject: boolean;
  showMachine: boolean;
  projectImage: WorkspaceImage | null;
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
  const pending = agent.pending[0];
  const choices = pending && canEdit && !list ? quickResponses(pending) : [];
  const command = choices.length && pending?.kind === "approval" ? quickCommand(pending) : null;
  const summary = command || taskCardSummary(task, brief);
  const reviewCommand = list && pending ? quickCommand(pending) : null;
  const listSummary = reviewCommand ? `Review command: ${reviewCommand}` : summary;
  const progress = taskProgress(task);
  const files = currentBrief(agent, brief)?.files;
  const trigger = {
    onClick: review ?? open,
    "aria-haspopup": review ? ("dialog" as const) : undefined,
  };
  const provider = agent.providerLabel ?? agentProviderName(agent.provider);
  const metadata = (
    <span
      data-task-metadata=""
      className={cn(
        "flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary",
        !list && dismiss && "pr-ds-6",
      )}
      title={[heading, provider, origin?.label].filter(Boolean).join(" / ")}
    >
      <span className="truncate">{heading}</span>
      <span className="min-w-0 truncate">{provider}</span>
      {origin && (
        <span className="flex min-w-0 items-center gap-ds-1">
          <MachineIcon
            local={origin.local}
            icon={origin.icon}
            className="size-ds-icon-xs shrink-0"
          />
          <span className="truncate">{origin.label}</span>
        </span>
      )}
    </span>
  );
  const workingSince = stage === "Working" && agent.status === "working" && agent.turnStartedAt;
  const time = workingSince ? (
    <TurnTime since={workingSince} />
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
    ) : null;
  const extra = [files ? `${files} file${files === 1 ? "" : "s"} changed` : "", ...progress].filter(
    Boolean,
  );
  const line = summary && (choices.length > 0 || summary !== title) && (
    <span
      className={cn(
        "min-w-0 text-xs wrap-anywhere",
        stage !== "Needs you" && "text-fg-secondary",
        command && "font-mono whitespace-pre-wrap",
        !choices.length && "line-clamp-2",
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
          "flex items-center gap-ds-2 px-ds-3 py-ds-2 text-ui",
        )}
      >
        <button
          type="button"
          {...trigger}
          className={cn(
            focus,
            "grid flex-1 grid-cols-[min(30%,4*var(--ds-size-control-lg))_minmax(0,1fr)_auto] items-center gap-x-ds-3 gap-y-ds-1 after:rounded-ds-sm",
            stage === "Working" && "[--task-age-width:calc(2*var(--ds-size-control-lg))]",
            showProject
              ? "@3xl:grid-cols-[calc(4*var(--ds-size-control-lg))_min(28%,8*var(--ds-size-control-lg))_minmax(0,1fr)_fit-content(min(20%,5*var(--ds-size-control-lg)))_var(--task-age-width,var(--ds-size-control))]"
              : "@3xl:grid-cols-[calc(4*var(--ds-size-control-lg))_min(28%,8*var(--ds-size-control-lg))_minmax(0,1fr)_var(--task-age-width,var(--ds-size-control))]",
          )}
        >
          <span
            data-task-owner=""
            className="col-start-1 row-start-1 flex min-w-0 items-center gap-ds-2"
          >
            <span className="flex shrink-0">
              {agent.personalBot ? (
                <BotAvatar name={agent.personalBot.name} size={16} />
              ) : (
                <ProviderIcon provider={agent.provider} />
              )}
            </span>
            <span className="truncate" title={agent.personalBot?.name ?? provider}>
              {agent.personalBot?.name ?? provider}
            </span>
          </span>
          <span
            data-task-title=""
            className="col-start-2 row-start-1 truncate font-semibold"
            title={title}
          >
            {title}
          </span>
          <span
            data-task-summary=""
            className="col-start-2 row-start-2 truncate text-xs text-fg-secondary empty:hidden @3xl:col-start-3 @3xl:row-start-1"
            title={listSummary}
          >
            {listSummary === title ? "" : listSummary}
          </span>
          {showProject && (
            <span className="col-start-2 row-start-3 flex min-w-0 items-center gap-ds-1 @3xl:col-start-4 @3xl:row-start-1 @3xl:justify-end">
              <Badge
                data-task-project=""
                variant="outline"
                className="max-w-full min-w-0 shrink"
                title={origin ? `${heading} / ${origin.label}` : heading}
              >
                <ProjectImage
                  key={projectImage?.source ?? "fallback"}
                  {...projectImageProps(projectImage, heading)}
                  size={16}
                />
                <span className="truncate">{heading}</span>
              </Badge>
              {origin && (
                <span
                  className={
                    showMachine ? "truncate text-xs text-fg-secondary @3xl:order-first" : "sr-only"
                  }
                >
                  {origin.label}
                </span>
              )}
            </span>
          )}
          <span
            className={cn(
              "col-start-3 row-start-1 text-right text-xs text-fg-secondary tabular-nums",
              showProject ? "@3xl:col-start-5" : "@3xl:col-start-4",
            )}
          >
            {time}
          </span>
        </button>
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
        {metadata}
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
