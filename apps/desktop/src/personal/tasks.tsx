import { deletionKey, usePendingDeletions } from "@/agents/pending-deletions";
import { MachineScope } from "@/machines/fleet";
import { useFleet, resourceKey, type Source } from "@/machines/fleet-context";
import type { PersonalTask } from "./work";
import { useContext, useState, useEffect, type ReactNode } from "react";
import {
  ArchiveRestore,
  ListFilter,
  FolderOpen,
  FolderPlus,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  CircleHelp,
  List,
  LoaderCircle,
  MessageSquarePlus,
  SquareKanban,
} from "lucide-react";
import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import botLauncher from "@/assets/bot-launcher.svg";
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
import { readPref, writePref } from "./task-prefs";
import { activityKey, changeDismissal, readDismissals } from "./dismissed-tasks";
import { Toast } from "@/components/ui/toast";
import { useInventory } from "@/pull-requests/inventory";
import { taskRepositories } from "./task-filter";
import { ActiveFilters, TaskFilter, TaskFieldIcon } from "./task-filters";
import { TaskDisplay } from "./task-display";
import {
  allValues,
  matchesTask,
  filterDevin,
  sectionsFor,
  taskChoices,
  useTaskDisplay,
  useTaskFilters,
} from "./task-view";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import {
  inactiveReminder,
  earlierCount,
  personalTasks,
  taskTitle,
  unreadResult,
  type TaskGroup,
} from "./work";
import { groupShape } from "./task-groups";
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
  /** The machine being reached while its projects are still to come: loading, not empty. */
  connectingTo?: string | undefined;
  canEdit: boolean;
  onStartChat: () => void;
}

const icons = {
  "Needs you": <CircleHelp className="size-ds-icon-sm text-status-warning-mark" />,
  "In progress": <CircleDashed className="size-ds-icon-sm text-fg-secondary" />,
  Completed: <CheckCircle2 className="size-ds-icon-sm text-status-success-mark" />,
};

