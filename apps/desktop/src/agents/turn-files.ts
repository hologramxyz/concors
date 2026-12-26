import type { AgentItem } from "@concors/protocol";
import { diffStat } from "./step-groups";

/** A file a turn edited, with the lines its edits added and removed. */
export interface TurnFile {
  path: string;
  added: number;
  removed: number;
}

/**
 * The files each turn edited, in the order it first touched them, from the edits in the loaded
 * rows. Only edits that finished count: one that failed or was stopped changed nothing. A file edited twice is listed once with both edits counted. Turns without edits are absent.
 */
export function turnFiles(items: readonly AgentItem[]): Map<string, TurnFile[]> {
  const turns = new Map<string, Map<string, TurnFile>>();
  for (const item of items) {
    const data = item.presentation;
    if (data?.type !== "files" || data.fileOperation !== "edit" || item.status !== "completed")
      continue;
    for (const file of data.files ?? []) {
      let files = turns.get(item.turnId);
      if (!files) turns.set(item.turnId, (files = new Map()));
      const counts = diffStat(file.diff);
      const known = files.get(file.path);
      if (known) {
        known.added += counts.added;
        known.removed += counts.removed;
      } else files.set(file.path, { path: file.path, ...counts });
    }
  }
  return new Map([...turns].map(([turn, files]) => [turn, [...files.values()]]));
}

export function sameTurnFiles(
  a: ReadonlyMap<string, TurnFile[]>,
  b: ReadonlyMap<string, TurnFile[]>,
) {
  if (a.size !== b.size) return false;
  for (const [turn, files] of a) {
    const other = b.get(turn);
    if (
      !other ||
      other.length !== files.length ||
      files.some((file, index) => {
        const match = other[index];
        return (
          match?.path !== file.path || match.added !== file.added || match.removed !== file.removed
        );
      })
    )
      return false;
  }
  return true;
}
