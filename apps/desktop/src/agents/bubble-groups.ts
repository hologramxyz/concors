import { startsStretch } from "@/team/bubble-time";
import type { TimelineEntry } from "./thinking";
import { isActivityStep } from "./step-groups";

/** A row's place in a bot conversation's bubble chat. */
export interface BubbleSpot {
  /** It starts a group: 16 above it, and 4 above a row that does not. */
  first: boolean;
  /** The last bubble of its group, which has the avatar beside it. */
  last: boolean;
  /** The moment the stretch that starts here began; its divider goes above the row. */
  divider?: string;
  /** Nothing is above that divider. */
  opens?: boolean;
}

/** The key of a turn's fold ("Worked for 2m"), whose row shares its id with its first step. */
export const foldKey = (id: string) => `fold:${id}`;

const WITHIN = 5 * 60_000;

/**
 * Where each row of the chat sits among the bubbles, by the rule a team bot's conversation uses:
 * messages of one side within five minutes are one group. A turn's work (its fold, a plan, a card)
 * and all of its replies are the bot's side of one group however long they took. A step inside a
 * fold has no place of its own, and neither has a row in `hidden`.
 */
export function bubbleSpots(
  view: readonly TimelineEntry[],
  hidden: ReadonlySet<string>,
): Map<string, BubbleSpot> {
  const rows: { key: string; row: TimelineEntry; message: boolean; own: boolean }[] = [];
  const add = (row: TimelineEntry, key = row.id, message = isMessage(row)) => {
    if (!hidden.has(row.id)) rows.push({ key, row, message, own: message && row.kind === "user" });
  };
  for (const row of view)
    if (row.activity) {
      add(row, foldKey(row.id), false);
      for (const inner of row.activity) if (!isActivityStep(inner)) add(inner);
    } else add(row);
  const spots = new Map<string, BubbleSpot>();
  let lastBubble: BubbleSpot | undefined;
  rows.forEach(({ key, row, message, own }, i) => {
    const before = rows[i - 1];
    const stretch = startsStretch(before?.row.createdAt, row.createdAt);
    const sameTurn = !own && before?.row.turnId === row.turnId;
    // A turn that ran past an hour or over midnight is still one answer.
    const divided = stretch && !(before && !before.own && sameTurn);
    const first =
      !before ||
      divided ||
      before.own !== own ||
      !(sameTurn || Date.parse(row.createdAt) - Date.parse(before.row.createdAt) < WITHIN);
    const spot: BubbleSpot = {
      first,
      last: message,
      ...(divided ? { divider: row.createdAt, opens: !before } : {}),
    };
    if (first) lastBubble = undefined;
    if (message) {
      if (lastBubble) lastBubble.last = false;
      lastBubble = spot;
    }
    spots.set(key, spot);
  });
  return spots;
}

function isMessage(row: TimelineEntry) {
  return !row.quiet && !row.group && (row.kind === "user" || row.kind === "assistant");
}

export function sameSpot(a: BubbleSpot | undefined, b: BubbleSpot | undefined) {
  return (
    a?.first === b?.first &&
    a?.last === b?.last &&
    a?.divider === b?.divider &&
    a?.opens === b?.opens
  );
}
