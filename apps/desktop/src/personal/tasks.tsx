import { deletionKey, usePendingDeletions } from "@/agents/pending-deletions";
import { MachineScope } from "@/machines/fleet";
import { useFleet, resourceKey, type Source } from "@/machines/fleet-context";
import type { PersonalTask } from "./work";
import { useContext, useState, useEffect, type ReactNode } from "react";
import {
  ArchiveRestore,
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
import { EmptyState } from "@/components/ui/empty-state";
import { AgentStartedContext, useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { TeamHeader } from "@/team/parts";
import { useTeam } from "@/team/state";
import { TaskCard } from "./task-card";
import { DevinTaskCard } from "./devin-task-card";
import { devinDoneInView, useDevinTasks } from "./devin-tasks";
import { usePref, readPref, writePref } from "./task-prefs";
import { activityKey, changeDismissal, readDismissals } from "./dismissed-tasks";
import { Toast } from "@/components/ui/toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useInventory } from "@/pull-requests/inventory";
import { TaskFilterMenu } from "./task-filter-menu";
import { ALL_TASKS, filterOptions, matchesFilter, taskRepositories } from "./task-filter";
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
import { Collapse } from "@/components/ui/collapse";
import { useWorkspaceImages } from "@/workspace/use-project-icons";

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
      title={workspace ? "Start with a chat" : "No machine connected"}
      description={
        workspace ? "Your agent chats show up here." : "Connect a machine to see your work."
      }
      action={
        workspace && (
          <Button size="xl" disabled={!canEdit} onClick={onStartChat}>
            {workspace.projects.length ? "Start a chat" : "Open a project"}
          </Button>
        )
      }
    />
  );
}

const empty = {
  "Needs you": "All caught up",
  Working: "No active chats",
  "Ready for review": "Nothing to review",
  Done: "No finished chats",
};

function FirstTask({ workspace, onStartChat }: PersonalWorkspace) {
  const hasProject = !!workspace?.projects.length;
  return (
    <EmptyState
      icon={<SquareKanban />}
      title="Your first task starts with a chat"
      description={
        hasProject
          ? "Message an agent to track its progress here."
          : "Start a project and message an agent to track its work here."
      }
      action={
        <Button size="xl" onClick={onStartChat}>
          {hasProject ? "Start a chat" : "Start a project"}
        </Button>
      }
    />
  );
}

interface TaskPreviews {
  briefs: ReturnType<typeof useBriefs>;
  projectImage: ReturnType<typeof useWorkspaceImages>;
}

// One set of subscriptions per daemon, even when cards from many machines interleave.
function Previews({
  rows,
  machine,
  workspace,
  record,
}: {
  rows: PersonalTask[];
  machine: string;
  workspace: WorkspaceSnapshot | null;
  record: React.Dispatch<React.SetStateAction<Map<string, TaskPreviews>>>;
}) {
  const briefs = useBriefs(rows);
  const projectImage = useWorkspaceImages(workspace);
  useEffect(() => {
    record((old) => new Map(old).set(machine, { briefs, projectImage }));
    return () =>
      record((old) => {
        const next = new Map(old);
        next.delete(machine);
        return next;
      });
  }, [machine, briefs, projectImage, record]);
  return null;
}

export function PersonalTasks(props: PersonalWorkspace & { machine: string }) {
  const { user } = useTeam();
  return <TaskBoard key={user ?? "offline"} {...props} />;
}

