import { deletionKey, usePendingDeletions } from "@/agents/pending-deletions";
import { MachineScope } from "@/machines/fleet";
import { useFleet, resourceKey, type Source } from "@/machines/fleet-context";
import type { PersonalTask } from "./work";
import { useContext, useState, useEffect, type ReactNode } from "react";
import {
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
import { changeDismissal, locallyDone, readDismissals, setLocallyDone } from "./dismissed-tasks";
import { UndoDone } from "./task-done";
import { keepsDone } from "./use-task-done";
import { TerminalConnectionContext } from "@/terminal/connection-context";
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
import { inactiveReminder, earlierCount, personalTasks, taskTitle, type TaskGroup } from "./work";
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
  Done: <CheckCircle2 className="size-ds-icon-sm text-status-success-mark" />,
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
  const [showDone, setShowDone] = useState(false);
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
  // Done is kept on the chat. A machine from before that remembers it on this device instead,
  // where turns that finished over a day ago also start done.
  const preference = "concors.tasks.dismissed." + (user ?? "offline");
  const [dismissed, setDismissed] = useState(() => readDismissals(readPref(preference)));
  // When this device first used the rule. Only turns that had finished a day before then start
  // done; later ones wait however old they get.
  const [since] = useState(() => {
    const key = "concors.tasks.done-since." + (user ?? "offline");
    const saved = Number(readPref(key));
    if (saved) return saved;
    writePref(key, String(now));
    return now;
  });
  const own = useContext(TerminalConnectionContext);
  const all = sources
    .flatMap((source) => {
      const machine = source?.host.machineId ?? props.machine;
      const workspace = source ? source.connection.workspace : props.workspace;
      // Only a machine known to be older keeps Done here. One still connecting, or a phone's
      // background machine, already reports what it saved on the chat.
      const state = (source?.connection ?? own)?.state;
      const local = state?.status === "ready" && !keepsDone(state);
      return personalTasks(source?.agents ?? agents, workspace, (task) =>
        local
          ? locallyDone(dismissed, resourceKey(machine, task.agent.id), task, since)
          : !!task.agent.done,
      )
        .filter(
          (task) =>
            !pendingDeletes.has(deletionKey(workspace?.machineId ?? machine, task.agent.id)),
        )
        .map((task) => ({
          ...task,
          source,
          machine,
          local,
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
  const [undo, setUndo] = useState<string | null>(null);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 10000);
    return () => clearTimeout(timer);
  }, [undo]);
  /** Only for a machine that does not keep Done on the chat. */
  const setLocal = (task: (typeof all)[number]) =>
    task.local
      ? (done: boolean) => {
          const next = changeDismissal(dismissed, task.key, setLocallyDone(task, done));
          writePref(preference, JSON.stringify([...next]));
          setDismissed(next);
        }
      : undefined;
  // Done tasks have left the page: only the Status filter brings them back.
  const rows = all.filter(
    (row) => matchesTask(row, filters) && (row.stage !== "Done" || filters.Status === "Done"),
  );
  const undone = undo ? all.find((row) => row.key === undo && row.stage === "Done") : undefined;
  const previewRows = rows;
  const recentFirst = display.order === "Updated" && !display.reverse;
  if (display.order === "Title") {
    const title = (row: (typeof rows)[number]) =>
      taskTitle(row, previews.get(row.machine)?.briefs?.get(row.agent.id));
    rows.sort((a, b) => title(a).localeCompare(title(b)));
  }
  if (display.reverse) rows.reverse();
  const devin = filterDevin(sessions, filters, display);
  const grouped = sectionsFor(rows, choices, filters, display, devin);
  // Needs you is the page: with nothing waiting it still stands, to say so.
  const sections =
    statusGroups &&
    (filters.Status === allValues || filters.Status === "Needs you") &&
    !grouped.some((section) => section.key === "Status/Needs you")
      ? [{ key: "Status/Needs you", title: "Needs you", tasks: [], sessions: [] }, ...grouped]
      : grouped;
  const busy = sections.some(
    (section) =>
      section.key === "Status/In progress" && section.tasks.length + section.sessions.length,
  );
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
          <TaskDisplay display={display} />
        </div>
      </TeamHeader>
      <div className="pointer-events-none fixed bottom-16 left-1/2 z-50 flex -translate-x-1/2 flex-col gap-ds-2">
        <Toast
          open={!!receipt}
          title={receipt?.result === "queued" ? "Message queued" : "Message sent"}
          description={receipt && <span className="block truncate">{receipt.title}</span>}
        />
        <Toast
          open={!!undone}
          title="Marked done"
          description="The chat is still available."
          action={
            undone && (
              <MachineScope source={undone.source}>
                <UndoDone
                  agent={undone.agent}
                  local={setLocal(undone)}
                  onUndone={() => setUndo(null)}
                />
              </MachineScope>
            )
          }
        />
      </div>
      {blocked && <Notice className="mx-ds-gutter mt-ds-group shrink-0">{blocked}</Notice>}
      {!rows.length &&
      !devin.length &&
      (all.length || sessions.length) &&
      // With no filter set, every task is done: the page says so instead of offering to clear one.
      Object.values(filters).some((choice) => choice !== allValues) ? (
        <EmptyState
          icon={<ListFilter />}
          title="No matching tasks"
          action={
            <Button size="xl" onClick={filtering.clear}>
              Clear filters
            </Button>
          }
        />
      ) : // Tasks that are all done leave the page caught up, not new.
      !all.length && !devin.length ? (
        <EmptyTasks {...props} />
      ) : !rows.length && !devin.length && !statusGroups ? (
        // No Needs you group to say it under.
        <EmptyState title="You’re all caught up" />
      ) : (
        // Full width inside the page gutters, as the team board; columns sit the board gap apart.
        <div
          data-task-groups={list ? "list" : "board"}
          className={cn(
            // Keep task controls clear of the floating bot dock.
            // A running turn's clock is wider than an age. Every row makes room for it while one
            // shows, so the columns line up from one group to the next.
            "has-[[data-task-clock]]:[--task-age-width:calc(2*var(--ds-size-control-lg))]",
            "@container min-h-0 flex-1 overflow-auto py-ds-group pr-ds-gutter pl-ds-gutter sm:pb-12",
            // On a phone that gutter is a fifth of the row and cuts titles short. Rows run the
            // full width instead, and the last one scrolls up clear of the launcher, however
            // tall its rail of bots is.
            "max-sm:pb-[var(--bot-dock-clearance,calc(var(--ds-size-touch)+var(--ds-space-8)))]",
            !list && "flex gap-ds-board-gap",
          )}
        >
          {sections.map(({ key, title: group, tasks, sessions }) => {
            const status = statusGroups ? (group as TaskGroup) : undefined;
            const reminders = status === "Needs you";
            const earlier = reminders
              ? tasks.filter((t) => inactiveReminder(t, now)).length
              : status === "Done" && recentFirst
                ? earlierCount(tasks, now)
                : 0;
            const [showEarlier, setShowEarlier] = reminders
              ? ([showInactive, setShowInactive] as const)
              : ([showDone, setShowDone] as const);
            const visible = reminders
              ? // Requests first: a finished turn can wait longer than a question.
                [...waiting, ...tasks.filter((task) => task.stage === "Ready for review")]
              : earlier && !showEarlier
                ? tasks.slice(0, -earlier)
                : tasks;
            const inView =
              status === "Done" && recentFirst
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
            const folded = inHeader ? !showInactive : shape.folds && !!collapsed[key];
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
                          : collapse({ ...collapsed, [key]: !folded })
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
                          setDone={setLocal(task)}
                          marked={(done) => setUndo(done ? task.key : null)}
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
          setDone={setLocal(active)}
          marked={() => {
            // Closed as the details are, so Undo is not left under the next item.
            setUndo(active.key);
            setReview(null);
          }}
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
          setDone={setLocal(inspected)}
          marked={() => {
            setUndo(inspected.key);
            setDetail(null);
          }}
        />
      )}
    </div>
  );
}

/** A group of the list folds; a board's column is always open and scrolls by itself. */
function Fold({ list, open, children }: { list: boolean; open: boolean; children: ReactNode }) {
  return list ? <Collapse open={open}>{children}</Collapse> : children;
}
