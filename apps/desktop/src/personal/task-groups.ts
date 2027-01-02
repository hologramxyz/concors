import type { TaskGroup } from "./work";

/**
 * How one Status group presents itself, decided apart from the page so it can be tested.
 * It does not pick the rows: the page still owns which tasks a group lists.
 */
export function groupShape({
  list,
  status,
  rows,
  inactive = 0,
  busy = false,
}: {
  list: boolean;
  status: TaskGroup | undefined;
  /** What the count says: for Needs you, only what waits now. */
  rows: number;
  /** Needs-you tasks untouched for a week, kept out of the count. */
  inactive?: number;
  /** Whether anything is in progress. */
  busy?: boolean;
}) {
  const waiting = status === "Needs you";
  const held = waiting ? inactive : 0;
  return {
    // An empty In progress says nothing the other two groups do not.
    hidden: list && status === "In progress" && rows === 0,
    // A header that opens nothing is a label, not a button.
    folds: list && rows + held > 0,
    // Said once: on the header while nothing else waits, else on a line under the waiting rows.
    // A board column has no header to press, so it always keeps the line.
    inactive: held === 0 ? null : list && rows === 0 ? ("header" as const) : ("line" as const),
    caughtUp: list && waiting && rows === 0 && held === 0 && !busy,
  };
}
