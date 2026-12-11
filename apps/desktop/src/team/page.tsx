import { useContext, useState, type DragEvent, type ReactNode } from "react";
import type { TaskStage, TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import {
  Box,
  Check,
  Copy,
  ExternalLink,
  FileText,
  List,
  Plus,
  SquareKanban,
  Users,
  X,
} from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { openExternal } from "@/tauri";
import { TeamConversation } from "./conversation";
import { RunningPreviews } from "@/host/running-previews";
import { ConversationDialog, JoinWithCode } from "./forms";
import { AuthorAvatar, StageIcon, TeamHeader } from "./parts";
import { STAGES, TeamHeaderLeadingContext, authorOf, useTeam } from "./state";

type Task = TeamView["tasks"][number];

/** The team's part of the app: its board, artifacts and conversations. */
export function TeamPage({
  machine,
  workspace,
  sidebarToggle,
}: {
  machine: string;
  workspace: WorkspaceSnapshot | null;
  sidebarToggle?: ReactNode;
}) {
  return (
    <TeamHeaderLeadingContext.Provider value={sidebarToggle ?? null}>
      <div data-team-page className="h-full">
        <TeamPageBody machine={machine} workspace={workspace} />
      </div>
    </TeamHeaderLeadingContext.Provider>
  );
}

function TeamPageBody({
  machine,
  workspace,
}: {
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { user, home, team, data, place, go, openSettings } = useTeam();
  // Without an account there is no team, but this machine's previews still have a place.
  if (!user || (place.section === "artifacts" && !team))
    return <ArtifactsPage view={null} open={undefined} />;
  if (home.error || data.error)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title="Teams" />
        <p role="alert" className="p-6">
          {describeAuthError(home.error ?? data.error)}
        </p>
      </div>
    );
  if (!home.data)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title="Teams" />
        <p className="p-6 text-muted-foreground">Loading your team…</p>
      </div>
    );
  if (!team)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title="Teams" />
        <div className="mx-auto flex min-h-0 max-w-md flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <Users className="size-6 text-muted-foreground" />
          <h2 className="text-lg font-semibold">
            {home.data.invitations.length ? "You’re invited to a team" : "Start a team"}
          </h2>
          <p className="text-ui text-muted-foreground">
            A team shares a task board, artifacts, channels and bots. Everyone keeps their own
            machines and chats.
          </p>
          <Button onClick={openSettings}>
            {home.data.invitations.length ? "See invitation" : "Create a team"}
          </Button>
          <div className="mt-4 w-full border-t pt-4">
            <p className="mb-2 text-left text-ui text-muted-foreground">
              Someone sent you an invite code?
            </p>
            <JoinWithCode />
          </div>
        </div>
      </div>
    );
  const section = place.section;
  const view = data.data;
  if (!view)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title={team.name} />
        <p className="p-6 text-muted-foreground">Loading {team.name}…</p>
      </div>
    );
  if (section === "room" && place.room)
    return (
      <TeamConversation
        teamId={team.id}
        view={view}
        key={team.id + place.room + machine}
        id={place.room}
        machine={machine}
        workspace={workspace}
      />
    );
  // A new conversation or bot opens over the board, and the board stays behind it.
  const dialog =
    section === "dm" || section === "channel" || section === "bot" ? (
      <ConversationDialog key={section} mode={section} onClose={() => go("tasks")} />
    ) : null;
  return (
    <>
      {section === "artifacts" ? (
        <ArtifactsPage view={view} open={place.item} />
      ) : (
        <TasksPage view={view} teamId={team.id} />
      )}
      {dialog}
    </>
  );
}

