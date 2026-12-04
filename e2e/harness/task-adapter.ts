// Test-only copy of the handoff's examples/concors-consumer/src/task-adapter.ts (unchanged apart from
// formatting), so the states page can play Concors statuses the way docs/task-events.md recommends.
/**
 * Host-side adapter: application task events → the character's semantic state.
 *
 * This belongs to the HOST, not to the character library. The library only
 * draws a state; it never runs, schedules or observes tasks. Copy this file
 * and rename the events to match your own event source (in Concors:
 * `AgentInfo.status`, tool-call activity, retries).
 *
 * The model keeps three layers and shows the highest one that is set:
 *
 *   1. blocker   `error` | `needsInput`        held until explicitly cleared
 *   2. reaction  `success` | `surprised` | `recovering`
 *                                              one-shots; the library plays them once
 *                                              and settles; `reaction.settled` clears them
 *   3. activity  `idle` | `attentive` | `thinking` | `planning` | `reading` |
 *                `searching` | `working` | `waiting` | `happy`
 *                                              what the agent is doing right now
 *
 * The reducer is pure and synchronous: rapid events simply replace each other,
 * and the character moves from wherever it is to the latest state (it never
 * queues). Repeated progress events map to the same state and do nothing.
 */
import type { CharacterState } from "@concors/supervisor-character";

export type TaskEvent =
  /** A new task arrived (also clears any previous error). */
  | { type: "task.received" }
  | { type: "thinking.started" }
  | { type: "planning.started" }
  | { type: "reading.started" }
  | { type: "searching.started" }
  /** Any work progress: tool calls, edits, output. Safe to send many times a second. */
  | { type: "work.progress" }
  /** Waiting on something outside the agent: a queue, CI, a rate limit. */
  | { type: "waiting.started" }
  /** The agent asked the user something and is blocked on it. */
  | { type: "input.requested" }
  /** The user answered; the agent resumes what it was doing. */
  | { type: "input.received" }
  | { type: "task.succeeded" }
  | { type: "task.failed" }
  /** A retry after a failure: plays Recovering, then continues as Working. */
  | { type: "task.retrying" }
  | { type: "task.cancelled" }
  /** Something unexpected but not an error (new information mid-task). */
  | { type: "unexpected" }
  /** The user reacted positively (thanks, a thumbs-up). Held until the next activity. */
  | { type: "feedback.positive" }
  /** Send this from `<SupervisorCharacter onSettle>`: a one-shot finished. */
  | { type: "reaction.settled" };

export type Activity = Extract<
  CharacterState,
  | "idle"
  | "attentive"
  | "thinking"
  | "planning"
  | "reading"
  | "searching"
  | "working"
  | "waiting"
  | "happy"
>;
export type Blocker = Extract<CharacterState, "error" | "needsInput">;
export type Reaction = Extract<CharacterState, "success" | "surprised" | "recovering">;

export interface TaskCharacterModel {
  activity: Activity;
  blocker: Blocker | null;
  reaction: Reaction | null;
}

export const INITIAL_TASK_MODEL: TaskCharacterModel = {
  activity: "idle",
  blocker: null,
  reaction: null,
};

const ACTIVITY_FOR: Partial<Record<TaskEvent["type"], Activity>> = {
  "thinking.started": "thinking",
  "planning.started": "planning",
  "reading.started": "reading",
  "searching.started": "searching",
  "work.progress": "working",
  "waiting.started": "waiting",
};

export function reduceTaskEvent(m: TaskCharacterModel, e: TaskEvent): TaskCharacterModel {
  const activity = ACTIVITY_FOR[e.type];
  if (activity) {
    // A failed task stays failed until it is retried, cancelled or replaced:
    // late progress events from the failed run must not hide the error.
    if (m.blocker === "error") return m;
    // Progress means the question was answered (or abandoned).
    return { ...m, activity, blocker: null };
  }
  switch (e.type) {
    case "task.received":
      return { activity: "attentive", blocker: null, reaction: null };
    case "input.requested":
      return { ...m, blocker: "needsInput", reaction: null };
    case "input.received":
      // Resume whatever the agent was doing before it asked.
      return m.blocker === "needsInput" ? { ...m, blocker: null } : m;
    case "task.succeeded":
      return { activity: "idle", blocker: null, reaction: "success" };
    case "task.failed":
      return { ...m, blocker: "error", reaction: null };
    case "task.retrying":
      return { activity: "working", blocker: null, reaction: "recovering" };
    case "task.cancelled":
      return INITIAL_TASK_MODEL;
    case "unexpected":
      // Never over a blocker, and never cutting short a success or recovery.
      return m.blocker || m.reaction ? m : { ...m, reaction: "surprised" };
    case "feedback.positive":
      return m.blocker ? m : { ...m, activity: "happy" };
    case "reaction.settled":
      return m.reaction ? { ...m, reaction: null } : m;
    default:
      return m;
  }
}

export interface CharacterView {
  /** Pass to `<SupervisorCharacter state>`. */
  state: CharacterState;
  /** Pass to `<SupervisorCharacter settleTo>`: where a one-shot lands. */
  settleTo: CharacterState | undefined;
}

/** What to show: blocker over reaction over activity. */
export function characterView(m: TaskCharacterModel): CharacterView {
  if (m.blocker) return { state: m.blocker, settleTo: undefined };
  if (m.reaction) return { state: m.reaction, settleTo: m.activity };
  return { state: m.activity, settleTo: undefined };
}
