import type { PersonalTask } from "./work";

/** Overview reviews one card per session, oldest first. The board lists the newest first. */
export function reviewQueue(rows: readonly PersonalTask[]) {
  return rows.filter((row) => row.stage === "Needs you").reverse();
}

export function reviewKey({ agent }: PersonalTask) {
  return JSON.stringify([agent.id, agent.pending[0]?.id ?? null, agent.turnId]);
}

export interface Review {
  key: string;
  following: string[];
  direction?: "previous" | "next";
}

export function reviewAt(
  queue: PersonalTask[],
  task: PersonalTask,
  direction?: Review["direction"],
): Review {
  const key = reviewKey(task);
  const keys = queue.map(reviewKey);
  return { key, following: keys.slice(keys.indexOf(key) + 1), ...(direction && { direction }) };
}

/** Keep the current request stable through reordering. If answered here or elsewhere, prefer
 * the next surviving item from the original order, wrapping to the oldest remaining one. */
export function currentReview(queue: PersonalTask[], review: Review | null) {
  if (!review || !queue.length) return null;
  const waiting = new Map(queue.map((row) => [reviewKey(row), row]));
  if (waiting.has(review.key)) return review;
  const key = review.following.find((id) => waiting.has(id));
  const next = (key && waiting.get(key)) || queue[0];
  return next ? reviewAt(queue, next, "next") : null;
}
