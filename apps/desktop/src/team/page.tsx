import { useState, type DragEvent } from "react";
import type { TaskStage, TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import {
  Box,
  Check,
  Copy,
  ExternalLink,
  FileText,
  GitMerge,
  GitPullRequest,
  List,
  Plus,
  SquareKanban,
  X,
} from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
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
import { ConversationDialog, TeamSettings } from "./forms";
import { AuthorAvatar, StageIcon, TeamHeader } from "./parts";
import { STAGES, authorOf, useTeam } from "./state";

type Task = TeamView["tasks"][number];

/** The team's part of the app: its board, pull requests, artifacts, conversations and settings. */
export function TeamPage({
  machine,
  workspace,
  allowCheckout = true,
}: {
  allowCheckout?: boolean;
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { home, team, data, place, go } = useTeam();
  if (home.error || data.error)
    return (
      <p role="alert" className="p-6">
        {describeAuthError(home.error ?? data.error)}
      </p>
    );
  const section = team ? place.section : "settings";
  if (section === "settings" || !team) return <TeamSettings allowCheckout={allowCheckout} />;
  const view = data.data;
  if (!view) return <p className="p-6 text-muted-foreground">Loading {team.name}…</p>;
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
      {section === "prs" ? (
        <PullsPage view={view} />
      ) : section === "artifacts" ? (
        <ArtifactsPage view={view} />
      ) : (
        <TasksPage view={view} teamId={team.id} />
      )}
      {dialog}
    </>
  );
}

function TasksPage({ view, teamId }: { view: TeamView; teamId: string }) {
  const { data, place, go } = useTeam();
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [moves, setMoves] = useState<Record<string, TaskStage>>({});
  const [creating, setCreating] = useState<TaskStage | null>(null);
  const [over, setOver] = useState<TaskStage | null>(null);
  const [error, setError] = useState("");
  const tasks = view.tasks.map((t) => {
    const stage = moves[t.id];
    return stage ? { ...t, stage } : t;
  });
  const open = tasks.find((t) => t.id === place.task);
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
          {t.description && (
            <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">
              {t.description}
            </span>
          )}
          {author && (
            <span className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <AuthorAvatar author={author} size={14} />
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
            No tasks yet. Ask a bot in a channel to create one, or add one here.
          </p>
        )}
        {layout === "board" ? (
          <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4">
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
                    "flex w-72 shrink-0 flex-col rounded-xl p-1.5 transition-colors",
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
                  <ul className="min-h-12 space-y-2 pt-1">{rows.map(card)}</ul>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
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
  const { go } = useTeam();
  const author = authorOf(view, task);
  const stage = STAGES.find((s) => s.id === task.stage) ?? STAGES[0];
  return (
    <aside
      aria-label="Task"
      className="flex w-96 shrink-0 flex-col border-l bg-card max-sm:absolute max-sm:inset-0 max-sm:z-10 max-sm:w-auto"
    >
      <div className="flex h-11 items-center gap-2 border-b px-4">
        <span className="flex-1 text-xs text-muted-foreground">Task</span>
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
  teamId,
  stage,
  onClose,
}: {
  teamId: string;
  stage: TaskStage;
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
              const r = await api.teamCommand(teamId, {
                kind: "task",
                title: String(f.get("title") ?? "").trim(),
                ...(description ? { description } : {}),
                stage,
              });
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
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              On the team’s board, in {STAGES.find((s) => s.id === stage)?.name}.
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-1.5 text-ui">
            Task title
            <Input name="title" required maxLength={120} />
          </label>
          <label className="grid gap-1.5 text-ui">
            Description
            <Textarea name="description" rows={3} maxLength={4000} />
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
              Create task
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PullsPage({ view }: { view: TeamView }) {
  const [state, setState] = useState<"open" | "merged">("open");
  const pulls = view.pulls.filter((p) => (state === "merged") === !!p.mergedAt);
  const repos = [...new Set(pulls.map((p) => p.repository))];
  const count = (merged: boolean) => view.pulls.filter((p) => !!p.mergedAt === merged).length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<GitPullRequest className="size-4 text-muted-foreground" />}
        title="Pull requests"
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-6 py-6">
          <p className="mb-4 text-ui text-muted-foreground">
            Pull requests shared with the team, by people’s bots. Merging one goes through the
            requester’s own machine.
          </p>
          <div
            role="tablist"
            aria-label="Pull request state"
            className="mb-5 inline-flex rounded-lg border p-0.5"
          >
            {(["open", "merged"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={state === s}
                onClick={() => setState(s)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-ui",
                  state === s ? "bg-muted text-foreground" : "text-muted-foreground",
                )}
              >
                {s === "open" ? (
                  <GitPullRequest className="size-3.5 text-[#3fb950]" />
                ) : (
                  <GitMerge className="size-3.5 text-[#a371f7]" />
                )}
                {s === "open" ? "Open" : "Merged"}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {count(s === "merged")}
                </span>
              </button>
            ))}
          </div>
          {repos.map((repo) => (
            <section
              key={repo}
              aria-label={repo}
              className="mb-4 overflow-hidden rounded-xl border"
            >
              <div className="flex items-center justify-between border-b bg-muted/50 px-4 py-2">
                <span className="text-ui font-semibold">{repo}</span>
                <span className="text-xs text-muted-foreground">
                  {pulls.filter((p) => p.repository === repo).length} {state}
                </span>
              </div>
              {pulls
                .filter((p) => p.repository === repo)
                .map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() =>
                      void openExternal(
                        "https://github.com/" + pr.repository + "/pull/" + pr.number,
                      )
                    }
                    className="flex w-full items-center gap-3 border-b px-4 py-2.5 text-left last:border-b-0 hover:bg-muted/40"
                  >
                    {pr.mergedAt ? (
                      <GitMerge className="size-4 shrink-0 text-[#a371f7]" />
                    ) : (
                      <GitPullRequest className="size-4 shrink-0 text-[#3fb950]" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{pr.title}</span>
                      <span className="text-xs text-muted-foreground">
                        #{pr.number}
                        {pr.mergedAt &&
                          " · merged " +
                            new Date(pr.mergedAt).toLocaleDateString([], {
                              month: "short",
                              day: "numeric",
                            })}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      Open on GitHub
                      <ExternalLink className="size-3.5" />
                    </span>
                  </button>
                ))}
            </section>
          ))}
          {!pulls.length && (
            <p className="text-ui text-muted-foreground">
              {state === "open"
                ? "No open pull requests shared yet. Ask a bot to share one with the team."
                : "No merged pull requests yet."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ArtifactsPage({ view }: { view: TeamView }) {
  const [reading, setReading] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader icon={<Box className="size-4 text-muted-foreground" />} title="Artifacts" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-6 py-6">
          <p className="mb-5 text-ui text-muted-foreground">
            Previews, pages and notes from the team’s chats. A link opens with the access its own
            host requires.
          </p>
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
                        <Button size="sm" variant="outline" onClick={() => void openExternal(url)}>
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
        </div>
      </div>
    </div>
  );
}
