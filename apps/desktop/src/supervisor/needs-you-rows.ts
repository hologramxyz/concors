import type { WorkspaceSnapshot } from "@concors/protocol";
import { needsTitle, reviewKey, type OverviewRow } from "./overview-model";
import { supervisorProject } from "./pane";
import { useNeedsYou } from "./use-overview";

/**
 * What waits on the person for this Supervisor, newest first, from the shared source every count
 * reads (see `useNeedsYou`): the header counts these, and the review dialog steps through them.
 * The original Supervisor's are the whole team's, every bot's added up, as its Kanban's Needs you
 * column holds them.
 */
export function useNeedsYouRows(
  workspace: WorkspaceSnapshot | null,
  botId: string | null,
): OverviewRow[] {
  const byBot = useNeedsYou(workspace);
  return botId ? (byBot.get(supervisorProject(workspace, botId)?.id ?? "") ?? []) : teamRows(byBot);
}

/** Every bot's Needs you rows in one list, newest first, as the Kanban orders its cards. */
export const teamRows = (byBot: ReadonlyMap<string, readonly OverviewRow[]>): OverviewRow[] =>
  [...byBot.values()].flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export const needsYouLine = (count: number) => `${count} ${count === 1 ? "needs" : "need"} you`;

/** Which Needs you item the card shows, and those after it, to show if it is answered. */
export interface ReviewState {
  key: string;
  following: string[];
}

/** Opens the card on an item, or closes it when that item already shows. */
export function toggleReview(
  review: ReviewState | null,
  rows: readonly OverviewRow[],
  key: string,
): ReviewState | null {
  if (review?.key === key) return null;
  const keys = rows.map(reviewKey);
  return { key, following: keys.slice(keys.indexOf(key) + 1) };
}

/** The review's title: the short form of what the item asks (see `needsTitle`). */
export function reviewTitle(row: OverviewRow): string {
  return needsTitle(row.needs);
}
