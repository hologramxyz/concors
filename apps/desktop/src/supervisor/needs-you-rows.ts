import type { WorkspaceSnapshot } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import {
  canReview,
  overviewChats,
  overviewRows,
  reviewKey,
  workspaceAgents,
  type OverviewRow,
} from "./overview-model";
import { supervisorProject } from "./pane";
import { useSupervisorBriefs, useSupervisorChats, useSupervisorDeliveries } from "./use-overview";

/**
 * What waits on the person in this Supervisor's chats, newest first, as its Overview's Needs you
 * group lists it: the header counts these, and the review card steps through them.
 */
export function useNeedsYouRows(
  workspace: WorkspaceSnapshot | null,
  botId: string | null,
  supervisorId: string | null,
): OverviewRow[] {
  const all = useAgents();
  const mine = useSupervisorChats(workspace).get(supervisorProject(workspace, botId)?.id ?? "");
  const known = workspaceAgents(all, workspace).filter((agent) => !!mine?.has(agent.id));
  const { deliveries } = useSupervisorDeliveries(supervisorId);
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const waiting = (briefs: Parameters<typeof overviewRows>[3]) =>
    overviewRows(known, deliveries, shown, briefs, now, closed).filter(
      (row) => row.group === "Needs you" && canReview(row),
    );
  const briefs = useSupervisorBriefs(waiting(null).map((row) => row.agent));
  return waiting(briefs);
}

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
