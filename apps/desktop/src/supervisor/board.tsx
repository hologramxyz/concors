import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { SidebarSection } from "@/components/sidebar-section";
import { GroupCount } from "./overview";
import { GroupIcon, OverviewCard } from "./overview-card";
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
    // The page's own side padding, as the toolbar's and the List's; short of room, the columns keep
    // their width and the board scrolls sideways.
    <div
      data-board=""
      className="chat-scroll flex min-h-0 min-w-0 flex-1 gap-3.5 overflow-x-auto px-4 pt-2 pb-4"
    >
      {overviewGroups.map((title) => {
        const all = rows.filter((row) => row.group === title);
        const shown = title === "Done" ? all.slice(0, DONE_LIMIT) : all;
        return (
          <div
            key={title}
            data-board-column={title}
            // Its header and its cards on the page's ground, no lane; room at its end for the
            // Supervisor's button, so it never covers a card. A pixel each side keeps the cards'
            // edge from being cut.
            className="chat-scroll min-h-0 min-w-[240px] flex-1 basis-0 overflow-y-auto px-px pb-[72px]"
          >
            <SidebarSection
              title={title}
              group
              lead={<GroupIcon group={title} empty={all.length === 0} />}
              count={<GroupCount group={title} count={all.length} />}
              // As the List's headers: nothing left of the mark, the chevron after the count. The
              // mark is centred in its slot, so at this inset its visible edge meets the cards' text.
              chevronEnd
            >
              <ul className="space-y-2.5 pt-1">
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
