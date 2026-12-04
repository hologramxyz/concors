import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { SidebarSection } from "@/components/sidebar-section";
import { OverviewCard } from "./overview-card";
import { overviewGroups, reviewKey, severalWorkspaces, type OverviewRow } from "./overview-model";

/** Done shows the newest this many cards. */
const DONE_LIMIT = 20;

/**
 * Overview's Board: the List's groups side by side (Needs you, Working, Ready for review, Done),
 * one card per chat, and the Supervisor's own conversation while it waits on the person. Its cards
 * are the List's rows, in a column's width. Needs you cards answer as the List's rows do and open
 * the Needs you review; any other card opens its chat. Cards are not dragged: a chat's column
 * comes from what it is doing.
 */
export function SupervisorBoard({
  workspace,
  rows,
  now,
  reviewing,
  onOpenAgent,
  onReview,
  onAsk,
  canAsk,
}: {
  workspace: WorkspaceSnapshot | null;
  /** What it shows, already filtered to the workspaces chosen (see `useOverviewRows`). */
  rows: readonly OverviewRow[];
  now: number;
  /** The Needs you item the review dialog shows. */
  reviewing: string | null;
  onOpenAgent: (sessionId: string) => void;
  onReview: (key: string) => void;
  onAsk: (agent: AgentInfo) => void;
  canAsk: boolean;
}) {
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  // A card names its workspace only when cards from several are on screen.
  const several = severalWorkspaces(rows);
  return (
    <div
      data-board=""
      className="chat-scroll flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto px-4 pt-3 pb-4"
    >
      {overviewGroups.map((title) => {
        const all = rows.filter((row) => row.group === title);
        const shown = title === "Done" ? all.slice(0, DONE_LIMIT) : all;
        return (
          <div
            key={title}
            data-board-column={title}
            // Room at each column's end for the Supervisor's button, so it never covers a card.
            className="chat-scroll min-h-0 min-w-[240px] flex-1 basis-0 overflow-y-auto pb-[72px]"
          >
            <SidebarSection
              title={title}
              label
              action={
                title === "Needs you" && all.length > 0 ? (
                  // What waits on the person, in the Needs you colour.
                  <span
                    data-board-needs-count=""
                    className="mr-2 shrink-0 rounded-full bg-warning px-1.5 text-[11px] leading-4 font-medium text-warning-foreground tabular-nums"
                  >
                    {all.length}
                  </span>
                ) : (
                  <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
                    {all.length}
                  </span>
                )
              }
            >
              <ul className="space-y-3 pt-1">
                {shown.map((row) => (
                  <OverviewCard
                    key={row.agent.id}
                    row={row}
                    layout="card"
                    workspace={several ? (names.get(row.agent.projectId) ?? "") : ""}
                    now={now}
                    selected={reviewing === reviewKey(row)}
                    onOpen={() => onOpenAgent(row.agent.id)}
                    onReview={
                      row.group === "Needs you" ? () => onReview(reviewKey(row)) : undefined
                    }
                    onAsk={() => onAsk(row.agent)}
                    canAsk={canAsk}
                  />
                ))}
              </ul>
            </SidebarSection>
          </div>
        );
      })}
    </div>
  );
}
