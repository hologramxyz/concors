import type { TeamView } from "@concors/api-client";
import { cn } from "cn";
import { AuthorAvatar, StageIcon } from "./parts";
import { taskKey, type Task } from "./tasks";
import { PriorityIcon, TaskMeta } from "./task-meta";

/** What a task card shows, as the button that opens the task. */
export function TaskCardButton({
  task: t,
  list,
  member,
  showStage,
  childrenTasks,
  onClick,
}: {
  task: Task;
  list: boolean;
  member: TeamView["members"][number] | undefined;
  /** The stage icon beside the title; a board grouped by stage leaves it to the column. */
  showStage: boolean;
  childrenTasks: Task[];
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "flex w-full min-w-0 rounded-[inherit] text-left outline-none focus-visible:ring-1 focus-visible:ring-focus",
        list
          ? "min-h-(--ds-size-row) items-center gap-ds-2 py-ds-1 pr-9 pl-ds-2"
          : "flex-col gap-ds-2 p-ds-3",
      )}
      onClick={onClick}
    >
      <span
        className={cn(
          "flex items-center gap-ds-2 text-xs font-medium text-fg-secondary",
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
          "flex min-w-0 items-start gap-ds-2 text-ui leading-5 font-medium",
          list ? "flex-1" : "w-full",
        )}
      >
        {(showStage || list) && <StageIcon className="mt-0.5" stage={t.stage} />}
        <span className={cn(list ? "truncate" : "line-clamp-3 wrap-anywhere")}>{t.title}</span>
      </span>
      <TaskMeta task={t} inline={list} childrenTasks={childrenTasks} />
      {list && member && (
        <span title={member.name}>
          <AuthorAvatar author={{ kind: "person", ...member }} size={19} />
        </span>
      )}
    </button>
  );
}
