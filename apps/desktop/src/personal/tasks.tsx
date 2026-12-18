import { MachineScope } from "@/machines/fleet";
import { useFleet, resourceKey, type Source } from "@/machines/fleet-context";
import type { PersonalTask } from "./work";
import { useContext, useState, useEffect } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  CircleDashed,
  CircleHelp,
  List,
  MessageSquarePlus,
  SquareKanban,
} from "lucide-react";
import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { AgentStartedContext, useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { TeamHeader } from "@/team/parts";
import { useTeam } from "@/team/state";
import { TaskCard } from "./task-card";
import { usePref } from "./task-prefs";
import { WorkspaceFilter, ALL_WORKSPACES } from "./workspace-filter";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { inactiveReminder, earlierCount, personalTasks, stages, type Stage } from "./work";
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
          {workspace.projects.length ? "Start a chat" : "Open a project"}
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

function FirstTask({ workspace, onStartChat }: PersonalWorkspace) {
  const hasProject = !!workspace?.projects.length;
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div className="m-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
        <div className="rounded-xl bg-muted p-3">
          <SquareKanban aria-hidden="true" className="size-6" />
        </div>
        <h3 className="text-lg font-semibold">Your first task starts with a chat</h3>
        <p className="text-ui leading-relaxed text-muted-foreground">
          {hasProject ? "Message an agent" : "Start a project and message an agent"} to create a
          task here automatically. Open the task to follow progress, answer questions, and review
          the result.
        </p>
        <Button onClick={onStartChat}>{hasProject ? "Start a chat" : "Start a project"}</Button>
      </div>
    </div>
  );
}

type BriefMap = ReturnType<typeof useBriefs>;

// One batched subscription per daemon, even when cards from many machines interleave.
function Briefs({
  rows,
  machine,
  record,
}: {
  rows: PersonalTask[];
  machine: string;
  record: React.Dispatch<React.SetStateAction<Map<string, BriefMap>>>;
}) {
  const briefs = useBriefs(rows);
  useEffect(() => {
    record((old) => new Map(old).set(machine, briefs));
    return () =>
      record((old) => {
        const next = new Map(old);
        next.delete(machine);
        return next;
      });
  }, [machine, briefs, record]);
  return null;
}

