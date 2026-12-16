import { useContext, useState, type ReactNode } from "react";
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
import { EmptyState } from "@/components/ui/empty-state";
import { useAgents } from "@/agents/context";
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
import { TaskDialog, type Selection } from "./task-dialog";
import { useBriefs } from "./use-briefs";
import { Collapse } from "@/components/ui/collapse";

export interface PersonalWorkspace {
  workspace: WorkspaceSnapshot | null;
  machineName?: string | undefined;
  canEdit: boolean;
  onStartChat: () => void;
}

const icons = {
  "Needs you": <CircleHelp className="size-ds-icon-sm text-status-warning-mark" />,
  Working: <CircleDashed className="size-ds-icon-sm text-fg-secondary" />,
  "Ready for review": <Eye className="size-ds-icon-sm text-status-info-mark" />,
  Done: <CheckCircle2 className="size-ds-icon-sm text-status-success-mark" />,
};

export function StartChat({ workspace, canEdit, onStartChat }: PersonalWorkspace) {
  return (
    <EmptyState
      icon={<MessageSquarePlus />}
      title={workspace ? "Start with a chat" : "Connect a machine to see your work"}
      description="Your agent chats show up here."
      action={
        workspace && (
          <Button size="lg" disabled={!canEdit} onClick={onStartChat}>
            {workspace.projects.length ? "Start a chat" : "Open a workspace"}
          </Button>
        )
      }
    />
  );
}

const empty = {
  "Needs you": "You’re all caught up.",
  Working: "No active chats.",
  "Ready for review": "Nothing to review.",
  Done: "No finished chats.",
};

export function PersonalTasks(props: PersonalWorkspace & { machine: string }) {
  const [selected, select] = useState<Selection | null>(null);
  const [asking, ask] = useState<string | null>(null);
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
  const active = rows.find((row) => row.agent.id === selected?.sessionId);
  const botTask = rows.find((row) => row.agent.id === asking);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<SquareKanban className="size-ds-icon-sm text-fg-secondary" />}
        title="Tasks"
        selector={
          manualBoardsEnabled ? (
            <WorkScope page="tasks" />
          ) : (
            <>
              {props.machineName && (!compact || workspaces.length < 2) && (
                <span className="flex min-w-0 items-center gap-ds-2 text-ui text-fg-secondary">
                  <Monitor className="size-ds-icon-sm shrink-0" />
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
          className="flex rounded-ds-md bg-(--ds-segmented-track) p-0.5"
        >
          {(["board", "list"] as const).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant="ghost"
              aria-pressed={view === mode}
              onClick={() => setView(mode)}
              className={cn(
                "mobile-hit-area",
                view === mode
                  ? "bg-(--ds-segmented-thumb) text-(--ds-segmented-thumb-ink) hover:bg-(--ds-segmented-thumb)"
                  : "text-fg-secondary hover:text-fg-primary",
              )}
            >
              {mode === "list" ? (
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
        // Full width inside the page gutters, as the team board; columns sit the board gap apart.
        <div
          className={cn(
            "@container min-h-0 flex-1 overflow-auto px-ds-gutter py-ds-group",
            list ? "space-y-ds-group" : "flex gap-ds-board-gap",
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
                <span className="truncate">{stage}</span>
                <span
                  className={cn(
                    "tabular-nums",
                    // Yellow only for attention: the Needs-you count when something waits.
                    stage === "Needs you" && tasks.length
                      ? "inline-flex h-[18px] shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention"
                      : "font-normal text-fg-secondary",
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
                className={cn(!list && "flex min-w-ds-board-column flex-1 flex-col")}
              >
                <h3 className="text-ui font-medium">
                  {list ? (
                    <button
                      type="button"
                      aria-expanded={!folded}
                      onClick={() => collapse({ ...collapsed, [stage]: !folded })}
                      className="flex h-(--ds-size-control-lg) w-full items-center gap-ds-2 rounded-ds-md bg-fill-control px-ds-3 outline-none hover:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus pointer-coarse:h-(--ds-size-touch)"
                    >
                      {heading}
                      <ChevronDown
                        className={cn(
                          "size-ds-icon-sm text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
                          folded && "-rotate-90",
                        )}
                      />
                    </button>
                  ) : (
                    <span className="mb-ds-1 flex h-[32px] shrink-0 items-center gap-ds-2 px-ds-2">
                      {heading}
                    </span>
                  )}
                </h3>
                <Fold list={list} open={!folded}>
                  <div
                    className={
                      list
                        ? "space-y-px pt-ds-1"
                        : "min-h-0 space-y-ds-2 overflow-y-auto px-px pb-ds-3"
                    }
                  >
                    {!tasks.length && (
                      <p className="px-ds-2 py-ds-2 text-xs text-fg-secondary">{empty[stage]}</p>
                    )}
                    {visible.map((task) => (
                      <TaskCard
                        key={task.agent.id}
                        task={task}
                        brief={briefs?.get(task.agent.id)}
                        list={list}
                        now={now}
                        canEdit={props.canEdit}
                        ask={() => ask(task.agent.id)}
                        open={() => {
                          const pending = task.agent.pending[0];
                          select({
                            sessionId: task.agent.id,
                            ...(pending && { pendingId: pending.id }),
                          });
                        }}
                      />
                    ))}
                    {earlier > 0 && (
                      <Button
                        variant="ghost"
                        size="md"
                        aria-expanded={showEarlier}
                        className={cn(
                          "text-fg-secondary",
                          compact ? "w-full" : "w-fit justify-self-start",
                        )}
                        onClick={() => setShowEarlier(!showEarlier)}
                      >
                        {showEarlier ? "Show fewer" : `Earlier (${earlier})`}
                        <ChevronDown
                          className={cn("size-ds-icon-sm", showEarlier && "rotate-180")}
                        />
                      </Button>
                    )}
                  </div>
                </Fold>
              </section>
            );
          })}
        </div>
      )}
      {active && selected && (
        <TaskDialog
          task={active}
          rows={rows}
          selection={selected}
          select={select}
          canEdit={props.canEdit}
          onClose={() => select(null)}
        />
      )}
      {botTask && (
        <AskTaskBot
          key={botTask.agent.id}
          target={{ kind: "chat", projectId: botTask.agent.projectId, sessionId: botTask.agent.id }}
          title={botTask.title}
          card={{ dismiss: () => ask(null) }}
        />
      )}
    </div>
  );
}

/** A group of the list folds; a board's column is always open and scrolls by itself. */
function Fold({ list, open, children }: { list: boolean; open: boolean; children: ReactNode }) {
  return list ? <Collapse open={open}>{children}</Collapse> : children;
}
