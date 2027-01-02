import { stageFor, type PersonalTask } from "./work";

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

const day = 24 * 60 * 60 * 1000;
const kept = "open:";

/**
 * Done for a machine that cannot keep it on the chat. A turn that finished over a day ago starts
 * done, as it does on machines that can, unless the person moved it back.
 */
export function locallyDone(marks: Dismissals, key: string, task: PersonalTask, since: number) {
  const mark = marks.get(key);
  const activity = activityKey(task);
  if (mark === activity) return true;
  if (mark === kept + activity) return false;
  // `since` is when this device first used the rule: later work never ages into done.
  return task.stage === "Ready for review" && since - Date.parse(task.agent.updatedAt) > day;
}

/** What to remember for this turn: done, or moved back by hand. */
export function setLocallyDone(task: PersonalTask, done: boolean) {
  // A done task's key is that of the stage it had before it was marked.
  const stage = task.stage === "Done" ? stageFor(task.agent) : task.stage;
  const activity = activityKey({ ...task, stage: stage ?? task.stage });
  return done ? activity : kept + activity;
}
