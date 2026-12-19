import type { PersonalTask } from "./work";

export type Dismissals = ReadonlyMap<string, string>;
const limit = 500;

/** Only hide this turn. A new request for permission must surface even mid-turn.
 * Persist opaque IDs, never prompts, task names or permission payloads. */
export function activityKey({ agent, stage }: PersonalTask) {
  return JSON.stringify([
    agent.turnId ?? agent.turnStartedAt ?? agent.updatedAt,
    stage === "Needs you" ? agent.status : null,
    agent.pending.map((pending) => pending.id),
    agent.queuePaused ?? false,
  ]);
}

export function readDismissals(raw: string | null): Dismissals {
  try {
    const entries: unknown = JSON.parse(raw ?? "[]");
    if (Array.isArray(entries))
      return new Map(
        entries
          .slice(-limit)
          .filter(
            (entry): entry is [string, string] =>
              Array.isArray(entry) &&
              entry.length === 2 &&
              entry.every((value) => typeof value === "string"),
          ),
      );
  } catch {
    // Old or damaged preferences must never hide the board.
  }
  return new Map();
}

export function changeDismissal(
  current: Dismissals,
  key: string,
  activity: string | null,
): Dismissals {
  const next = new Map(current);
  next.delete(key);
  if (activity !== null) next.set(key, activity);
  return new Map([...next].slice(-limit));
}
