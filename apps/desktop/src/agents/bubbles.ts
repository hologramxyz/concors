import { createContext } from "react";
import {
  SUPERVISOR_FINISHED_TITLE,
  SUPERVISOR_LEFT_TITLE,
  SUPERVISOR_RESULT_TITLE,
  SUPERVISOR_STATUS_TITLE,
} from "@concors/protocol";
import type { TimelineEntry } from "./thinking";

/** The Supervisor's own updates, said as its messages; any other notice is a chat's raw update row. */
const SAID = new Set([
  SUPERVISOR_STATUS_TITLE,
  SUPERVISOR_LEFT_TITLE,
  SUPERVISOR_RESULT_TITLE,
  SUPERVISOR_FINISHED_TITLE,
]);

/**
 * The Supervisor's chat, on its page and the phone's sheet, reads as a conversation of bubbles: its
 * messages on the left, the person's on the right. Every other chat keeps its plain layout.
 */
export const SupervisorBubblesContext = createContext(false);

/**
 * Where a Supervisor bubble sits in its group: its name and time (`at`, the message's own) head the
 * first, its mark sits beside the last. `close`: right under the group's message before it, with no
 * row between, so the two sit close.
 */
export interface BubblePlace {
  first: boolean;
  last: boolean;
  close: boolean;
  at: string;
  /** Its group's name and time are over it; not when its turn's fold carries them above itself. */
  named: boolean;
}

export interface BubbleRow {
  id: string;
  kind: "user" | "bubble" | "quiet";
  at: string;
}

/** Messages further apart than this start a new group, under their own name and time. */
export const GROUP_GAP_MS = 5 * 60_000;

/**
 * What a row is in the Supervisor's chat: the person's message, one of the Supervisor's messages
 * (its replies and its updates: Needs you, a finished chat, what an answer did), or a quiet row
 * between them (folds, a single chat's update row, steps, how long it worked), which neither
 * starts nor ends a group.
 */
export function bubbleKind(item: TimelineEntry): BubbleRow["kind"] {
  if (item.quiet || item.group || item.answered || item.earlierResults) return "quiet";
  if (item.kind === "user") return "user";
  if (item.kind === "assistant") return item.text.trim() ? "bubble" : "quiet";
  if (item.kind === "system" && item.origin && SAID.has(item.title)) return "bubble";
  return "quiet";
}

/** The timeline's rows in reading order, a turn's activity opened into its own rows. */
export function bubbleRows(view: readonly TimelineEntry[], hidden: ReadonlySet<string>) {
  const rows: BubbleRow[] = [];
  const add = (item: TimelineEntry) => {
    if (!hidden.has(item.id))
      rows.push({ id: item.id, kind: bubbleKind(item), at: item.createdAt });
  };
  for (const entry of view) {
    if (entry.activity) entry.activity.forEach(add);
    else add(entry);
  }
  return rows;
}

/**
 * Each Supervisor bubble's place in its group. A group is the Supervisor's messages one after
 * another: the person's message ends it, and so does a pause longer than `GROUP_GAP_MS`. Quiet rows
 * between two of its messages leave them in one group.
 */
export function bubblePlaces(rows: readonly BubbleRow[]) {
  const places = new Map<string, BubblePlace>();
  let previous: { id: string; at: number } | null = null;
  let before: string | undefined;
  for (const row of rows) {
    const above = before;
    before = row.id;
    if (row.kind === "quiet") continue;
    if (row.kind === "user") {
      previous = null;
      continue;
    }
    const at = Date.parse(row.at);
    const joins = previous && !(at - previous.at > GROUP_GAP_MS);
    if (previous && joins) {
      const place = places.get(previous.id);
      if (place) places.set(previous.id, { ...place, last: false });
    }
    places.set(row.id, {
      first: !joins,
      last: true,
      close: !!joins && above === previous?.id,
      at: row.at,
      named: !joins,
    });
    previous = { id: row.id, at };
  }
  return places;
}

/** Whether two places draw the same, so a row keeps its memo while the rest of the chat streams. */
export const samePlace = (a: BubblePlace | undefined, b: BubblePlace | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.first === b.first &&
    a.last === b.last &&
    a.close === b.close &&
    a.named === b.named &&
    a.at === b.at);
