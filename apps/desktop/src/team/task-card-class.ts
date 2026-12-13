import { cn } from "cn";

/**
 * A task on the board or in the list, as the design system draws it: on the board a raised card
 * with the 16px radius and no outline or shadow; in the list a 36px row with no line between rows.
 * The open task has the 1px ink edge; a task dragged over shows where it lands.
 */
export function taskCardClass({
  list,
  open = false,
  over = false,
}: {
  list: boolean;
  open?: boolean;
  over?: boolean;
}) {
  return cn(
    "group/task relative min-w-0",
    "transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) ease-ds-standard",
    list
      ? "rounded-ds-md hover:bg-fill-hover"
      : "rounded-ds-lg bg-surface-raised hover:ring-1 hover:ring-border-default",
    open && "ring-1 ring-focus hover:ring-focus",
    over && "border-t-2 border-t-focus",
  );
}
