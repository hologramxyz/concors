import { useRef, useState } from "react";
import { z } from "zod";
import type { TeamCommand, TeamView } from "@concors/api-client";
import { Archive, ArchiveRestore, ArrowUp, Plus, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { PaneHeader, PaneHeaderButton } from "@/components/ui/pane-header";
import { fieldBoxEdge } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { useApiResource } from "@/data/api-resource";
import { AuthorAvatar, MentionText, StageIcon } from "./parts";
import { useTeam, useTeamDraft, authorOf, STAGES } from "./state";
import { TaskEditor } from "./task-editor";
import { taskKey, priorities, priorityName, type Task } from "./tasks";
import { LabelChip, PriorityIcon } from "./task-meta";
import { mentionCandidates, useMentions } from "./mentions";

const notes = z.object({
  comments: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      userId: z.string().nullable(),
      botId: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  nextOffset: z.number().nullable(),
});
function Discussion({ task, view, teamId }: { task: Task; view: TeamView; teamId: string }) {
  const { data, user } = useTeam();
  // Opening the bot chat unmounts the board. Keep unsent comments scoped to this task.
  const [draft, setText, clearDraft] = useTeamDraft(teamId, "task:" + task.id, null);
  const text = draft?.text ?? "";
  const field = useRef<HTMLTextAreaElement>(null);
  // The board is the whole team's, so anyone on it, and any bot, can be mentioned.
  const mentions = useMentions({
    draft: text,
    onDraft: setText,
    input: field,
    candidates: mentionCandidates(view.members, view.bots, user),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const count = task.commentCount ?? 0;
  const page = useApiResource(
    "task-comments:" + teamId + ":" + task.id + ":" + count + ":" + offset,
    async () =>
      notes.parse(await api.teamKanban(teamId, { action: "comments", id: task.id, offset })),
    { enabled: count > 0 },
  );
  return (
    <section className="grid gap-3 border-t pt-4">
      <div className="flex items-center gap-2">
        <h4 className="flex-1 font-medium">
          Comments <span className="text-fg-secondary">{count || ""}</span>
        </h4>
        {page.data?.nextOffset != null && (
          <Button variant="ghost" size="md" onClick={() => setOffset(offset + 10)}>
            Older
          </Button>
        )}
        {offset > 0 && (
          <Button variant="ghost" size="md" onClick={() => setOffset(offset - 10)}>
            Newer
          </Button>
        )}
      </div>
      {page.error != null && (
        <button onClick={() => void page.refresh()}>Retry loading comments</button>
      )}
      {page.data?.comments
        .slice()
        .reverse()
        .map((note) => {
          const author = authorOf(view, note);
          return (
            <div key={note.id} className="flex items-start gap-2">
              <AuthorAvatar author={author} size={22} />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center gap-2 font-medium">
                  {author?.name ?? "Former member"}
                  <time className="text-xs font-normal text-fg-secondary">
                    {new Date(note.createdAt).toLocaleString(undefined, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </time>
                </div>
                <div className="wrap-anywhere whitespace-pre-wrap">
                  <MentionText view={view} text={note.text} />
                </div>
              </div>
            </div>
          );
        })}
      <form
        className={cn("relative flex items-end gap-ds-1 rounded-ds-sm p-ds-1", fieldBoxEdge)}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!draft || !text.trim() || busy) return;
          setBusy(true);
          setError("");
          try {
            await api.teamKanban(teamId, { action: "comment", id: task.id, comment: text.trim() });
            clearDraft(draft);
            setOffset(0);
            await data.refresh();
          } catch (err) {
            setError(describeAuthError(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {mentions.menu}
        <Textarea
          ref={field}
          aria-label="Add a comment"
          disabled={busy}
          maxLength={4000}
          placeholder="Leave a comment…"
          rows={2}
          className="min-h-12 border-0 bg-transparent disabled:opacity-100"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            mentions.changed(e.target.selectionStart);
          }}
          onSelect={mentions.sync}
          onClick={mentions.sync}
          onKeyDown={(e) => {
            if (mentions.keyDown(e)) return;
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
              e.currentTarget.form?.requestSubmit();
          }}
        />
        <Button
          type="submit"
          aria-label="Post comment"
          size="icon-sm"
          disabled={!text.trim() || busy}
        >
          <ArrowUp />
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-status-danger">
          {error}
        </p>
      )}
    </section>
  );
}

export function TaskPanel({
  task,
  view,
  change,
  teamId,
}: {
  task: Task;
  view: TeamView;
  teamId: string;
  change: (command: TeamCommand) => void;
}) {
  const { go } = useTeam();
  const [modal, setModal] = useState<"edit" | "child" | null>(null);
  const author = authorOf(view, task);
  const parent = view.tasks.find((t) => t.id === task.parentId);
  const children = view.tasks.filter((t) => t.parentId === task.id && !t.archivedAt);
  const assignee = view.members.find((m) => m.id === task.assigneeId);
  const open = (id: string) => go("tasks", undefined, id);
  const archive = task.archivedAt ? "Restore task" : "Archive task";
  return (
    <aside
      aria-label="Task"
      className="flex w-[min(420px,45%)] shrink-0 flex-col border-l border-border-subtle bg-surface-raised text-ui max-sm:absolute max-sm:inset-0 max-sm:z-10 max-sm:w-auto"
    >
      <PaneHeader>
        <span className="flex flex-1 gap-ds-2 px-ds-1 text-ui text-fg-secondary">
          {taskKey(task)}
          {task.archivedAt && <span>Archived</span>}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setModal("edit")}>
          Edit task
        </Button>
        <PaneHeaderButton
          title={archive}
          aria-label={archive}
          onClick={() => change({ kind: "update_task", id: task.id, archived: !task.archivedAt })}
        >
          {task.archivedAt ? <ArchiveRestore /> : <Archive />}
        </PaneHeaderButton>
        <PaneHeaderButton aria-label="Close task" onClick={() => go("tasks")}>
          <X />
        </PaneHeaderButton>
      </PaneHeader>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <div>
          {parent && (
            <button
              className="mb-ds-2 w-full truncate rounded-ds-sm text-left text-xs text-fg-secondary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-focus"
              onClick={() => open(parent.id)}
            >
              {taskKey(parent)} / {parent.title}
            </button>
          )}
          <h3 className="ds-page-title wrap-anywhere">{task.title}</h3>
          {task.description && (
            <div className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-wrap">
              <MentionText text={task.description} view={view} />
            </div>
          )}
        </div>
        <dl className="grid grid-cols-[90px_1fr] items-center gap-x-2 gap-y-1.5 [&_dt]:text-fg-secondary">
          <dt>Status</dt>
          <dd>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="-ml-2" variant="ghost" size="md">
                  <StageIcon stage={task.stage} />
                  {STAGES.find((s) => s.id === task.stage)?.name}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {STAGES.map((s) => (
                  <DropdownMenuItem
                    key={s.id}
                    onSelect={() => change({ kind: "move_task", id: task.id, stage: s.id })}
                  >
                    <StageIcon stage={s.id} />
                    {s.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </dd>
          <dt>Priority</dt>
          <dd>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="-ml-2" variant="ghost" size="md">
                  <PriorityIcon priority={task.priority} />
                  {priorityName[task.priority ?? "none"]}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {priorities.map((p) => (
                  <DropdownMenuItem
                    key={p}
                    onSelect={() => change({ kind: "update_task", id: task.id, priority: p })}
                  >
                    <PriorityIcon priority={p} />
                    {priorityName[p]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </dd>
          <dt>Assignee</dt>
          <dd className="min-w-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="-ml-2 max-w-full" variant="ghost" size="md">
                  {assignee && <AuthorAvatar author={{ ...assignee, kind: "person" }} size={18} />}
                  <span className="truncate">
                    {assignee?.name ?? (task.assigneeId ? "Former member" : "Unassigned")}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem
                  onSelect={() => change({ kind: "update_task", id: task.id, assigneeId: null })}
                >
                  Unassigned
                </DropdownMenuItem>
                {view.members.map((m) => (
                  <DropdownMenuItem
                    key={m.id}
                    onSelect={() => change({ kind: "update_task", id: task.id, assigneeId: m.id })}
                  >
                    {m.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </dd>
          <dt>Due date</dt>
          <dd>
            <input
              className="h-7 w-full max-w-36 rounded bg-transparent"
              type="date"
              aria-label="Set due date"
              key={task.dueDate}
              defaultValue={task.dueDate ?? ""}
              onBlur={(e) => {
                const dueDate = e.target.value || null;
                if (dueDate !== (task.dueDate ?? null))
                  change({ kind: "update_task", id: task.id, dueDate });
              }}
            />
          </dd>
          <dt>Estimate</dt>
          <dd>
            <button className="py-1 hover:underline" onClick={() => setModal("edit")}>
              {task.estimate != null ? task.estimate + " points" : "Add estimate"}
            </button>
          </dd>
          <dt>Labels</dt>
          <dd>
            <button className="flex flex-wrap gap-1 py-1" onClick={() => setModal("edit")}>
              {task.labels?.length
                ? task.labels.map((l) => <LabelChip key={l} label={l} />)
                : "Add labels"}
            </button>
          </dd>
        </dl>
        {!task.parentId && (
          <section className="border-t pt-3">
            <div className="flex items-center">
              <h4 className="flex-1 font-medium">Subtasks</h4>
              {!task.archivedAt && (
                <Button variant="ghost" size="md" onClick={() => setModal("child")}>
                  <Plus />
                  Add subtask
                </Button>
              )}
            </div>
            {children.map((c) => (
              <button
                key={c.id}
                className="-mx-ds-2 flex min-h-(--ds-size-menu-item) w-[calc(100%+16px)] items-center gap-ds-2 rounded-ds-md px-ds-2 text-left outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                onClick={() => open(c.id)}
              >
                <StageIcon stage={c.stage} />
                <span className="truncate">{c.title}</span>
              </button>
            ))}
          </section>
        )}
        <Discussion task={task} view={view} teamId={teamId} />
        {author && (
          <div className="flex items-center gap-ds-2 text-xs text-fg-secondary">
            <AuthorAvatar author={author} size={16} />
            <span>Created by {author.name}</span>
            {task.createdAt && <span>{new Date(task.createdAt).toLocaleDateString()}</span>}
          </div>
        )}
      </div>
      {modal && (
        <TaskEditor
          task={modal === "edit" ? task : undefined}
          initial={{ parentId: task.id }}
          onClose={() => setModal(null)}
        />
      )}
    </aside>
  );
}