function TaskBoard(props: PersonalWorkspace & { machine: string }) {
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
  const pendingDeletes = usePendingDeletions();
  const { tasks: sessions, blocked } = useDevinTasks(now);
  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  const multiple = sources.length > 1;
  // Which repositories each project has, as the Pull requests page knows them.
  const { projects: listed } = useInventory(props.workspace);
  const listings = new Map(
    listed.map(({ source, project, listing }) => [
      resourceKey(source?.host.machineId ?? props.machine, project.id),
      listing,
    ]),
  );
  const all = sources
    .flatMap((source) => {
      const machine = source?.host.machineId ?? props.machine;
      const workspace = source ? source.connection.workspace : props.workspace;
      return personalTasks(source?.agents ?? agents, workspace)
        .filter(
          (task) =>
            !pendingDeletes.has(deletionKey(workspace?.machineId ?? machine, task.agent.id)),
        )
        .map((task) => ({
          ...task,
          source,
          machine,
          key: resourceKey(machine, task.agent.id),
          projectKey: resourceKey(machine, task.agent.projectId),
          repositories: taskRepositories(
            task.agent.directory,
            listings.get(resourceKey(machine, task.agent.projectId)),
          ),
          origin:
            multiple && source
              ? {
                  label: source.host.label,
                  icon: source.icon,
                  local: machine === "local",
                  project: task.project,
                }
              : undefined,
        }));
    })
    .sort((a, b) => b.agent.updatedAt.localeCompare(a.agent.updatedAt));
  const workspaces = [
    ...new Map(
      all.map((t) => [
        t.projectKey,
        { id: t.projectKey, name: t.project, machine: t.origin?.label },
      ]),
    ).values(),
  ].sort(
    (a, b) => a.name.localeCompare(b.name) || (a.machine ?? "").localeCompare(b.machine ?? ""),
  );
  const projectMachines = new Map<string, Set<string | undefined>>();
  for (const { name, machine } of workspaces) {
    const machines = projectMachines.get(name) ?? new Set();
    machines.add(machine);
    projectMachines.set(name, machines);
  }
  const [view, setView] = usePref("concors.tasks.view", ["board", "list"] as const, "list");
  const list = view === "list";
  const [seen, setSeen] = usePref(
    "concors.tasks.seen." + (user ?? "offline"),
    ["new", "seen"] as const,
    "new",
  );
  useEffect(() => {
    if (all.length && seen === "new") setSeen("seen");
  }, [all.length, seen, setSeen]);
  const preference = "concors.tasks.dismissed." + (user ?? "offline");
  const [dismissed, setDismissed] = useState(() => readDismissals(readPref(preference)));
  const [undo, setUndo] = useState<string | null>(null);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 10000);
    return () => clearTimeout(timer);
  }, [undo]);
  const update = (key: string, activity: string | null) => {
    const next = changeDismissal(dismissed, key, activity);
    writePref(preference, JSON.stringify([...next]));
    setDismissed(next);
    setUndo(activity === null ? null : key);
  };
  const isDismissed = (row: (typeof all)[number]) =>
    dismissed.has(row.key) && dismissed.get(row.key) === activityKey(row);
  const machineLabel = (machine: string) =>
    sources.find((source) => source?.host.machineId === machine)?.host.label ?? machine;
  // Counts what choosing it shows; a project whose tasks are all dismissed can still be chosen.
  const options = filterOptions(all, machineLabel).map((option) => ({
    ...option,
    count: all.filter((row) => !isDismissed(row) && matchesFilter(row, option.value)).length,
  }));
  const [filter, setFilter] = usePref(
    "concors.tasks.project." + (user ?? "offline"),
    [ALL_TASKS, ...options.map((option) => option.value)],
    ALL_TASKS,
  );
  const scoped = all.filter((row) => matchesFilter(row, filter));
  // Devin's sessions are not tied to a project here, so a chosen project leaves them out.
  // With one project left there is no menu to go back to All tasks, so they stay.
  const devin = filter === ALL_TASKS || options.length <= 1 ? sessions : [];
  const hidden = scoped.filter(isDismissed);
  const hiddenKeys = new Set(hidden.map((row) => row.key));
  const rows = scoped.filter((row) => !hiddenKeys.has(row.key));
  const [previews, record] = useState(new Map<string, TaskPreviews>());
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
  if (detail && !inspected) setDetail(null);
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
            <Previews
              rows={rows.filter((row) => row.machine === machine)}
              machine={machine}
              workspace={
                (list && filter === ALL_TASKS) ||
                active?.machine === machine ||
                inspected?.machine === machine
                  ? source
                    ? source.connection.workspace
                    : props.workspace
                  : null
              }
              record={record}
            />
          </MachineScope>
        );
      })}
      <TeamHeader
        shrinkActions
        icon={<SquareKanban className="size-ds-icon-sm shrink-0 text-fg-secondary" />}
        title="Tasks"
      >
        {hidden.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={`Dismissed tasks (${hidden.length})`}
                title="Dismissed tasks"
              >
                <ArchiveRestore />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-72 max-w-[85vw] overflow-y-auto">
              <DropdownMenuLabel>Restore a task</DropdownMenuLabel>
              {hidden.map((row) => (
                <DropdownMenuItem key={row.key} onSelect={() => update(row.key, null)}>
                  <ArchiveRestore />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{row.title}</span>
                    <span className="truncate text-xs text-fg-secondary">
                      {row.project}
                      {row.origin && ` / ${row.origin.label}`}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {options.length > 1 && (
          <TaskFilterMenu
            options={options}
            filter={filter}
            onFilter={setFilter}
            machineIcon={(machine) =>
              sources.find((source) => source?.host.machineId === machine)?.icon
            }
          />
        )}
        <div
          role="group"
          aria-label="Personal task view"
          className="flex shrink-0 rounded-ds-md bg-(--ds-segmented-track) p-0.5"
        >
          {(["board", "list"] as const).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant="ghost"
              aria-label={mode === "list" ? "List" : "Board"}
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
                  <span className="max-sm:sr-only">List</span>
                </>
              ) : (
                <>
                  <SquareKanban />
                  <span className="max-sm:sr-only">Board</span>
                </>
              )}
            </Button>
          ))}
        </div>
      </TeamHeader>
      <div className="pointer-events-none fixed bottom-16 left-1/2 z-50 flex -translate-x-1/2 flex-col gap-ds-2">
        <Toast
          open={!!receipt}
          title={receipt?.result === "queued" ? "Message queued" : "Message sent"}
          description={receipt && <span className="block truncate">{receipt.title}</span>}
        />
        <Toast
          open={!!undo && hiddenKeys.has(undo)}
          title="Task dismissed"
          description="The chat is still available."
          action={
            <Button size="md" variant="ghost" onClick={() => undo && update(undo, null)}>
              Undo
            </Button>
          }
        />
      </div>
      {blocked && <Notice className="mx-ds-gutter mt-ds-group shrink-0">{blocked}</Notice>}
      {!rows.length && !devin.length && hidden.length ? (
        <EmptyState
          icon={<ArchiveRestore />}
          title="All tasks dismissed"
          description="Use Dismissed tasks to restore a chat to this board."
        />
      ) : !all.length && !devin.length && seen === "new" && props.workspace && props.canEdit ? (
        <FirstTask {...props} />
      ) : !rows.length && !devin.length ? (
        <StartChat {...props} />
      ) : (
        // Full width inside the page gutters, as the team board; columns sit the board gap apart.
        <div
          className={cn(
            // Keep task controls clear of the floating bot dock.
            "@container min-h-0 flex-1 overflow-auto py-ds-group pr-[var(--bot-dock-gutter,var(--ds-layout-gutter))] pl-ds-gutter sm:pb-12",
            list ? "space-y-ds-group" : "flex gap-ds-board-gap",
          )}
        >
          {stages.map((stage) => {
            const tasks = rows.filter((t) => t.stage === stage);
            const sessions = devin.filter((session) => session.stage === stage);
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
            // Finished Devin sessions fold away with the earlier chats: five rows in view in all.
            const inView =
              stage === "Done" ? devinDoneInView(visible.length, sessions.length) : sessions.length;
            const older = sessions.length - inView;
            const folded = list && !!collapsed[stage];
            const heading = (
              <>
                {icons[stage]}
                <span className="truncate">{stage}</span>
                <span
                  className={cn(
                    "tabular-nums",
                    // The attention colour only for attention: the Needs-you count when something waits.
                    stage === "Needs you" && tasks.length + sessions.length
                      ? "inline-flex h-[18px] shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention"
                      : "font-normal text-fg-secondary",
                  )}
                >
                  {(reminders ? waiting.length : tasks.length) + sessions.length}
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
                    {!tasks.length && !sessions.length && (
                      <EmptyState compact title={empty[stage]} />
                    )}
                    {visible.map((task) => (
                      <MachineScope source={task.source} key={task.key}>
                        <TaskCard
                          task={task}
                          origin={task.origin}
                          brief={previews.get(task.machine)?.briefs?.get(task.agent.id)}
                          list={list}
                          showMachine={(projectMachines.get(task.project)?.size ?? 0) > 1}
                          projectImage={
                            previews.get(task.machine)?.projectImage(task.agent.projectId) ?? null
                          }
                          now={now}
                          canEdit={task.source?.canEdit ?? props.canEdit}
                          open={() => open(task)}
                          dismiss={() => update(task.key, activityKey(task))}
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
                    {(showEarlier ? sessions : sessions.slice(0, inView)).map((session) => (
                      <DevinTaskCard key={session.id} task={session} list={list} now={now} />
                    ))}
                    {earlier + older > 0 && (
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
                        {showEarlier
                          ? "Show fewer"
                          : reminders
                            ? `Inactive for 7+ days (${earlier})`
                            : `Earlier (${earlier + older})`}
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
      {current && active && (
        <TaskDialog
          active={active}
          onDelivered={(result) => setReceipt({ result, title: active.title })}
          keys={queue.map(reviewKey)}
          review={current}
          setReview={setReview}
          projectImage={previews.get(active.machine)?.projectImage(active.agent.projectId) ?? null}
          briefs={previews.get(active.machine)?.briefs}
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
          projectImage={
            previews.get(inspected.machine)?.projectImage(inspected.agent.projectId) ?? null
          }
          briefs={previews.get(inspected.machine)?.briefs}
          now={now}
          canEdit={inspected.source?.canEdit ?? props.canEdit}
          open={() => open(inspected)}
        />
      )}
    </div>
  );
}

/** A group of the list folds; a board's column is always open and scrolls by itself. */
function Fold({ list, open, children }: { list: boolean; open: boolean; children: ReactNode }) {
  return list ? <Collapse open={open}>{children}</Collapse> : children;
}
