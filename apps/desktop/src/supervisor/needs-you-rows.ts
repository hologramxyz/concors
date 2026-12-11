import type { WorkspaceSnapshot } from "@concors/protocol";
import { reviewKey, type OverviewRow } from "./overview-model";
import { useNeedsYou } from "./use-overview";

/**
 * What waits on the person, newest first, from the shared source every count reads (see
 * `useNeedsYou`): the review dialog steps through them.
 */
export function useNeedsYouRows(workspace: WorkspaceSnapshot | null): OverviewRow[] {
  return useNeedsYou(workspace);
}

export const needsYouLine = (count: number) => `${count} ${count === 1 ? "needs" : "need"} you`;

/** Which Needs you item the card shows, and those after it, to show if it is answered. */
export interface ReviewState {
  key: string;
  following: string[];
  /** How the person reached it from the one before, so it slides in from that side. */
  direction?: "next" | "previous" | undefined;
  /**
   * The order of the list it was opened from, as review keys: the dialog steps through the items
   * in that order, so line 2 of 3 opens "2 of 3".
   */
  order?: string[] | undefined;
}

/**
 * What waits, in the order of the list on screen: the keys given first, in their order, then any
 * other waiting item in its own order. Keys no longer waiting are left out.
 */
export function orderedRows(
  rows: readonly OverviewRow[],
  order?: readonly string[],
): OverviewRow[] {
  if (!order?.length) return [...rows];
  const byKey = new Map(rows.map((row) => [reviewKey(row), row]));
  const listed = order.flatMap((key) => byKey.get(key) ?? []);
  return [...listed, ...rows.filter((row) => !listed.includes(row))];
}

/**
 * Opens the card on an item, or closes it when that item already shows. `order` is the list it
 * was opened from; without one, `rows` keep their own.
 */
export function toggleReview(
  review: ReviewState | null,
  rows: readonly OverviewRow[],
  key: string,
  order?: readonly string[],
): ReviewState | null {
  if (review?.key === key) return null;
  const keys = orderedRows(rows, order).map(reviewKey);
  return {
    key,
    following: keys.slice(keys.indexOf(key) + 1),
    ...(order?.length ? { order: [...order] } : {}),
  };
}
