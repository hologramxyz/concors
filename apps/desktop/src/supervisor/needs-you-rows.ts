import type { WorkspaceSnapshot } from "@concors/protocol";
import { reviewKey, type OverviewRow } from "./overview-model";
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

/**
 * The short form of what an item asks, the review's title: the request's own words when it has
 * them ("Run the test suite"), else its verb and the file's name alone ("Write REPEAT.md"), the
 * command it would run ("Run pnpm test"), or the question. Never the row's "Approve:" or a full
 * path; the request box under it has the path.
 */
export function reviewTitle(row: OverviewRow): string {
  const { needs } = row;
  if (!needs) return "";
  if (needs.action === "Queue paused") return "Queue paused";
  if (needs.action === "Failed") return needs.text || "Failed";
  // Codex gives the tool's name as the reason, which is no words of its own.
  if (needs.description && needs.description !== needs.verb) return needs.description;
  const name = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  if (needs.verb) return `${needs.verb} ${needs.path ? name(needs.text) : needs.text}`;
  if (needs.code) return `Run ${needs.text}`;
  return needs.text;
}
