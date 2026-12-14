import { useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { TeamCommand, TeamView } from "@concors/api-client";
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  Ellipsis,
  List,
  ListFilter,
  Plus,
  Search,
  SlidersHorizontal,
  SquareKanban,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AuthorAvatar, TeamHeader, StageIcon } from "./parts";
import { useTeam, STAGES } from "./state";
import { priorities, priorityName, taskKey, type Task, type TaskDraft } from "./tasks";
import { TaskEditor } from "./task-editor";
import { TaskPanel } from "./task-panel";
import { PriorityIcon, TaskMeta } from "./task-meta";

interface Group {
  key: string;
  name: string;
  icon: ReactNode;
  patch: TaskDraft;
}
const groups = { stage: "Status", priority: "Priority", assigneeId: "Assignee" };
const orders = { manual: "Manual", priority: "Priority", dueDate: "Due date", newest: "Newest" };
type GroupBy = keyof typeof groups;
type OrderBy = keyof typeof orders;
function compare(a: Task, b: Task, order: OrderBy) {
  const fallback = (b.number ?? 0) - (a.number ?? 0);
  if (order === "manual") return (a.position ?? 0) - (b.position ?? 0) || fallback;
  if (order === "priority")
    return (
      priorities.indexOf(a.priority ?? "none") - priorities.indexOf(b.priority ?? "none") ||
      fallback
    );
  if (order === "dueDate") return (a.dueDate ?? "z").localeCompare(b.dueDate ?? "z") || fallback;
  return fallback;
}
function groupOptions(view: TeamView, by: GroupBy): Group[] {
  if (by === "stage")
    return STAGES.map((s) => ({
      key: s.id,
      name: s.name,
      icon: <StageIcon stage={s.id} />,
      patch: { stage: s.id },
    }));
  if (by === "priority")
    return priorities.map((p) => ({
      key: p,
      name: priorityName[p],
      icon: <PriorityIcon priority={p} />,
      patch: { priority: p },
    }));
  const known = view.members.map((m) => m.id);
  const former = [
    ...new Set(
      view.tasks.flatMap((t) =>
        t.assigneeId && !known.includes(t.assigneeId) ? [t.assigneeId] : [],
      ),
    ),
  ];
  return [
    ...view.members.map((m) => ({
      key: m.id,
      name: m.name,
      icon: <AuthorAvatar author={{ kind: "person", ...m }} size={18} />,
      patch: { assigneeId: m.id },
    })),
    ...former.map((id) => ({
      key: id,
      name: "Former member",
      icon: <UserRound size={14} />,
      patch: { assigneeId: id },
    })),
    { key: "", name: "Unassigned", icon: <UserRound size={14} />, patch: { assigneeId: null } },
  ];
}

