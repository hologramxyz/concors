import type { PersonalTask } from "./work";

// Separate machines can restore identical session, turn and pending request IDs.
export function reviewKey({ agent, machine }: PersonalTask & { machine?: string }) {
  return JSON.stringify([
    machine,
    agent.id,
    agent.pending[0]?.id ?? null,
    agent.turnId,
    agent.queuePaused ? agent.queue?.[0]?.id : null,
  ]);
}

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
export function orderedRows<T extends PersonalTask>(
  rows: readonly T[],
  order?: readonly string[],
): T[] {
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
  rows: readonly PersonalTask[],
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

/** Keep the order of the originating Board or List even if a newer update moves a card. */
export function currentReview(rows: PersonalTask[], review: ReviewState | null) {
  if (!review || !rows.length) return null;
  const keys = rows.map(reviewKey);
  if (keys.includes(review.key)) return review;
  const next = review.following.find((key) => keys.includes(key)) ?? keys[0];
  return next
    ? {
        key: next,
        following: keys.slice(keys.indexOf(next) + 1),
        direction: "next" as const,
        order: review.order,
      }
    : null;
}