function TasksPage({ view, teamId }: { view: TeamView; teamId: string }) {
  const { data, place, go } = useTeam();
  // A phone shows one column at a time, so it starts with the list of every stage.
  const compact = useContext(CompactLayoutContext);
  const [layout, setLayout] = useState<"board" | "list">(compact ? "list" : "board");
  const [moves, setMoves] = useState<Record<string, TaskStage>>({});
  const [creating, setCreating] = useState<TaskStage | null>(null);
  const [over, setOver] = useState<TaskStage | null>(null);
  const [error, setError] = useState("");
  const tasks = view.tasks.map((t) => {
    const stage = moves[t.id];
    return stage ? { ...t, stage } : t;
  });
  const open = tasks.find((t) => t.id === place.item);
  const move = async (task: Task, stage: TaskStage) => {
    if (task.stage === stage) return;
    setMoves((m) => ({ ...m, [task.id]: stage }));
    setError("");
    try {
      await api.teamCommand(teamId, { kind: "move_task", id: task.id, stage });
      await data.refresh();
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setMoves((m) => {
        const { [task.id]: _, ...rest } = m;
        return rest;
      });
    }
  };
  const drop = (stage: TaskStage) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const task = tasks.find((t) => t.id === e.dataTransfer.getData("text/plain"));
    if (task) void move(task, stage);
  };
  const card = (t: Task) => {
    const author = authorOf(view, t);
    return (
      <li key={t.id}>
        <button
          type="button"
          draggable
          onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
          onClick={() => go("tasks", undefined, t.id)}
          className={cn(
            "block w-full cursor-grab rounded-lg border bg-card px-3 py-2.5 text-left shadow-xs hover:border-foreground/25",
            open?.id === t.id && "border-foreground/30",
          )}
        >
          <span className="block font-medium break-words">{t.title}</span>
          {t.assigneeId && (
            <span className="block truncate text-xs text-muted-foreground">
              Assigned to{" "}
              {view.members.find((m) => m.id === t.assigneeId)?.name ?? "a former member"}
            </span>
          )}
          {t.description && (
            <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">
              {t.description}
            </span>
          )}
          {author && (
            <span className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <AuthorAvatar author={author} size={14} />
              {t.assigneeId ? "Created by " : ""}
              {author.kind === "bot" ? "@" + author.name : author.name}
            </span>
          )}
        </button>
      </li>
    );
  };
  return (
    <div className="relative flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <TeamHeader icon={<SquareKanban className="size-4 text-muted-foreground" />} title="Tasks">
          <div role="group" aria-label="Task view" className="flex rounded-md bg-muted p-0.5">
            {(["board", "list"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={layout === v}
                onClick={() => setLayout(v)}
                className={cn(
                  "flex items-center gap-1.5 rounded px-2 py-0.5 text-xs",
                  layout === v ? "bg-background shadow-xs" : "text-muted-foreground",
                )}
              >
                {v === "board" ? (
                  <SquareKanban className="size-3.5" />
                ) : (
                  <List className="size-3.5" />
                )}
                {v === "board" ? "Board" : "List"}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={() => setCreating("todo")}>
            <Plus />
            New task
          </Button>
        </TeamHeader>
        {error && (
          <p role="alert" className="px-4 pt-2 text-ui text-destructive">
            {error}
          </p>
        )}
        {!tasks.length && (
          <p className="px-4 pt-3 text-ui text-muted-foreground">
            Start with{" "}
            <button
              type="button"
              className="font-medium text-foreground hover:underline"
              onClick={() => setCreating("todo")}
            >
              a new task
            </button>{" "}
            or ask a bot to add one from chat.
          </p>
        )}
        {layout === "board" ? (
          <div className="flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto p-3 sm:snap-none sm:p-4">
            {STAGES.map((s) => {
              const rows = tasks.filter((t) => t.stage === s.id);
              return (
                <section
                  key={s.id}
                  aria-label={s.name}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(s.id);
                  }}
                  onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
                  onDrop={drop(s.id)}
                  className={cn(
                    "flex w-[min(18rem,82vw)] shrink-0 snap-start flex-col rounded-xl p-1.5 transition-colors sm:min-w-[12.5rem] sm:flex-1",
                    over === s.id && "bg-muted/60",
                  )}
                >
                  <h3 className="flex h-8 items-center gap-2 px-1.5 text-ui font-medium">
                    <StageIcon stage={s.id} />
                    {s.name}
                    <span className="text-xs font-normal text-muted-foreground tabular-nums">
                      {rows.length}
                    </span>
                    <span className="flex-1" />
                    <button
                      type="button"
                      aria-label={"New task in " + s.name}
                      onClick={() => setCreating(s.id)}
                      className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </h3>
                  <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto pt-1">
                    {rows.map(card)}
                  </ul>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            {STAGES.map((s) => {
              const rows = tasks.filter((t) => t.stage === s.id);
              if (!rows.length) return null;
              return (
                <section key={s.id} aria-label={s.name} className="mb-3">
                  <h3 className="flex h-8 items-center gap-2 rounded-md bg-muted/60 px-3 text-ui font-medium">
                    <StageIcon stage={s.id} />
                    {s.name}
                    <span className="text-xs font-normal text-muted-foreground">{rows.length}</span>
                  </h3>
                  <ul>
                    {rows.map((t) => {
                      const author = authorOf(view, t);
                      return (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => go("tasks", undefined, t.id)}
                            className="flex w-full items-center gap-3 border-b px-3 py-2 text-left hover:bg-muted/40"
                          >
                            <StageIcon stage={t.stage} />
                            <span className="min-w-0 flex-1 truncate">{t.title}</span>
                            {t.assigneeId && (
                              <span className="block truncate text-xs text-muted-foreground">
                                Assigned to{" "}
                                {view.members.find((m) => m.id === t.assigneeId)?.name ??
                                  "a former member"}
                              </span>
                            )}
                            {author && <AuthorAvatar author={author} size={18} />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
      {open && <TaskPanel task={open} view={view} onMove={(stage) => void move(open, stage)} />}
      {creating && <NewTask teamId={teamId} stage={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

function TaskPanel({
  task,
  view,
  onMove,
}: {
  task: Task;
  view: TeamView;
  onMove: (s: TaskStage) => void;
}) {
  const { go, team } = useTeam();
  const [editing, setEditing] = useState(false);
  const author = authorOf(view, task);
  const stage = STAGES.find((s) => s.id === task.stage) ?? STAGES[0];
  return (
    <aside
      aria-label="Task"
      className="flex w-96 shrink-0 flex-col border-l bg-card max-sm:absolute max-sm:inset-0 max-sm:z-10 max-sm:w-auto"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <span className="flex-1 text-xs font-medium text-muted-foreground">Task</span>
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Edit task
        </Button>
        {editing && team && (
          <NewTask
            task={task}
            teamId={team.id}
            stage={task.stage}
            onClose={() => setEditing(false)}
          />
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Close task" onClick={() => go("tasks")}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <h3 className="text-lg font-semibold break-words">{task.title}</h3>
        {task.description && (
          <p className="mt-2 text-ui leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {task.description}
          </p>
        )}
        <dl className="mt-5 grid grid-cols-[92px_1fr] items-center gap-x-3 gap-y-3 text-ui">
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="-ml-2">
                  <StageIcon stage={task.stage} />
                  {stage.name}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {STAGES.map((s) => (
                  <DropdownMenuItem key={s.id} onSelect={() => onMove(s.id)}>
                    <StageIcon stage={s.id} />
                    {s.name}
                    {s.id === task.stage && <Check className="ml-auto size-4" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </dd>
          <dt className="text-muted-foreground">Assignee</dt>
          <dd>{view.members.find((m) => m.id === task.assigneeId)?.name ?? "Unassigned"}</dd>
          <dt className="text-muted-foreground">Created by</dt>
          <dd className="flex items-center gap-2">
            {author ? (
              <>
                <AuthorAvatar author={author} size={18} />
                {author.kind === "bot" ? "@" + author.name : author.name}
              </>
            ) : (
              "A former member"
            )}
          </dd>
        </dl>
        <p className="mt-6 text-xs text-muted-foreground">
          Bots in your channels can move this task as work goes on. Ask one with @ and the task’s
          name.
        </p>
      </div>
    </aside>
  );
}

function NewTask({
  task,
  teamId,
  stage,
  onClose,
}: {
  teamId: string;
  stage: TaskStage;
  task?: Task;
  onClose: () => void;
}) {
  const { data, go } = useTeam();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setBusy(true);
            setError("");
            try {
              const description = String(f.get("description") ?? "").trim();
              const title = String(f.get("title") ?? "").trim();
              const assigneeId = String(f.get("assignee") ?? "") || null;
              if (!title) throw new Error("Enter a title");
              if (
                task &&
                title === task.title &&
                description === (task.description ?? "") &&
                assigneeId === (task.assigneeId ?? null)
              ) {
                onClose();
                return;
              }
              const r = await api.teamCommand(
                teamId,
                task
                  ? {
                      kind: "update_task",
                      id: task.id,
                      ...(title !== task.title && { title }),
                      ...(description !== (task.description ?? "") && { description }),
                      ...(assigneeId !== (task.assigneeId ?? null) && { assigneeId }),
                    }
                  : { kind: "task", title, description, stage, assigneeId },
              );
              await data.refresh();
              onClose();
              go("tasks", undefined, r.id);
            } catch (err) {
              setError(describeAuthError(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle>
            <DialogDescription>
              On the team’s board, in {STAGES.find((s) => s.id === stage)?.name}.
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-1.5 text-ui">
            Task title
            <Input defaultValue={task?.title} name="title" required maxLength={120} />
          </label>
          <label className="grid gap-1.5 text-ui">
            Description
            <Textarea
              defaultValue={task?.description ?? ""}
              name="description"
              rows={3}
              maxLength={4000}
            />
          </label>
          <label className="grid gap-1.5 text-ui">
            Assignee
            <select
              name="assignee"
              className="h-9 rounded-md border bg-background px-2"
              defaultValue={task?.assigneeId ?? ""}
            >
              <option value="">Unassigned</option>
              {data.data?.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {error && (
            <p role="alert" className="text-ui text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {task ? "Save changes" : "Create task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ArtifactsPage({ view, open }: { view: TeamView | null; open: string | undefined }) {
  // A note opened from a conversation is already open here.
  const [reading, setReading] = useState<string | null>(open ?? null);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader icon={<Box className="size-4 text-muted-foreground" />} title="Artifacts" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
          <p className="mb-5 text-ui text-muted-foreground">
            What chats make: previews running on this machine, and the links and notes your team’s
            bots share. A link opens with the access its own host requires.
          </p>
          <h2 className="mb-2 text-ui font-semibold">Yours</h2>
          <RunningPreviews />
          {view && <h2 className="mt-7 mb-2 text-ui font-semibold">From the team</h2>}
          {view && (
            <div className="divide-y overflow-hidden rounded-xl border">
              {view.artifacts.map((a) => {
                const url = a.url;
                return (
                  <article key={a.id} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {a.url ? (
                        <Box className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="font-medium">{a.title}</h3>
                        <p
                          className={cn(
                            "truncate text-xs text-muted-foreground",
                            a.url && "font-mono",
                          )}
                        >
                          {a.url ?? a.body?.split("\n")[0]}
                        </p>
                      </div>
                      {url ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await navigator.clipboard.writeText(url);
                              setCopied(a.id);
                              setTimeout(() => setCopied(null), 1500);
                            }}
                          >
                            {copied === a.id ? <Check /> : <Copy />}
                            {copied === a.id ? "Copied" : "Copy link"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void openExternal(url)}
                          >
                            <ExternalLink />
                            Open
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReading(reading === a.id ? null : a.id)}
                        >
                          {reading === a.id ? "Close" : "Read"}
                        </Button>
                      )}
                    </div>
                    {reading === a.id && a.body && (
                      <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-ui whitespace-pre-wrap">
                        {a.body}
                      </p>
                    )}
                  </article>
                );
              })}
              {!view.artifacts.length && (
                <p className="px-4 py-3 text-ui text-muted-foreground">
                  Nothing shared yet. Ask a bot to share a preview link or publish a note.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
