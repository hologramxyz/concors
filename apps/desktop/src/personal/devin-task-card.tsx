// A connected bot's work as a Tasks row or card: the same places as a chat's, without its actions.
// A Devin session opens in Devin and says so with an arrow. A task known only by
// its message, Grok's or a prompt-connected Devin's, opens its Concors chat.
import { ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import { shortAge } from "@/lib/format-date";
import { openExternal } from "@/tauri";
import { BotAvatar } from "@/team/avatars";
import { useTeam } from "@/team/state";
import { taskCardClass } from "@/team/task-card-class";
import type { Properties } from "./task-view";
import { devinSummary, type DevinTask } from "./devin-tasks";

export function DevinTaskCard({
  task,
  properties,
  list,
  now,
}: {
  task: DevinTask;
  properties: Properties;
  list: boolean;
  now: number;
}) {
  const { goSolo } = useTeam();
  const name = task.owner?.name ?? task.agent;
  const summary = properties.Summary ? devinSummary(task) : "";
  const owner = properties.Agent && (
    <span data-task-owner="" className="flex min-w-0 items-center gap-ds-2" title={name}>
      <span className="flex shrink-0">
        <BotAvatar name={name} appearance={task.owner?.appearance} size={16} />
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
  const time = properties.Age && (
    <time dateTime={task.updatedAt}>{shortAge(task.updatedAt, now)}</time>
  );
  const focus =
    "min-w-0 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-1 focus-visible:after:ring-focus focus-visible:after:ring-inset";
  const { url, roomId } = task;
  const open = () => {
    if (url) void openExternal(url).catch(() => undefined);
    else if (roomId) goSolo("room", roomId);
  };
  // Said before what the row shows, so its name still holds every word on it.
  const label = <span className="sr-only">{url ? "Open in Devin" : "Open chat"} </span>;
  const away = (className: string) => url && <ArrowUpRight className={className} />;
  if (list)
    return (
      <article
        data-devin-session=""
        data-agent={task.agent}
        className={cn(
          taskCardClass({ list: true }),
          "mobile-task-row flex items-center gap-ds-2 px-ds-3 py-ds-2 text-ui",
        )}
      >
        <button
          type="button"
          onClick={open}
          className={cn(
            focus,
            "grid flex-1 grid-cols-[min(30%,4*var(--ds-size-control-lg))_minmax(0,1fr)_auto] items-center gap-x-ds-3 gap-y-ds-1 after:rounded-ds-sm",
            // A working chat's row keeps room for its running time; the columns before it line up.
            task.stage === "Working" && "[--task-age-width:calc(2*var(--ds-size-control-lg))]",
            "@3xl:grid-cols-[calc(4*var(--ds-size-control-lg))_min(28%,8*var(--ds-size-control-lg))_minmax(0,1fr)_fit-content(min(20%,5*var(--ds-size-control-lg)))_var(--task-age-width,var(--ds-size-control))]",
          )}
        >
          {label}
          {owner}
          <span
            data-task-title=""
            className={cn(
              "col-start-2 row-start-1 truncate font-semibold",
              // With no line beside it, the title has that room too.
              !summary && "@3xl:col-end-4",
            )}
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
          <span className="hidden min-w-0 items-center text-fg-secondary @3xl:col-start-4 @3xl:row-start-1 @3xl:flex @3xl:justify-end">
            {away("size-ds-icon-xs")}
          </span>
          <span className="col-start-3 row-start-1 flex items-center justify-end gap-ds-1 text-xs text-fg-secondary tabular-nums @3xl:col-start-5">
            {/* A narrow row has no line to spare for the arrow alone, so it sits by the time. */}
            {away("size-ds-icon-xs @3xl:hidden")}
            {time}
          </span>
        </button>
        {/* A chat's row ends in its dismiss button. The same box here keeps the columns in line.
            On a phone's narrow list that button sits under the age, so there the box is gone. */}
        <span
          aria-hidden
          className="mobile-tap-target mobile-task-row-end size-(--ds-size-control-sm) shrink-0"
        />
      </article>
    );
  return (
    <article
      data-devin-session=""
      data-agent={task.agent}
      className={cn(taskCardClass({ list: false }), "flex flex-col gap-ds-2 p-ds-3 text-ui")}
    >
      <button
        type="button"
        onClick={open}
        className={cn(focus, "flex flex-col gap-ds-2 after:rounded-ds-md")}
      >
        {label}
        <span className="flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary">
          {owner}
          {away("ml-auto size-ds-icon-xs shrink-0")}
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
