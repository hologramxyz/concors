// A Devin session as a Tasks row or card: the same places as a chat's, without its actions.
import { ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import { shortAge } from "@/lib/format-date";
import { openExternal } from "@/tauri";
import { BotAvatar } from "@/team/avatars";
import { taskCardClass } from "@/team/task-card-class";
import { devinSummary, type DevinTask } from "./devin-tasks";

export function DevinTaskCard({
  task,
  list,
  now,
}: {
  task: DevinTask;
  list: boolean;
  now: number;
}) {
  const name = task.owner?.name ?? "Devin";
  const summary = devinSummary(task);
  const owner = (
    <span data-task-owner="" className="flex min-w-0 items-center gap-ds-2" title={name}>
      <span className="flex shrink-0">
        <BotAvatar name={name} appearance={task.owner?.appearance} size={16} />
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
  const time = <time dateTime={task.updatedAt}>{shortAge(task.updatedAt, now)}</time>;
  const focus =
    "min-w-0 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-1 focus-visible:after:ring-focus focus-visible:after:ring-inset";
  const open = () => void openExternal(task.url).catch(() => undefined);
  const label = `Open in Devin: ${task.title}`;
  if (list)
    return (
      <article
        data-devin-session=""
        className={cn(
          taskCardClass({ list: true }),
          "flex items-center gap-ds-2 px-ds-3 py-ds-2 text-ui",
        )}
      >
        <button
          type="button"
          aria-label={label}
          onClick={open}
          className={cn(
            focus,
            "grid flex-1 grid-cols-[min(30%,4*var(--ds-size-control-lg))_minmax(0,1fr)_auto] items-center gap-x-ds-3 gap-y-ds-1 after:rounded-ds-sm",
            "@3xl:grid-cols-[calc(4*var(--ds-size-control-lg))_min(28%,8*var(--ds-size-control-lg))_minmax(0,1fr)_fit-content(min(20%,5*var(--ds-size-control-lg)))_var(--task-age-width,var(--ds-size-control))]",
          )}
        >
          {owner}
          <span
            data-task-title=""
            className="col-start-2 row-start-1 truncate font-semibold"
            title={task.title}
          >
            {task.title}
          </span>
          <span
            data-task-summary=""
            className="col-start-2 row-start-2 truncate text-xs text-fg-secondary empty:hidden @3xl:col-start-3 @3xl:row-start-1"
          >
            {summary}
          </span>
          <span className="col-start-2 row-start-3 flex min-w-0 items-center text-fg-secondary @3xl:col-start-4 @3xl:row-start-1 @3xl:justify-end">
            <ArrowUpRight className="size-ds-icon-xs" />
          </span>
          <span className="col-start-3 row-start-1 text-right text-xs text-fg-secondary tabular-nums @3xl:col-start-5">
            {time}
          </span>
        </button>
        {/* A chat's row ends in its dismiss button. The same width here keeps the columns in line. */}
        <span aria-hidden className="size-(--ds-size-control-sm) shrink-0" />
      </article>
    );
  return (
    <article
      data-devin-session=""
      className={cn(taskCardClass({ list: false }), "flex flex-col gap-ds-2 p-ds-3 text-ui")}
    >
      <button
        type="button"
        aria-label={label}
        onClick={open}
        className={cn(focus, "flex flex-col gap-ds-2 after:rounded-ds-md")}
      >
        <span className="flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary">
          {owner}
          <ArrowUpRight className="ml-auto size-ds-icon-xs shrink-0" />
        </span>
        <span className="line-clamp-2 font-medium wrap-anywhere" title={task.title}>
          {task.title}
        </span>
        {summary && <span className="min-w-0 text-xs wrap-anywhere">{summary}</span>}
      </button>
      <span className="pointer-events-none ml-auto text-xs text-fg-secondary tabular-nums">
        {time}
      </span>
    </article>
  );
}