export function TasksPage({ view, teamId }: { view: TeamView; teamId: string }) {
  const { data, user, place, go } = useTeam();
  const compact = useContext(CompactLayoutContext);
  const [list, setList] = useState(compact);
  const [by, setBy] = useState<GroupBy>("stage");
  const [sort, setSort] = useState<OrderBy>("manual");
  const [archived, setArchived] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState<TaskDraft | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [changes, setChanges] = useState<Record<string, Partial<Task>>>({});
  const tasks = view.tasks.map((t) => ({ ...t, ...changes[t.id] }));
  const open = tasks.find((t) => t.id === place.item);
  const active = tasks.filter((t) => !!t.archivedAt === archived);
  const childrenByParent = new Map<string, Task[]>();
  for (const task of tasks)
    if (task.parentId && !task.archivedAt) {
      const children = childrenByParent.get(task.parentId) ?? [];
      children.push(task);
      childrenByParent.set(task.parentId, children);
    }
  const options = groupOptions(view, by);
  const labels = [...new Set(active.flatMap((t) => t.labels ?? []))].sort();
  const filterGroups = [
    ...(["stage", "priority", "assigneeId"] as const).map((key) => ({
      key,
      name: groups[key],
      items: groupOptions(view, key),
    })),
    { key: "label", name: "Label", items: labels.map((name) => ({ name, key: name, icon: null })) },
    {
      key: "due",
      name: "Due date",
      items: [
        { key: "late", name: "Overdue", icon: null },
        { key: "today", name: "Today", icon: null },
        { key: "missing", name: "No due date", icon: null },
      ],
    },
  ];
  const filtered = active
    .filter((t) => {
      const date = t.dueDate ? new Date(t.dueDate + "T00:00:00").getTime() : 0;
      const today = new Date().setHours(0, 0, 0, 0);
      return (
        (!filters.stage || filters.stage === t.stage) &&
        (!filters.priority || filters.priority === (t.priority ?? "none")) &&
        (filters.assigneeId === undefined || filters.assigneeId === (t.assigneeId ?? "")) &&
        (!filters.label || t.labels?.includes(filters.label)) &&
        (!filters.due ||
          (filters.due === "today"
            ? date === today
            : filters.due === "late"
              ? date > 0 && date < today && t.stage !== "done"
              : !date)) &&
        [
          taskKey(t),
          t.title,
          t.description,
          ...(t.labels ?? []),
          view.members.find((m) => m.id === t.assigneeId)?.name,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .sort((a, b) => compare(a, b, sort));
  const toggle = (key: string, value: string) =>
    setFilters((old) => {
      const { [key]: _, ...rest } = old;
      return old[key] === value ? rest : { ...rest, [key]: value };
    });
  const clear = () => {
    setFilters({});
    setQuery("");
  };
  const filterCount = Object.keys(filters).length;
  const change = async (command: TeamCommand) => {
    if (command.kind !== "update_task" && command.kind !== "move_task") return;
    const { id } = command;
    const patch =
      command.kind === "move_task"
        ? { stage: command.stage }
        : { priority: command.priority, assigneeId: command.assigneeId };
    setChanges((prev) => ({
      ...prev,
      [id]: Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
    }));
    setError("");
    try {
      await api.teamCommand(teamId, command);
      await data.refresh();
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setChanges((prev) => {
        const { [id]: _, ...rest } = prev;
        return rest;
      });
    }
  };
  const manual = sort === "manual" && by === "stage" && !archived;
  function drop(e: DragEvent, group: Group, beforeId: string | null) {
    e.preventDefault();
    e.stopPropagation();
    setOver(null);
    const id = e.dataTransfer.getData("application/x-concors-task");
    if (!tasks.some((t) => t.id === id) || id === beforeId || archived) return;
    if (group.patch.stage)
      void change({ kind: "move_task", id, stage: group.patch.stage, ...(manual && { beforeId }) });
    else
      void change({
        kind: "update_task",
        id,
        priority: group.patch.priority,
        assigneeId: group.patch.assigneeId,
      });
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable=true]")) ||
        document.querySelector('[role="dialog"],[role="menu"]')
      )
        return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === "c") {
        e.preventDefault();
        setCreating({});
      }
      if (e.key === "Escape" && open) go("tasks");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, open]);
  function card(t: Task, group: Group) {
    const member = view.members.find((m) => m.id === t.assigneeId);
    return (
      <li
        key={t.id}
        data-task-id={t.id}
        draggable={!archived}
        onDragStart={(e) => {
          e.dataTransfer.setData("application/x-concors-task", t.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => setOver(null)}
        onDragOver={(e) => {
          if (manual) {
            e.preventDefault();
            e.stopPropagation();
            setOver(t.id);
          }
        }}
        onDrop={(e) => drop(e, group, t.id)}
        className={cn(
          "group/task relative min-w-0",
          list
            ? "border-b border-border/60 hover:bg-muted/50"
            : "rounded-lg border border-border/90 bg-card shadow-xs transition-colors hover:border-foreground/25",
          open?.id === t.id && "ring-1 ring-foreground/35",
          over === t.id && "border-t-2 border-t-[var(--link)]",
        )}
      >
        <button
          type="button"
          className={cn(
            "flex w-full min-w-0 text-left",
            list ? "items-center gap-2.5 py-2.5 pr-9 pl-2" : "flex-col gap-2 p-3",
          )}
          onClick={() => go("tasks", undefined, t.id)}
        >
          <span
            className={cn(
              "flex items-center gap-2 text-xs font-medium text-muted-foreground",
              !list && "w-full pr-6",
            )}
          >
            <PriorityIcon priority={t.priority} />
            <span className={cn(list && "max-sm:hidden")}>{taskKey(t)}</span>
            {!list && member && (
              <span className="ml-auto" title={member.name}>
                <AuthorAvatar author={{ kind: "person", ...member }} size={18} />
              </span>
            )}
          </span>
          <span
            className={cn(
              "flex min-w-0 items-start gap-2 text-ui leading-5 font-medium",
              list ? "flex-1" : "w-full",
            )}
          >
            {(by !== "stage" || list) && <StageIcon className="mt-0.5" stage={t.stage} />}
            <span className={cn(list ? "truncate" : "line-clamp-3 wrap-anywhere")}>{t.title}</span>
          </span>
          <TaskMeta task={t} inline={list} childrenTasks={childrenByParent.get(t.id) ?? []} />
          {list && member && (
            <span title={member.name}>
              <AuthorAvatar author={{ kind: "person", ...member }} size={19} />
            </span>
          )}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={"Actions for " + taskKey(t)}
              className={cn(
                "absolute right-1 text-muted-foreground sm:opacity-0 sm:group-hover/task:opacity-100 sm:focus-visible:opacity-100 sm:data-[state=open]:opacity-100",
                list ? "top-1.5" : "top-1",
              )}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => go("tasks", undefined, t.id)}>
              Open task
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Status</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {STAGES.map((s) => (
                  <DropdownMenuItem
                    key={s.id}
                    onSelect={() => void change({ kind: "move_task", id: t.id, stage: s.id })}
                  >
                    <StageIcon stage={s.id} />
                    {s.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Priority</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {priorities.map((p) => (
                  <DropdownMenuItem
                    key={p}
                    onSelect={() => void change({ kind: "update_task", id: t.id, priority: p })}
                  >
                    <PriorityIcon priority={p} />
                    {priorityName[p]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {user && (
              <DropdownMenuItem
                onSelect={() =>
                  void change({
                    kind: "update_task",
                    id: t.id,
                    assigneeId: t.assigneeId === user ? null : user,
                  })
                }
              >
                <UserRound />
                {t.assigneeId === user ? "Unassign" : "Assign to me"}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setCreating({ ...t, parentId: null })}>
              <Copy />
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => void change({ kind: "update_task", id: t.id, archived: !archived })}
            >
              {archived ? (
                <>
                  <ArchiveRestore />
                  Restore task
                </>
              ) : (
                <>
                  <Archive />
                  Archive task
                </>
              )}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    );
  }
  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <TeamHeader
          icon={<SquareKanban className="size-4 text-muted-foreground" />}
          title={archived ? "Archived tasks" : "Team board"}
          detail={filtered.length.toString()}
        >
          <Button
            size="sm"
            variant="ghost"
            onClick={() => go("personal")}
            aria-label="Personal tasks"
          >
            <UserRound />
            {!compact && "Personal"}
          </Button>
          <div role="group" aria-label="Task view" className="mr-2 flex rounded-md bg-muted p-0.5">
            {[false, true].map((l) => (
              <Button
                key={String(l)}
                size="sm"
                className={cn(
                  "h-6 px-2 text-xs",
                  list === l ? "bg-card shadow-xs" : "text-muted-foreground",
                )}
                variant="ghost"
                aria-pressed={list === l}
                onClick={() => setList(l)}
              >
                {l ? (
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
          <Button
            size="sm"
            onClick={() => {
              setArchived(false);
              setCreating({});
            }}
            title="New task (C)"
          >
            <Plus />
            New task
          </Button>
        </TeamHeader>
        <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant={filterCount ? "secondary" : "ghost"} size="sm">
                <ListFilter />
                Filter{filterCount ? " · " + filterCount : ""}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {filterGroups.map(
                (group) =>
                  group.items.length > 0 && (
                    <DropdownMenuSub key={group.key}>
                      <DropdownMenuSubTrigger>{group.name}</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {group.items.map((item) => (
                          <DropdownMenuItem
                            key={item.key}
                            onSelect={() => toggle(group.key, item.key)}
                          >
                            {item.icon}
                            {item.name}
                            {filters[group.key] === item.key && <Check className="ml-auto" />}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  ),
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={clear}>Clear filters</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {user && (
            <Button
              size="sm"
              variant={filters.assigneeId === user ? "secondary" : "ghost"}
              aria-pressed={filters.assigneeId === user}
              onClick={() => toggle("assigneeId", user)}
            >
              <UserRound />
              My tasks
            </Button>
          )}
          <label className="ml-auto flex min-w-12 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground focus-within:bg-muted sm:max-w-48">
            <Search className="size-3.5 shrink-0" />
            <input
              ref={search}
              aria-label="Search tasks"
              className="w-full min-w-0 bg-transparent text-foreground outline-none"
              placeholder="Search tasks"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="Display">
                <SlidersHorizontal />
                <span className="max-sm:hidden">Display</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>Group by</DropdownMenuLabel>
              {(Object.keys(groups) as GroupBy[]).map((k) => (
                <DropdownMenuItem
                  key={k}
                  onSelect={() => {
                    setBy(k);
                    if (k !== "stage" && sort === "manual") setSort("newest");
                  }}
                >
                  {groups[k]}
                  {by === k && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              {(Object.keys(orders) as OrderBy[]).map((k) => (
                <DropdownMenuItem
                  key={k}
                  disabled={k === "manual" && by !== "stage"}
                  onSelect={() => setSort(k)}
                >
                  {orders[k]}
                  {sort === k && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setHideEmpty(!hideEmpty)}>
                Hide empty groups{hideEmpty && <Check className="ml-auto" />}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setArchived(!archived);
                  clear();
                }}
              >
                <Archive />
                {archived ? "View active tasks" : "View archive"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {(filterCount > 0 || archived || query) && (
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs">
            {archived && (
              <button className="flex items-center gap-1" onClick={() => setArchived(false)}>
                Archived <X size={12} />
              </button>
            )}
            {Object.entries(filters).map(([k, v]) => (
              <button
                key={k}
                className="flex items-center gap-1 rounded border px-2 py-1"
                onClick={() => toggle(k, v)}
              >
                {filterGroups.find((g) => g.key === k)?.items.find((item) => item.key === v)
                  ?.name ?? v}
                <X size={12} />
              </button>
            ))}
            <button className="text-muted-foreground hover:underline" onClick={clear}>
              Clear filters
            </button>
          </div>
        )}
        {error && (
          <p className="px-4 py-2 text-ui text-destructive" role="alert">
            {error}
          </p>
        )}
        {!filtered.length && (filterCount > 0 || query || archived || hideEmpty) ? (
          <div className="m-auto text-center text-ui text-muted-foreground">
            {archived && !active.length ? "No archived tasks" : "No matching tasks"}
          </div>
        ) : (
          <div
            className={cn("min-h-0 flex-1 overflow-auto p-3", !list && "flex gap-3 bg-muted/15")}
          >
            {options.map((group) => {
              const rows = filtered.filter(
                (t) => (t[by] ?? (by === "priority" ? "none" : "")) === group.key,
              );
              if (!rows.length && hideEmpty) return null;
              return (
                <section
                  key={group.key}
                  aria-label={group.name}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver("column-" + group.key);
                  }}
                  onDrop={(e) => drop(e, group, null)}
                  className={cn(
                    "rounded-lg",
                    list ? "mb-3" : "flex min-w-48 flex-1 flex-col",
                    over === "column-" + group.key && "bg-muted ring-1 ring-foreground/20",
                  )}
                >
                  <h3
                    className={cn(
                      "mb-2 flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-ui font-medium",
                      list && "bg-muted/70",
                    )}
                  >
                    {group.icon}
                    <span className="truncate">{group.name}</span>
                    <span className="font-normal text-muted-foreground">{rows.length}</span>
                    {!archived && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="ml-auto text-muted-foreground"
                        aria-label={"Add task to " + group.name}
                        onClick={() => setCreating(group.patch)}
                      >
                        <Plus />
                      </Button>
                    )}
                  </h3>
                  <ul className={cn(!list && "min-h-0 space-y-2 overflow-y-auto px-px pb-3")}>
                    {rows.map((t) => card(t, group))}
                  </ul>
                  {!rows.length && !archived && (
                    <button
                      className="flex items-center gap-1.5 rounded-md px-3 py-2 text-xs text-muted-foreground hover:bg-muted"
                      onClick={() => setCreating(group.patch)}
                    >
                      <Plus size={13} />
                      Add task
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
      {open && (
        <TaskPanel
          key={open.id}
          task={open}
          teamId={teamId}
          view={view}
          change={(cmd) => void change(cmd)}
        />
      )}
      {creating && (
        <TaskEditor
          initial={creating}
          onClose={() => {
            setCreating(null);
            setArchived(false);
          }}
        />
      )}
    </div>
  );
}
