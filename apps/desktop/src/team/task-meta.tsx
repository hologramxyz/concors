import { CalendarDays, Diamond, Ellipsis, GitFork, MessageSquare } from "lucide-react";
import { cn } from "cn";
import { priorityName, type Priority, type Task } from "./tasks";

/**
 * A task's priority on the icon system's 24 grid at 14px: three bars rising (the ones above the
 * priority faint), an ellipsis for none, and for urgent an exclamation on a danger circle. The
 * exclamation is solid, its bar and dot spanning 6 to 18, so its ink sits on the circle's exact
 * centre at every size.
 */
export function PriorityIcon({ priority = "none" }: { priority?: Priority | undefined }) {
  return (
    <span
      role="img"
      aria-label={priorityName[priority]}
      title={priorityName[priority]}
      data-priority-icon={priority}
      className="inline-flex size-ds-icon-sm shrink-0 items-center justify-center"
    >
      {priority === "urgent" ? (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-ds-icon-sm">
          <circle cx="12" cy="12" r="10" fill="var(--ds-status-danger-mark)" />
          <g data-urgent-mark="" fill="var(--ds-text-on-action)">
            <rect x="10.75" y="6" width="2.5" height="7.5" rx="1.25" />
            <circle cx="12" cy="16.5" r="1.5" />
          </g>
        </svg>
      ) : priority === "none" ? (
        <Ellipsis className="size-ds-icon-sm text-fg-secondary" />
      ) : (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-ds-icon-sm">
          {[7, 14, 21].map((height, index) => (
            <rect
              key={height}
              x={2 + index * 7.5}
              y={22.5 - height}
              width="5"
              height={height}
              rx="1"
              fill="currentColor"
              opacity={index >= { low: 1, medium: 2, high: 3 }[priority] ? 0.2 : 1}
            />
          ))}
        </svg>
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
          <Diamond size={12} />
          {t.estimate}
        </span>
      )}
    </span>
  );
}
