import { useState } from "react";
import type { TaskStage } from "@concors/api-client";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { STAGES, useTeam } from "./state";

import {
  priorities,
  priorityName,
  taskKey,
  type Priority,
  type Task,
  type TaskDraft,
} from "./tasks";
// A select drawn as a field (components/ui/input.tsx): a faint fill inside a 3:1 outline.
const selectClass =
  "border-border-field focus:border-border-field-focus h-8 min-w-0 rounded-ds-sm border bg-fill-control px-ds-2 text-sm text-fg-primary outline-none hover:bg-fill-active focus-visible:border-focus";
export function TaskEditor({
  task,
  initial,
  onClose,
}: {
  task?: Task | undefined;
  initial?: TaskDraft;
  onClose: () => void;
}) {
  const { data, go, team } = useTeam();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Compare to the version at open, even while live refreshes arrive.
  const [base] = useState<TaskDraft>(() => task ?? initial ?? {});
  const parent = data.data?.tasks.find((t) => t.id === base.parentId);
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <form
          className="grid min-w-0 grid-cols-1 gap-3 text-ui"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.requestSubmit();
            }
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!team || busy) return;
            const f = new FormData(e.currentTarget);
            const val = (key: string) => String(f.get(key) ?? "").trim();
            const values = {
              title: val("title"),
              description: val("description"),
              assigneeId: val("assignee") || null,
              stage: val("stage") as TaskStage,
              priority: val("priority") as Priority,
              dueDate: val("due") || null,
              estimate: val("estimate") ? Number(val("estimate")) : null,
              labels: [
                ...new Set(
                  val("labels")
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                ),
              ],
            };
            if (!values.title) return setError("Enter a title");
            if (values.labels.length > 10 || values.labels.some((s) => s.length > 32))
              return setError("Use up to 10 labels of 32 characters each.");
            setBusy(true);
            setError("");
            try {
              const snapshot = {
                priority: "none",
                labels: [],
                ...base,
                description: base.description ?? "",
                assigneeId: base.assigneeId ?? null,
                dueDate: base.dueDate ?? null,
                estimate: base.estimate ?? null,
              };
              const changes = Object.fromEntries(
                Object.entries(values).filter(
                  ([key, value]) =>
                    JSON.stringify(snapshot[key as keyof TaskDraft]) !== JSON.stringify(value),
                ),
              );
              if (task && !Object.keys(changes).length) {
                onClose();
                return;
              }
              const result = await api.teamCommand(
                team.id,
                task
                  ? { kind: "update_task", id: task.id, ...changes }
                  : { kind: "task", ...values, parentId: base.parentId },
              );
              await data.refresh();
              onClose();
              go("tasks", undefined, result.id);
            } catch (err) {
              setError(describeAuthError(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{task ? "Edit task" : parent ? "New subtask" : "New task"}</DialogTitle>
            <DialogDescription>
              {parent
                ? taskKey(parent) + " / " + parent.title
                : "Visible to everyone on the team board."}
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-1.5">
            Task title
            <Input
              defaultValue={base.title}
              name="title"
              placeholder="What needs doing?"
              maxLength={120}
              required
            />
          </label>
          <label className="grid gap-1.5">
            Description
            <Textarea
              className="min-w-0 resize-y"
              defaultValue={base.description ?? ""}
              name="description"
              placeholder="Add context, links, or acceptance criteria…"
              maxLength={4000}
              rows={3}
            />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5">
              Status
              <select name="stage" className={selectClass} defaultValue={base.stage ?? "todo"}>
                {STAGES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5">
              Priority
              <select
                name="priority"
                className={selectClass}
                defaultValue={base.priority ?? "none"}
              >
                {priorities.map((p) => (
                  <option value={p} key={p}>
                    {priorityName[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5">
              Assignee
              <select name="assignee" className={selectClass} defaultValue={base.assigneeId ?? ""}>
                <option value="">Unassigned</option>
                {base.assigneeId && !data.data?.members.some((m) => m.id === base.assigneeId) && (
                  <option value={base.assigneeId}>Former member</option>
                )}
                {data.data?.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5">
              Estimate
              <Input
                name="estimate"
                type="number"
                min={0}
                max={100}
                placeholder="Points"
                defaultValue={base.estimate ?? ""}
              />
            </label>
            <label className="grid gap-1.5">
              Due date
              <Input
                className="block min-w-0"
                name="due"
                type="date"
                defaultValue={base.dueDate ?? ""}
              />
            </label>
            <label className="grid gap-1.5">
              Labels
              <Input
                name="labels"
                placeholder="Design, Bug"
                defaultValue={base.labels?.join(", ")}
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-status-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" disabled={busy} variant="ghost" onClick={onClose}>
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
