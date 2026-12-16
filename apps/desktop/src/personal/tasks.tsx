import { useContext, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  CircleDashed,
  CircleHelp,
  List,
  MessageSquarePlus,
  Monitor,
  SquareKanban,
} from "lucide-react";
import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { AgentStartedContext, useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { AskTaskBot } from "@/team/ask-task-bot";
import { WorkScope } from "@/team/work-scope";
import { TeamHeader } from "@/team/parts";
import { manualBoardsEnabled } from "@/team/state";
import { TaskCard } from "./task-card";
import { usePref } from "./task-prefs";
import { WorkspaceFilter, ALL_WORKSPACES } from "./workspace-filter";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { earlierCount, personalTasks, stages, type Stage } from "./work";
import { TaskDialog } from "./task-dialog";
import {
  currentReview,
  orderedRows,
  toggleReview,
  reviewKey,
  type ReviewState,
} from "./task-review";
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
  "Ready for review": <Eye className="size-4 text-blue-600 dark:text-blue-400" />,
  Done: <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />,
};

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

const empty = {
  "Needs you": "You’re all caught up.",
  Working: "No active chats.",
  "Ready for review": "Nothing to review.",
  Done: "No finished chats.",
};

export function PersonalTasks(props: PersonalWorkspace & { machine: string }) {
  const openAgent = useContext(AgentStartedContext);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [asking, ask] = useState<{ sessionId: string; draft: string } | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const [collapsed, collapse] = useState<Partial<Record<Stage, boolean>>>({});
  const compact = useContext(CompactLayoutContext);
  const now = useMinuteClock();
  const all = personalTasks(useAgents(), props.workspace);
  const workspaces = [
    ...new Map(
      all.map(({ agent, project }) => [agent.projectId, { id: agent.projectId, name: project }]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const [filter, setFilter] = usePref(
    "concors.tasks.workspace." + props.machine,
    [ALL_WORKSPACES, ...workspaces.map((w) => w.id)],
    ALL_WORKSPACES,
  );
  const [view, setView] = usePref(
    "concors.tasks.view",
    ["board", "list"] as const,
    compact ? "list" : "board",
  );
  const list = view === "list";
  const rows =
    filter === ALL_WORKSPACES ? all : all.filter((row) => row.agent.projectId === filter);
  const briefs = useBriefs(rows);
  const waiting = rows.filter((task) => task.stage === "Needs you");
  const queue = orderedRows(waiting, review?.order);
  const current = currentReview(queue, review);
  if (current !== review) setReview(current);
  const botTask = rows.find((row) => row.agent.id === asking?.sessionId);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<SquareKanban className="size-4 text-muted-foreground" />}
        title="Tasks"
        selector={
          manualBoardsEnabled ? (
            <WorkScope page="tasks" />
          ) : (
            <>
              {props.machineName && (!compact || workspaces.length < 2) && (
                <span className="flex min-w-0 items-center gap-1.5 text-ui text-muted-foreground">
                  <Monitor className="size-3.5 shrink-0" />
                  <span className="max-w-48 truncate">{props.machineName}</span>
                </span>
              )}
              {workspaces.length > 1 && (
                <WorkspaceFilter workspaces={workspaces} filter={filter} onFilter={setFilter} />
              )}
            </>
          )
        }
      >
        <div
          role="group"
          aria-label="Personal task view"
          className="flex rounded-lg border bg-muted/50 p-0.5"
        >
          {(["board", "list"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-pressed={view === mode}
              onClick={() => setView(mode)}
              className={cn(
                "mobile-hit-area inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-ui font-medium transition-colors",
                view === mode ? "bg-card shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {mode === "list" ? (
                <>
                  <List className="size-3.5" />
                  List
                </>
              ) : (
                <>
                  <SquareKanban className="size-3.5" />
                  Board
                </>
              )}
            </button>
          ))}
        </div>
      </TeamHeader>
      {!rows.length ? (
        <StartChat {...props} />
      ) : (
        <div
          className={cn(
            "@container min-h-0 flex-1 overflow-auto p-4",
            list ? "space-y-4" : "flex gap-3",
          )}
        >
          {stages.map((stage) => {
            const tasks = rows.filter((t) => t.stage === stage);
            const earlier = earlierCount(tasks, now);
            const visible = earlier && !showEarlier ? tasks.slice(0, -earlier) : tasks;
            const folded = list && !!collapsed[stage];
            const heading = (
              <>
                {icons[stage]}
                {stage}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    stage === "Needs you" && tasks.length
                      ? "bg-amber-400/25 text-amber-900 dark:text-amber-200"
                      : "text-muted-foreground",
                  )}
                >
                  {tasks.length}
                </span>
              </>
            );
            return (
              <section
                key={stage}
                aria-label={stage}
                className={cn(!list && "flex min-w-[18rem] flex-1 flex-col")}
              >
                <h3 className="text-ui font-medium">
                  {list ? (
                    <button
                      type="button"
                      aria-expanded={!folded}
                      onClick={() => collapse({ ...collapsed, [stage]: !folded })}
                      className="flex min-h-10 w-full items-center gap-2 rounded-md bg-muted/60 px-3 hover:bg-muted max-sm:min-h-11"
                    >
                      {heading}
                      <ChevronDown
                        className={cn(
                          "size-3.5 text-muted-foreground transition-transform",
                          folded && "-rotate-90",
                        )}
                      />
                    </button>
                  ) : (
                    <span className="mb-2 flex min-h-7 items-center gap-2 px-1">{heading}</span>
                  )}
                </h3>
                {!folded && (
                  <div
                    className={
                      list ? "divide-y divide-border/60" : "min-h-0 space-y-2 overflow-y-auto p-0.5"
                    }
                  >
                    {!tasks.length && (
                      <p
                        className={cn(
                          "p-3 text-ui text-muted-foreground",
                          !list && "rounded-lg border border-dashed text-center",
                        )}
                      >
                        {empty[stage]}
                      </p>
                    )}
                    {visible.map((task) => (
                      <TaskCard
                        key={task.agent.id}
                        task={task}
                        brief={briefs?.get(task.agent.id)}
                        list={list}
                        now={now}
                        canEdit={props.canEdit}
                        ask={() => ask({ sessionId: task.agent.id, draft: "" })}
                        open={() => openAgent?.(task.agent.id)}
                        review={
                          !compact && stage === "Needs you"
                            ? () =>
                                setReview(
                                  toggleReview(
                                    review,
                                    waiting,
                                    reviewKey(task),
                                    waiting.map(reviewKey),
                                  ),
                                )
                            : undefined
                        }
                      />
                    ))}
                    {earlier > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={showEarlier}
                        className="w-full text-muted-foreground"
                        onClick={() => setShowEarlier(!showEarlier)}
                      >
                        {showEarlier ? "Show fewer" : `Earlier (${earlier})`}
                        <ChevronDown className={cn("size-3.5", showEarlier && "rotate-180")} />
                      </Button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {current && (
        <TaskDialog
          queue={queue}
          review={current}
          setReview={setReview}
          several={filter === ALL_WORKSPACES && workspaces.length > 1}
          briefs={briefs}
          now={now}
          canEdit={props.canEdit}
          ask={(sessionId, draft) => {
            setReview(null);
            ask({ sessionId, draft });
          }}
        />
      )}
      {botTask && asking && (
        <AskTaskBot
          key={botTask.agent.id}
          target={{ kind: "chat", projectId: botTask.agent.projectId, sessionId: botTask.agent.id }}
          title={botTask.title}
          card={{ dismiss: () => ask(null), draft: asking.draft }}
        />
      )}
    </div>
  );
}
