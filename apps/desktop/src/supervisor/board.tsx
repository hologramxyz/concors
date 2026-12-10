import { useRef } from "react";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { useCardMotion } from "./card-motion";
import { GroupCount } from "./overview";
import { GroupIcon, OverviewCard } from "./overview-card";
import { groupEmptyWords } from "./group-empty";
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
  loading = false,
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
  /** Still loading: each column holds a quiet placeholder card where its cards will be. */
  loading?: boolean;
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
  // A card that changes column fades into its new one; the cards around it close up.
  const board = useRef<HTMLDivElement>(null);
  useCardMotion(board);
  return (
    // The page's own side padding, as the toolbar's and the List's. The columns share the width down
    // to 160px each, so from 1000px wide up the board never scrolls sideways; short of that room,
    // they keep that width and it does.
    <div
      ref={board}
      data-board=""
      // Switched to from the List, it fades in (not under Reduce Motion).
      className="chat-scroll flex min-h-0 min-w-0 flex-1 gap-3.5 overflow-x-auto px-4 pt-2 pb-4 duration-150 motion-safe:animate-in motion-safe:fade-in-0"
    >
      {overviewGroups.map((title) => {
        const all = rows.filter((row) => row.group === title);
        const shown = title === "Done" ? all.slice(0, DONE_LIMIT) : all;
        return (
          <div
            key={title}
            data-board-column={title}
            data-motion-scroll=""
            // Its header and its cards on the page's ground, no lane; room at its end for the
            // Supervisor's button, so it never covers a card. A pixel each side keeps the cards'
            // edge from being cut.
            className="chat-scroll min-h-0 min-w-[160px] flex-1 basis-0 overflow-y-auto px-px pb-[72px]"
          >
            <section aria-label={title}>
              {/* Its status mark, name and count; a column is never folded. */}
              <h2 className="flex h-[36px] items-center gap-2 px-1 text-ui font-medium">
                <GroupIcon group={title} empty={all.length === 0} />
                <span className="text-foreground">{title}</span>
                <GroupCount group={title} count={all.length} />
              </h2>
              <ul className="space-y-2.5 pt-1">
                {loading ? (
                  <li
                    aria-hidden="true"
                    data-board-loading=""
                    className="h-[104px] rounded-lg bg-muted/60 motion-safe:animate-pulse"
                  />
                ) : (
                  all.length === 0 && (
                    // An empty column says so, in a quiet outline where its cards would be.
                    <li
                      data-group-empty=""
                      className="rounded-lg border border-dashed p-3.5 text-xs text-muted-foreground"
                    >
                      {groupEmptyWords(title, rows.length === 0)}
                    </li>
                  )
                )}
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
            </section>
          </div>
        );
      })}
    </div>
  );
}