export function StartChat({ workspace, connectingTo, canEdit, onStartChat }: PersonalWorkspace) {
  if (!workspace && connectingTo)
    return (
      <div
        role="status"
        className="flex h-full flex-col items-center justify-center gap-ds-4 p-ds-6 text-center text-sm text-fg-secondary"
      >
        <LoaderCircle
          className="size-ds-icon-lg animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        <p>Connecting to {connectingTo}…</p>
      </div>
    );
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

function EmptyTasks(props: PersonalWorkspace) {
  const { workspace, canEdit, onStartChat } = props;
  const compact = useContext(CompactLayoutContext);
  if (!workspace) return <StartChat {...props} workspace={null} />;

  const hasProject = workspace.projects.length > 0;
  const ActionIcon = hasProject ? MessageSquarePlus : compact ? FolderOpen : FolderPlus;
  return (
    <EmptyState
      graphic={
        <span className="flex flex-col items-center">
          <img src={botLauncher} alt="" className="size-ds-12" />
          <span className="relative -mt-ds-3 grid gap-ds-1 rounded-ds-md bg-surface-raised px-ds-3 py-ds-2">
            <span className="flex items-center gap-ds-2">
              <CheckCircle2 className="size-ds-icon-sm text-fg-secondary" />
              <span className="h-ds-1 w-ds-12 rounded-full bg-fill-active" />
            </span>
            <span className="flex items-center gap-ds-2">
              <CircleDashed className="size-ds-icon-sm text-fg-tertiary" />
              <span className="h-ds-1 w-ds-8 rounded-full bg-fill-active" />
            </span>
          </span>
        </span>
      }
      title="No tasks yet"
      description="Your first message in a project chat creates a task."
      action={
        <Button size="xl" disabled={!canEdit} onClick={onStartChat}>
          <ActionIcon aria-hidden />
          {hasProject ? "New chat" : compact ? "Open a project" : "New project"}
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
  const [showCompleted, setShowCompleted] = useState(false);
  const [collapsed, collapse] = useState<Record<string, boolean>>({});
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
  const [previews, record] = useState(new Map<string, TaskPreviews>());
  const all = sources
    .flatMap((source) => {
      const machine = source?.host.machineId ?? props.machine;
      const workspace = source ? source.connection.workspace : props.workspace;
      return personalTasks(source?.agents ?? agents, workspace, previews.get(machine)?.briefs)
        .filter(
          (task) =>
            !pendingDeletes.has(deletionKey(workspace?.machineId ?? machine, task.agent.id)),
        )
        .map((task) => ({
          ...task,
          source,
          machine,
          machineName: source?.host.label ?? props.machineName ?? "This computer",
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
  const choices = taskChoices(all, [...new Set(sessions.map((session) => session.agent))]);
  const filtering = useTaskFilters(choices, user ?? "offline");
  const { filters } = filtering;
  const display = useTaskDisplay(choices.Machine.length > 1);
  const list = display.view === "list";
  const statusGroups = display.group === "Status";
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
  const scoped = all.filter((row) => matchesTask(row, filters));
  const isHidden = (row: (typeof all)[number]) =>
    dismissed.has(row.key) && dismissed.get(row.key) === activityKey(row);
  const hidden = scoped.filter(isHidden);
  const hiddenKeys = new Set(hidden.map((row) => row.key));
  const rows = scoped.filter((row) => !hiddenKeys.has(row.key));
  // Unread results start in Completed until their brief arrives. Include them in the
  // request even when a saved Needs you filter would hide them on first load.
  const scope = { ...filters, Status: allValues };
  const previewRows =
    filters.Status === "Needs you"
      ? all.filter(
          (row) =>
            (row.stage === "Needs you" || unreadResult(row.agent)) &&
            matchesTask(row, scope) &&
            !isHidden(row),
        )
      : rows;
  const recentFirst = display.order === "Updated" && !display.reverse;
  if (display.order === "Title") {
    const title = (row: (typeof rows)[number]) =>
      taskTitle(row, previews.get(row.machine)?.briefs?.get(row.agent.id));
    rows.sort((a, b) => title(a).localeCompare(title(b)));
  }
  if (display.reverse) rows.reverse();
  const devin = filterDevin(sessions, filters, display);
  const sections = sectionsFor(rows, choices, filters, display, devin);
  const busy = sections.some(
    (section) =>
      section.key === "Status/In progress" && section.tasks.length + section.sessions.length,
  );
  // Completed opens for unread results and stays open for the visit, so reading the last one
  // does not fold the list under the reader.
  const [sawUnread, setSawUnread] = useState(false);
  if (
    !sawUnread &&
    sections.some(
      (section) =>
        section.key === "Status/Completed" && section.tasks.some((row) => unreadResult(row.agent)),
    )
  )
    setSawUnread(true);
  const waiting = sections
    .flatMap((section) => section.tasks)
    .filter(
      (task) =>
        task.stage === "Needs you" &&
        (!statusGroups ||
          showInactive ||
          !inactiveReminder(task, now) ||
          review?.key === reviewKey(task)),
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
              rows={previewRows.filter((row) => row.machine === machine)}
              machine={machine}
              workspace={
                (list && filters.Project === allValues) ||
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
        selector={<ActiveFilters {...filtering} />}
        icon={<SquareKanban className="size-ds-icon-sm shrink-0 text-fg-secondary" />}
        title="Tasks"
        keepTitle
      >
        <div
          role="group"
          aria-label="Personal task view"
          className="flex items-center gap-ds-2 sm:gap-ds-3 sm:pr-ds-3"
        >
          <TaskFilter {...filtering} />
          <TaskDisplay display={display} hidden={hidden} restore={(key) => update(key, null)} />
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
          description="Open Display options to restore dismissed tasks."
        />
      ) : !rows.length && !devin.length && (all.length || sessions.length) ? (
        <EmptyState
          icon={<ListFilter />}
          title="No matching tasks"
          action={
            <Button size="xl" onClick={filtering.clear}>
              Clear filters
            </Button>
          }
        />
      ) : !rows.length && !devin.length ? (
        <EmptyTasks {...props} />
      ) : (
        // Full width inside the page gutters, as the team board; columns sit the board gap apart.
        <div
          data-task-groups={list ? "list" : "board"}
          className={cn(
            // Keep task controls clear of the floating bot dock.
            "@container min-h-0 flex-1 overflow-auto py-ds-group pr-ds-gutter pl-ds-gutter sm:pb-12",
            // On a phone that gutter is a fifth of the row and cuts titles short. Rows run the
            // full width instead, and the last one scrolls up clear of the launcher.
            "max-sm:pb-[calc(var(--ds-size-touch)+var(--ds-space-8))]",
            !list && "flex gap-ds-board-gap",
          )}
        >
          {sections.map(({ key, title: group, tasks, sessions }) => {
            const status = statusGroups ? (group as TaskGroup) : undefined;
            const reminders = status === "Needs you";
            const unread =
              status === "Completed" ? tasks.filter((row) => unreadResult(row.agent)).length : 0;
            const earlier = reminders
              ? tasks.filter((t) => inactiveReminder(t, now)).length
              : list && unread
                ? tasks.length - unread
                : status === "Completed" && recentFirst
                  ? earlierCount(tasks, now)
                  : 0;
            const [showEarlier, setShowEarlier] = reminders
              ? ([showInactive, setShowInactive] as const)
              : ([showCompleted, setShowCompleted] as const);
            const visible = reminders
              ? [...waiting, ...tasks.filter((task) => task.stage === "Ready for review")]
              : earlier && !showEarlier
                ? // Unread results are what Completed opens for; the rest wait behind Earlier.
                  list && unread
                  ? tasks.filter((row) => unreadResult(row.agent))
                  : tasks.slice(0, -earlier)
                : tasks;
            const inView =
              list && unread
                ? 0
                : status === "Completed" && recentFirst
                  ? devinDoneInView(visible.length, sessions.length)
                  : sessions.length;
            const older = sessions.length - inView;
            // Needs you counts what waits now; inactive tasks are named beside it instead.
            const count =
              (reminders
                ? visible.filter((task) => !inactiveReminder(task, now)).length
                : tasks.length) + sessions.length;
            const shape = groupShape({ list, status, rows: count, inactive: earlier, busy });
            if (shape.hidden) return null;
            const inHeader = shape.inactive === "header";
            const foldKey =
              status === "Completed" && filters.Status === "Completed" ? "filtered/Completed" : key;
            // Completed opens by itself on unread results; once read, the next visit finds it folded.
            const folded = inHeader
              ? !showInactive
              : shape.folds &&
                (collapsed[foldKey] ?? (foldKey === "Status/Completed" && !sawUnread));
            const heading = (
              <>
                {status ? (
                  icons[status]
                ) : display.group === "None" ? (
                  <List className="size-ds-icon-sm text-fg-secondary" />
                ) : (
                  <TaskFieldIcon field={display.group} />
                )}
                <span className="truncate">{group}</span>
                <span
                  className={cn(
                    "tabular-nums",
                    // The attention colour only for attention: the Needs-you count when something waits.
                    reminders && count > 0
                      ? "inline-flex h-[18px] shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention"
                      : "font-normal text-fg-secondary",
                  )}
                >
                  {count}
                </span>
                {unread > 0 && (
                  <span
                    className="shrink-0 text-xs font-medium text-fg-secondary"
                    data-unread-results=""
                  >
                    {unread} unread
                  </span>
                )}
                {inHeader && (
                  <span className="shrink-0 text-xs font-medium text-fg-secondary">
                    {earlier} inactive
                  </span>
                )}
              </>
            );
            return (
              <section
                key={key}
                aria-label={group}
                className={cn(!list && "flex min-w-ds-board-column flex-1 flex-col")}
              >
                <h3 className="text-ui font-medium">
                  {shape.folds ? (
                    <button
                      type="button"
                      aria-expanded={!folded}
                      onClick={() =>
                        inHeader
                          ? setShowInactive(!showInactive)
                          : collapse({ ...collapsed, [foldKey]: !folded })
                      }
                      className="flex h-(--ds-size-control-lg) w-full items-center gap-ds-2 rounded-ds-md px-ds-3 outline-none hover:bg-fill-control focus-visible:ring-1 focus-visible:ring-focus pointer-coarse:h-(--ds-size-touch)"
                    >
                      {heading}
                      <ChevronDown
                        className={cn(
                          "size-ds-icon-sm text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
                          folded && "-rotate-90",
                        )}
                      />
                    </button>
                  ) : list ? (
                    <span className="flex h-(--ds-size-control-lg) items-center gap-ds-2 px-ds-3 pointer-coarse:h-(--ds-size-touch)">
                      {heading}
                    </span>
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
                    {visible.map((task) => (
                      <MachineScope source={task.source} key={task.key}>
                        <TaskCard
                          task={task}
                          origin={task.origin}
                          brief={previews.get(task.machine)?.briefs?.get(task.agent.id)}
                          list={list}
                          properties={display.shown}
                          showStatus={!statusGroups}
                          showMachine={display.shown.Machine}
                          machineName={task.machineName}
                          projectImage={
                            previews.get(task.machine)?.projectImage(task.agent.projectId) ?? null
                          }
                          now={now}
                          canEdit={task.source?.canEdit ?? props.canEdit}
                          open={() => open(task)}
                          dismiss={() => update(task.key, activityKey(task))}
                          review={
                            !task.source?.indexed && task.stage === "Needs you"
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
                      <DevinTaskCard
                        key={session.id}
                        task={session}
                        properties={display.shown}
                        list={list}
                        now={now}
                      />
                    ))}
                    {shape.caughtUp && (
                      <EmptyState compact title="You’re all caught up" className="px-ds-3" />
                    )}
                    {!inHeader && earlier + older > 0 && (
                      <Button
                        variant="ghost"
                        size="md"
                        aria-expanded={showEarlier}
                        className={cn(
                          // Starts where the rows' text does.
                          "px-ds-3 text-fg-secondary",
                          compact ? "w-full" : "w-fit justify-self-start",
                        )}
                        onClick={() => setShowEarlier(!showEarlier)}
                      >
                        {reminders
                          ? `${earlier} inactive`
                          : showEarlier
                            ? "Show fewer"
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