export function PersonalTasks(props: PersonalWorkspace & { machine: string }) {
  const openAgent = useContext(AgentStartedContext);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ result: "sent" | "queued"; title: string } | null>(null);
  useEffect(() => {
    if (!receipt) return;
    const timer = setTimeout(() => setReceipt(null), 5000);
    return () => clearTimeout(timer);
  }, [receipt]);
  const [showInactive, setShowInactive] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [collapsed, collapse] = useState<Partial<Record<Stage, boolean>>>({});
  const compact = useContext(CompactLayoutContext);
  const now = useMinuteClock();
  const fleet = useFleet();
  const { user } = useTeam();
  const agents = useAgents();
  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  const multiple = sources.length > 1;
  const all = sources
    .flatMap((source) => {
      const machine = source?.host.machineId ?? props.machine;
      return personalTasks(
        source?.agents ?? agents,
        source ? source.connection.workspace : props.workspace,
      ).map((task) => ({
        ...task,
        source,
        machine,
        key: resourceKey(machine, task.agent.id),
        projectKey: resourceKey(machine, task.agent.projectId),
        origin:
          multiple && source
            ? {
                label: source.host.label,
                icon: source.icon,
                local: machine === "local",
                project: task.project,
              }
            : undefined,
        project: multiple && source ? task.project + " · " + source.host.label : task.project,
      }));
    })
    .sort((a, b) => b.agent.updatedAt.localeCompare(a.agent.updatedAt));
  const workspaces = [
    ...new Map(all.map((t) => [t.projectKey, { id: t.projectKey, name: t.project }])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const [filter, setFilter] = usePref(
    "concors.tasks.project." + (user ?? "offline"),
    [ALL_WORKSPACES, ...workspaces.map((w) => w.id)],
    ALL_WORKSPACES,
  );
  const [view, setView] = usePref(
    "concors.tasks.view",
    ["board", "list"] as const,
    compact ? "list" : "board",
  );
  const list = view === "list";
  const [seen, setSeen] = usePref(
    "concors.tasks.seen." + (user ?? "offline"),
    ["new", "seen"] as const,
    "new",
  );
  useEffect(() => {
    if (all.length && seen === "new") setSeen("seen");
  }, [all.length, seen, setSeen]);
  const rows = filter === ALL_WORKSPACES ? all : all.filter((row) => row.projectKey === filter);
  const [briefs, record] = useState(new Map<string, BriefMap>());
  const waiting = rows.filter(
    (task) =>
      task.stage === "Needs you" &&
      (showInactive || !inactiveReminder(task, now) || review?.key === reviewKey(task)),
  );
  const queue = orderedRows(waiting, review?.order);
  const current = currentReview(queue, review);
  if (current !== review) setReview(current);
  const active = current && queue.find((row) => reviewKey(row) === current.key);
  const inspected = rows.find((row) => row.key === detail);
  const open = (task: (typeof rows)[number]) => {
    if (fleet && task.source && task.machine !== fleet.focused)
      fleet.visit(task.source.host, { kind: "agent", id: task.agent.id });
    else openAgent?.(task.agent.id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {sources.map((source) => {
        const machine = source?.host.machineId ?? props.machine;
        return (
          <MachineScope source={source} key={machine}>
            <Briefs
              rows={rows.filter((row) => row.machine === machine)}
              machine={machine}
              record={record}
            />
          </MachineScope>
        );
      })}
      <TeamHeader icon={<SquareKanban className="size-4 text-muted-foreground" />} title="Tasks">
        {workspaces.length > 1 && (
          <WorkspaceFilter workspaces={workspaces} filter={filter} onFilter={setFilter} />
        )}
        <div
          role="group"
          aria-label="Personal task view"
          className="flex rounded-lg border bg-muted/50 p-0.5"
        >
          {(["board", "list"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-label={mode === "list" ? "List" : "Board"}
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
                  <span className="max-sm:sr-only">List</span>
                </>
              ) : (
                <>
                  <SquareKanban className="size-3.5" />
                  <span className="max-sm:sr-only">Board</span>
                </>
              )}
            </button>
          ))}
        </div>
      </TeamHeader>
      <div
        role="status"
        aria-atomic="true"
        className="pointer-events-none fixed top-14 left-1/2 z-50 max-w-[90vw] -translate-x-1/2"
      >
        {receipt && (
          <div className="flex items-center gap-2 rounded-lg border bg-popover px-4 py-3 text-ui text-popover-foreground shadow-md motion-safe:animate-in motion-safe:fade-in-0">
            <CheckCircle2
              aria-hidden="true"
              className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            />
            <span className="shrink-0 font-medium">
              {receipt.result === "queued" ? "Message queued" : "Message sent"}
            </span>
            <span className="max-w-48 truncate text-muted-foreground">{receipt.title}</span>
          </div>
        )}
      </div>
      {!all.length && seen === "new" && props.workspace && props.canEdit ? (
        <FirstTask {...props} />
      ) : !rows.length ? (
        <StartChat {...props} />
      ) : (
        <div
          className={cn(
            "@container min-h-0 flex-1 overflow-auto p-4 sm:pb-12",
            list ? "space-y-4" : "flex gap-3",
          )}
        >
          {stages.map((stage) => {
            const tasks = rows.filter((t) => t.stage === stage);
            const reminders = stage === "Needs you";
            const earlier = reminders
              ? tasks.filter((t) => inactiveReminder(t, now)).length
              : earlierCount(tasks, now);
            const [showEarlier, setShowEarlier] = reminders
              ? ([showInactive, setShowInactive] as const)
              : ([showDone, setShowDone] as const);
            const visible = reminders
              ? waiting
              : earlier && !showEarlier
                ? tasks.slice(0, -earlier)
                : tasks;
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
                  {reminders ? waiting.length : tasks.length}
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
                      <MachineScope source={task.source} key={task.key}>
                        <TaskCard
                          task={task}
                          origin={task.origin}
                          brief={briefs.get(task.machine)?.get(task.agent.id)}
                          list={list}
                          now={now}
                          canEdit={task.source?.canEdit ?? props.canEdit}
                          open={() => open(task)}
                          review={
                            !task.source?.indexed && stage === "Needs you"
                              ? () =>
                                  setReview(
                                    toggleReview(
                                      review,
                                      waiting,
                                      reviewKey(task),
                                      waiting.map(reviewKey),
                                    ),
                                  )
                              : task.source?.indexed
                                ? undefined
                                : () => setDetail(task.key)
                          }
                        />
                      </MachineScope>
                    ))}
                    {earlier > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={showEarlier}
                        className="w-full text-muted-foreground"
                        onClick={() => setShowEarlier(!showEarlier)}
                      >
                        {showEarlier
                          ? "Show fewer"
                          : reminders
                            ? `Inactive for 7+ days (${earlier})`
                            : `Earlier (${earlier})`}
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
      {current && active && (
        <TaskDialog
          active={active}
          onDelivered={(result) => setReceipt({ result, title: active.title })}
          keys={queue.map(reviewKey)}
          review={current}
          setReview={setReview}
          several={multiple || (filter === ALL_WORKSPACES && workspaces.length > 1)}
          briefs={briefs.get(active.machine)}
          now={now}
          canEdit={active.source?.canEdit ?? props.canEdit}
          open={() => open(active)}
        />
      )}
      {inspected && (
        <TaskDialog
          key={inspected.key}
          active={inspected}
          onDelivered={(result) => setReceipt({ result, title: inspected.title })}
          keys={[inspected.key]}
          review={{ key: inspected.key, following: [] }}
          setReview={() => setDetail(null)}
          several
          briefs={briefs.get(inspected.machine)}
          now={now}
          canEdit={inspected.source?.canEdit ?? props.canEdit}
          open={() => open(inspected)}
        />
      )}
    </div>
  );
}
