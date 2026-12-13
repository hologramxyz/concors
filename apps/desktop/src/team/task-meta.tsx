import { CalendarDays, Diamond, Ellipsis, GitFork, MessageSquare } from "lucide-react";
import { cn } from "cn";
import { priorityName, type Priority, type Task } from "./tasks";

export function PriorityIcon({ priority = "none" }: { priority?: Priority | undefined }) {
  return (
    <span
      role="img"
      aria-label={priorityName[priority]}
      title={priorityName[priority]}
      className="inline-flex size-3.5 shrink-0 items-end justify-center gap-0.5"
    >
      {priority === "urgent" ? (
        <span className="size-3.5 rounded-ds-sm bg-status-danger text-center text-xs leading-[14px] font-bold text-on-action">
          !
        </span>
      ) : priority === "none" ? (
        <Ellipsis className="size-3.5 text-fg-secondary" />
      ) : (
        [4, 8, 12].map((h, i) => (
          <span
            key={h}
            className={cn(
              "w-[3px] rounded-[1px] bg-current",
              i >= { low: 1, medium: 2, high: 3 }[priority] && "opacity-20",
            )}
            style={{ height: h }}
          />
        ))
      )}
    </span>
  );
}
/** A label: a faint pill, neutral, as colour is kept for what means something. */
export function LabelChip({ label }: { label: string }) {
  return (
    <span className="inline-flex min-w-0 items-center rounded-ds-pill bg-fill-control px-ds-2 text-xs leading-[20px] text-fg-primary">
      <span className="truncate">{label}</span>
    </span>
  );
}

export function TaskMeta({
  task: t,
  childrenTasks,
  inline,
}: {
  task: Task;
  childrenTasks: Task[];
  inline: boolean;
}) {
  const due = t.dueDate ? new Date(t.dueDate + "T00:00:00") : null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const late = due && due < now && t.stage !== "done";
  if (!due && !t.commentCount && t.estimate == null && !t.labels?.length && !childrenTasks.length)
    return null;
  return (
    <span
      className={cn(
        "flex items-center gap-x-ds-2 gap-y-ds-1 text-xs text-fg-secondary",
        inline ? "shrink-0" : "flex-wrap",
      )}
    >
      {!!t.labels?.length && (
        <span className={cn("flex min-w-0 flex-wrap gap-1", inline && "max-lg:hidden")}>
          {t.labels.slice(0, inline ? 1 : 2).map((l) => (
            <LabelChip key={l} label={l} />
          ))}
          {t.labels.length > (inline ? 1 : 2) && <span>+{t.labels.length - (inline ? 1 : 2)}</span>}
        </span>
      )}
      {due && (
        <time
          dateTime={t.dueDate ?? undefined}
          className={cn("inline-flex items-center gap-1", late && "text-status-danger")}
          title={late ? "Overdue" : (t.dueDate ?? "")}
        >
          <CalendarDays size={12} />
          {due.getTime() === now.getTime()
            ? "Today"
            : due.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        </time>
      )}
      {childrenTasks.length > 0 && (
        <span className="inline-flex items-center gap-1">
          <GitFork size={12} />
          {childrenTasks.filter((c) => c.stage === "done").length}/{childrenTasks.length}
        </span>
      )}
      {!!t.commentCount && (
        <span className="inline-flex items-center gap-1">
          <MessageSquare size={12} />
          {t.commentCount}
        </span>
      )}
      {t.estimate != null && (
        <span
          className={cn("inline-flex items-center gap-1", !inline && "ml-auto")}
          title="Estimate"
        >
          <Diamond size={11} />
          {t.estimate}
        </span>
      )}
    </span>
  );
}
