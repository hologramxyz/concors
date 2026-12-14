import { useContext, useState } from "react";
import {
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  List,
  MessageSquarePlus,
  Monitor,
  SquareKanban,
} from "lucide-react";
import { agentProviderName, type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { WorkScope } from "@/team/work-scope";
import { TeamHeader } from "@/team/parts";
import { manualBoardsEnabled } from "@/team/state";
import { formatDuration } from "@/agents/duration";
import { useElapsed } from "@/agents/use-elapsed";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { personalTasks, stages, taskProgress, taskSummary, type PersonalTask } from "./work";
import { TaskDialog } from "./task-dialog";
import { useBriefs } from "./use-briefs";

export interface PersonalWorkspace {
  workspace: WorkspaceSnapshot | null;
  machineName?: string | undefined;
  canEdit: boolean;
  onStartChat: () => void;
}

const icons = {
  "Needs you": <CircleHelp className="size-4 text-amber-600 dark:text-amber-400" />,
  Working: <CircleDashed className="size-4 text-muted-foreground" />,
  Done: <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />,
};

function TurnTime({ since }: { since: string }) {
  const seconds = useElapsed(since, true);
  return (
    <time dateTime={since} className="shrink-0 tabular-nums">
      Working for {formatDuration(seconds)}
    </time>
  );
}

function nextStep({ agent, stage }: PersonalTask) {
  if (stage !== "Needs you") return null;
  if (agent.pending[0]?.kind === "approval") return "Review request";
  if (agent.status === "failed") return "Check error";
  if (agent.queuePaused && agent.queue?.length) return "Review queue";
  if (agent.status === "interrupted") return "Continue chat";
  return "Answer";
}

export function StartChat({ workspace, canEdit, onStartChat }: PersonalWorkspace) {
  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="rounded-xl bg-muted p-3">
        <MessageSquarePlus className="size-6" />
      </div>
      <h3 className="text-lg font-semibold">
        {workspace ? "Start with a chat" : "Connect a machine to see your work"}
      </h3>
      <p className="text-ui leading-relaxed text-muted-foreground">
        Your agent chats appear here automatically. When an agent needs a decision, open its task to
        reply. Only you can see this list.
      </p>
      {workspace && (
        <Button disabled={!canEdit} onClick={onStartChat}>
          {workspace.projects.length ? "Start a chat" : "Open a workspace"}
        </Button>
      )}
    </div>
  );
}

export function PersonalTasks(props: PersonalWorkspace) {
  const [selected, setSelected] = useState<string | null>(null);
  const compact = useContext(CompactLayoutContext);
  const [list, setList] = useState(compact);
  const now = useMinuteClock();
  const rows = personalTasks(useAgents(), props.workspace);
  const briefs = useBriefs(rows);
  const active = rows.find((row) => row.agent.id === selected);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<SquareKanban className="size-4 text-muted-foreground" />}
        title="Tasks"
        selector={
          manualBoardsEnabled ? (
            <WorkScope page="tasks" />
          ) : (
            props.machineName && (
              <span className="flex min-w-0 items-center gap-1.5 text-ui text-muted-foreground">
                <Monitor className="size-3.5 shrink-0" />
                <span className="truncate">{props.machineName}</span>
              </span>
            )
          )
        }
      >
        <div
          role="group"
          aria-label="Personal task view"
          className="flex rounded-lg bg-muted p-0.5"
        >
          {[false, true].map((isList) => (
            <Button
              key={String(isList)}
              size="sm"
              variant="ghost"
              aria-pressed={list === isList}
              onClick={() => setList(isList)}
              className={cn(
                "h-7 px-2",
                list === isList ? "bg-card shadow-xs" : "text-muted-foreground",
              )}
            >
              {isList ? (
                <>
                  <List />
                  List
                </>
              ) : (
                <>
                  <SquareKanban />
                  Board
                </>
              )}
            </Button>
          ))}
        </div>
      </TeamHeader>
      {!rows.length ? (
        <StartChat {...props} />
      ) : (
        <div className={cn("min-h-0 flex-1 overflow-auto p-4", list ? "space-y-5" : "flex gap-4")}>
          {stages.map((stage) => {
            const tasks = rows.filter((t) => t.stage === stage);
            if (list && !tasks.length) return null;
            return (
              <section
                key={stage}
                aria-label={stage}
                className={cn(!list && "flex min-w-64 flex-1 flex-col")}
              >
                <h3 className="mb-3 flex items-center gap-2 px-1 text-ui font-medium">
                  {icons[stage]}
                  {stage}
                  <span className="text-xs text-muted-foreground tabular-nums">{tasks.length}</span>
                </h3>
                <div
                  className={
                    list ? "divide-y rounded-xl border" : "min-h-0 space-y-2 overflow-y-auto p-0.5"
                  }
                >
                  {!tasks.length && (
                    <p className="rounded-xl border border-dashed p-4 text-center text-ui text-muted-foreground">
                      {stage === "Needs you"
                        ? "You’re all caught up."
                        : stage === "Working"
                          ? "No active chats."
                          : "Finished chats will appear here."}
                    </p>
                  )}
                  {tasks.map((task) => {
                    const { agent, project, title } = task;
                    const summary = taskSummary(agent, briefs?.get(agent.id));
                    const action = nextStep(task);
                    const progress = taskProgress(task);
                    return (
                      <button
                        type="button"
                        key={agent.id}
                        onClick={() => setSelected(agent.id)}
                        className={cn(
                          "flex w-full flex-col gap-2 p-3 text-left text-ui hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                          list
                            ? "first:rounded-t-xl last:rounded-b-xl"
                            : "rounded-xl border bg-card shadow-xs",
                        )}
                      >
                        <span className="flex w-full items-center gap-2 text-xs text-muted-foreground">
                          <span className="min-w-0 flex-1 truncate">
                            {project} · {agent.providerLabel ?? agentProviderName(agent.provider)}
                          </span>
                          {stage === "Working" &&
                          agent.status === "working" &&
                          agent.turnStartedAt ? (
                            <TurnTime since={agent.turnStartedAt} />
                          ) : (
                            <time dateTime={agent.updatedAt}>{shortAge(agent.updatedAt, now)}</time>
                          )}
                        </span>
                        <span className="line-clamp-2 font-medium wrap-anywhere">{title}</span>
                        {summary && summary !== title && (
                          <span
                            className={cn(
                              "wrap-anywhere text-muted-foreground",
                              list ? "line-clamp-1" : "line-clamp-3",
                            )}
                          >
                            {summary}
                          </span>
                        )}
                        {progress && (
                          <span className="text-xs text-muted-foreground">{progress}</span>
                        )}
                        {action && (
                          <span className="self-start rounded-md bg-muted px-2 py-1 text-xs font-medium">
                            {action}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {active && (
        <TaskDialog task={active} canEdit={props.canEdit} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
