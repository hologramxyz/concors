import type { TurnFile } from "./turn-files";
import type { ConversationHistory } from "./conversation-history";
import type { TimelineEntry } from "./thinking";

/**
 * A streamed token changes one row, yet the timeline's derivations rebuild every row object, so
 * memoized rows compare what they show instead of which object it came in: an equal row skips
 * rendering. Derivations a row's props depend on keep their identity per chat while equal, so
 * those props compare equal too. Equality here is exact, field for field, so what is shown never
 * changes; only renders that would draw the same thing are skipped.
 */

// Fields holding rows of their own: grouped tool calls, a turn's activity, folded runs.
const NESTED = new Set(["group", "activity"]);

/** Whether two timeline rows hold the same values, comparing nested row lists row by row. */
export function sameRow(a: TimelineEntry, b: TimelineEntry): boolean {
  if (a === b) return true;
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  let count = 0;
  for (const key in left) {
    count++;
    const value = left[key];
    const other = right[key];
    if (value === other) continue;
    if (!NESTED.has(key) || !Array.isArray(value) || !Array.isArray(other)) return false;
    if (!sameRows(value as TimelineEntry[], other as TimelineEntry[])) return false;
  }
  return count === Object.keys(right).length;
}

export function sameRows(a: readonly TimelineEntry[], b: readonly TimelineEntry[]): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every((row, index) => {
        const other = b[index];
        return !!other && sameRow(row, other);
      }))
  );
}

export function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

export function sameMap<K, V>(a: ReadonlyMap<K, V>, b: ReadonlyMap<K, V>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (!b.has(key) || b.get(key) !== value) return false;
  return true;
}

interface Kept {
  footers: { durations: Map<string, string>; hidden: Set<string>; interrupted: Set<string> };
  replies: Set<string>;
  sent: string[];
  turnFiles: Map<string, TurnFile[]>;
}
// Per chat, like its open disclosures: the derivations the timeline last rendered.
const kept = new WeakMap<ConversationHistory, Partial<Kept>>();

/** `value`, or the one this chat derived last time when `equal` finds them the same. */
export function keep<K extends keyof Kept>(
  history: ConversationHistory,
  key: K,
  value: Kept[K],
  equal: (a: Kept[K], b: Kept[K]) => boolean,
): Kept[K] {
  let derived = kept.get(history);
  if (!derived) kept.set(history, (derived = {}));
  const before = derived[key] as Kept[K] | undefined;
  if (before !== undefined && equal(before, value)) return before;
  derived[key] = value;
  return value;
}
