import { Check, Clock3, Undo2 } from "lucide-react";
import { useTaskDone } from "./use-task-done";
import { agentProviderName, type SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { formatDuration } from "@/agents/duration";
import { useElapsed } from "@/agents/use-elapsed";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { taskCardClass } from "@/team/task-card-class";
import { TaskOwner, TaskProject, TaskMachine, type TaskOrigin } from "./task-labels";
import type { WorkspaceImage } from "@/workspace/use-project-icons";
import type { Properties } from "./task-view";
import {
  groupForStage,
  currentBrief,
  taskCardSummary,
  taskTitle,
  unreadResult,
  taskProgress,
  type PersonalTask,
} from "./work";
import { quickCommand, quickResponses } from "./quick-responses";
import { QuickResponses } from "./task-responses";

function TurnTime({ since }: { since: string }) {
  const seconds = useElapsed(since, true);
  return (
    <time
      dateTime={since}
      data-task-clock=""
      className="inline-flex shrink-0 items-center gap-ds-1 tabular-nums"
    >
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
  showMachine,
  machineName,
  properties,
  showStatus,
  projectImage,
  now,
  canEdit,
  open,
  setDone,
  marked,
  review,
}: {
  task: PersonalTask;
  origin?: TaskOrigin | undefined;
  brief: SupervisorBrief | undefined;
  list: boolean;
  showMachine: boolean;
  machineName?: string;
  properties?: Properties;
  showStatus?: boolean;
  projectImage: WorkspaceImage | null;
  now: number;
  canEdit: boolean;
  open: () => void;
  /** Remembers Done on this device, for a machine that does not keep it on the chat. */
  setDone?: ((done: boolean) => void) | undefined;
  marked?: (done: boolean) => void;
  review: (() => void) | undefined;
}) {
  const { agent, stage, project } = task;
  const title = taskTitle(task, brief);
  const unread = task.stage === "Ready for review" && unreadResult(agent) && (
    <span
      role="img"
      aria-label="Unread result"
      title="Unread result"
      className="inline-block size-1.5 shrink-0 rounded-full bg-fg-primary"
    />
  );
  const owner = properties?.Agent !== false && <TaskOwner agent={agent} showAssignment />;
  const status = showStatus && (
    <span className="shrink-0 text-xs text-fg-secondary">{groupForStage[stage]}</span>
  );
  const showSummary = properties?.Summary !== false;
  const showAge = properties?.Age !== false;
  const done = useTaskDone(agent, setDone, marked);
  const back = stage === "Done";
  // Work in progress cannot be done; a new turn would bring it straight back.
  const dismiss = stage !== "Working" && done.available && canEdit;
  const dismissButton = dismiss && (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`${back ? "Move back to Needs you" : "Mark done"}: ${title}`}
      title={back ? "Move back to Needs you" : "Mark done"}
      className={cn(
        "mobile-hit-area text-fg-secondary opacity-0 group-hover/task:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        list ? "mobile-task-dismiss relative" : "absolute top-ds-2 right-ds-2",
      )}
      onClick={() => void done.set(!back)}
    >
      {back ? <Undo2 /> : <Check />}
    </Button>
  );
  const heading = origin?.project ?? project;
  const pending = agent.pending[0];
  const choices = pending && canEdit && !list ? quickResponses(pending) : [];
  const command = choices.length && pending?.kind === "approval" ? quickCommand(pending) : null;
  // A one-click answer must keep the complete command or original question in view.
  const summary =
    command ||
    (choices.length && pending?.kind === "questions"
      ? pending.questions[0]?.question
      : undefined) ||
    taskCardSummary(task, brief, canEdit);
  const progress = taskProgress(task);
  const files = currentBrief(agent, brief)?.files;
  const trigger = {
    onClick: review ?? open,
    "aria-haspopup": review ? ("dialog" as const) : undefined,
  };
  const provider = agent.providerLabel ?? agentProviderName(agent.provider);
  const projectPill = properties?.Project !== false && (
    <TaskProject name={heading} origin={origin} image={projectImage} />
  );
  const metadata = (projectPill || owner || status || showMachine) && (
    <span
      data-task-metadata=""
      className={cn(
        "flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary",
        // A narrow board column gives each label its own line rather than squeezing them to nothing.
        !list && "flex-wrap content-start gap-y-ds-1",
        !list && dismiss && "pr-ds-6",
      )}
      title={[heading, provider, origin?.label].filter(Boolean).join(" / ")}
    >
      {projectPill}
      {owner}
      {status}
      {showMachine &&
        (origin ? (
          <TaskMachine origin={origin} />
        ) : (
          <span className="truncate">{machineName}</span>
        ))}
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
  const line = (showSummary || choices.length > 0) &&
    summary &&
    (choices.length > 0 || summary !== title) && (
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
          "mobile-task-row flex items-center gap-ds-2 px-ds-3 py-ds-2 text-ui",
        )}
      >
        <button
          type="button"
          {...trigger}
          className={cn(
            focus,
            "grid flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-ds-3 gap-y-ds-1 after:rounded-ds-sm [&>[data-task-owner]]:col-start-1 [&>[data-task-owner]]:row-start-1",
            owner && "grid-cols-[min(30%,4*var(--ds-size-control-lg))_minmax(0,1fr)_auto]",
            owner && "@3xl:[--task-owner:calc(4*var(--ds-size-control-lg))]",
            showSummary && "@3xl:[--task-title:min(28%,8*var(--ds-size-control-lg))]",
            "@3xl:grid-cols-[var(--task-owner,)_var(--task-title,)_minmax(0,1fr)_fit-content(min(30%,8*var(--ds-size-control-lg)))_var(--task-age-width,var(--ds-size-control))]",
            !showAge && "@3xl:[--task-age-width:0px]",
          )}
        >
          {owner}
          <span
            data-task-title=""
            className="row-start-1 flex min-w-0 items-center gap-ds-2 font-semibold"
            title={title}
          >
            {status}
            {unread}
            <span className="truncate">{title}</span>
          </span>
          {showSummary && (
            <span
              data-task-summary=""
              className={cn(
                "row-start-2 truncate text-xs text-fg-secondary @3xl:col-auto @3xl:row-start-1",
                owner ? "col-start-2" : "col-start-1",
              )}
              title={summary}
            >
              {summary === title ? "" : summary}
            </span>
          )}
          <span
            data-task-details=""
            className={cn(
              "row-start-3 flex min-w-0 items-center gap-ds-1 empty:hidden @3xl:col-start-[-3] @3xl:row-start-1 @3xl:justify-end",
              owner ? "col-start-2" : "col-start-1",
            )}
          >
            {projectPill}
            {(origin || showMachine) && (
              <span
                className={
                  showMachine ? "truncate text-xs text-fg-secondary @3xl:order-first" : "sr-only"
                }
              >
                {origin?.label ?? machineName}
              </span>
            )}
          </span>
          {showAge && (
            <span
              data-task-age=""
              className="col-start-[-2] row-start-1 flex justify-end text-xs text-fg-secondary tabular-nums"
            >
              {time}
            </span>
          )}
        </button>
        {dismissButton || (
          // Rows without the button keep its place, or their columns would sit further right. The
          // phone gives the button 44px to tap, and the spacer the same. On a phone's narrow list
          // the button sits under the age, out of the row's line, so there the spacer is gone.
          <span
            aria-hidden
            className="mobile-row-spacer mobile-task-row-end size-(--ds-size-control-sm) shrink-0"
          />
        )}
      </article>
    );
  return (
    <article
      data-session-card=""
      data-task-board=""
      className={cn(taskCardClass({ list: false }), "flex flex-col gap-ds-2 p-ds-3 text-ui")}
    >
      <button
        type="button"
        className={cn(focus, "flex flex-col gap-ds-2 after:rounded-ds-md")}
        {...trigger}
      >
        {metadata}
        <span
          className={cn(
            "line-clamp-2 font-medium wrap-anywhere",
            !metadata && dismiss && "pr-ds-6",
          )}
          title={title}
        >
          {unread} {title}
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
      <div className="flex flex-wrap items-center gap-ds-2 empty:hidden">
        {controls}
        {showAge && (
          <span className="pointer-events-none ml-auto text-xs text-fg-secondary tabular-nums">
            {time}
          </span>
        )}
      </div>
      {dismissButton}
    </article>
  );
}
