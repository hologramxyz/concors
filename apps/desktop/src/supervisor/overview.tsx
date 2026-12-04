import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { AgentLoadingIcon } from "@/agents/activity";
import { useListedAgents } from "@/notifications/context";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { NeedsYouCount } from "./nav";
import {
  canReview,
  doneInView,
  earlierFold,
  overviewGroups,
  reviewKey,
  severalWorkspaces,
  type OverviewRow,
} from "./overview-model";
import { OverviewCard } from "./overview-card";

/** Whether Done lists every row: kept while the app is open, as the panel opens and closes. */
let doneAllKept = false;

/**
 * Pins each group's header to the top of the scroll area while its rows scroll under it, over the
 * panel's own background (`ground`) so rows do not show through; the header's hover and focus tint
 * is laid over that ground as an image, since the tint alone is see-through.
 */
const pinnedHeaders = (ground: "bg-sidebar" | "bg-popover" | "bg-background") =>
  cn(
    "[&>section>div:first-child]:sticky [&>section>div:first-child]:top-0 [&>section>div:first-child]:z-10",
    ground === "bg-sidebar"
      ? "[--header-tint:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)] [&>section>div:first-child]:bg-sidebar [&>section>div:first-child:has(:focus-visible:not([data-pointer-focus]))]:[background-image:linear-gradient(var(--header-tint),var(--header-tint))] [&>section>div:first-child:hover]:[background-image:linear-gradient(var(--header-tint),var(--header-tint))]"
      : // Square on a phone, where it has no hover tint, so rows do not show at its corners.
        ground === "bg-popover"
        ? "[&>section>div:first-child]:rounded-none [&>section>div:first-child]:bg-popover"
        : "[&>section>div:first-child]:rounded-none [&>section>div:first-child]:bg-background",
  );

/**
 * Overview's List: every chat at a glance, grouped by what it needs (Needs you, Working, Ready for
 * review, Done), each saying what it needs and what it last said, so chats need not be opened one
 * by one to know where they stand. Done starts folded. It is drawn with the sidebar's own parts
 * (sections, rows, dots, spinner), so the two read as one product. A Needs you row opens the
 * review dialog on a desktop, its chat on a phone; any other row opens its chat.
 */
export function OverviewList({
  workspace,
  rows,
  loading,
  warning,
  now,
  compact,
  onOpenAgent,
  canAsk,
  onAsk,
  reviewing,
  onReview,
}: {
  workspace: WorkspaceSnapshot | null;
  /** What it lists, already filtered to the workspaces chosen (see `useOverviewRows`). */
  rows: readonly OverviewRow[];
  loading: boolean;
  warning: string | null;
  now: number;
  compact: boolean;
  /** The Needs you item the review dialog shows. */
  reviewing: string | null;
  onReview: (key: string) => void;
  onOpenAgent: (sessionId: string) => void;
  canAsk: boolean;
  /** Mentions the item's chat in the Supervisor's message. */
  onAsk: (agent: AgentInfo) => void;
}) {
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [doneAll, setDoneAllState] = useState(doneAllKept);
  const setDoneAll = (next: boolean) => {
    doneAllKept = next;
    setDoneAllState(next);
  };
  // What it lists needs no notification card on top of it.
  useListedAgents(rows.map((row) => row.agent.id).sort());
  const open = (agent: AgentInfo) => onOpenAgent(agent.id);
  const ask = onAsk;
  // A row names its workspace only when rows from several are on screen.
  const several = severalWorkspaces(rows);
  const list = (
    // Each row a card of its own, and groups further apart than rows.
    <div className={cn("space-y-6", pinnedHeaders("bg-background"))}>
      {warning && <SidebarEmpty tone="alert">{warning}</SidebarEmpty>}
      {loading && (
        <p role="status" className="flex items-center gap-2 px-2 py-2 text-muted-foreground">
          <AgentLoadingIcon className="size-3.5" />
          Loading Overview…
        </p>
      )}
      {!loading && !warning && !rows.length && (
        <SidebarEmpty>
          Sessions appear here once they reply, grouped by what they need.
        </SidebarEmpty>
      )}
      {overviewGroups.map((group) => {
        const grouped = rows.filter((row) => row.group === group);
        const { listed: recent, earlier } = earlierFold(grouped);
        // Done shows its latest few and every unopened finish until it is asked for all; the rest,
        // Earlier included, wait behind "Show all", which then reads "Show fewer".
        const folded = group === "Done" ? doneInView(recent, false) : { shown: recent, hidden: 0 };
        const more = folded.hidden > 0;
        const inView = more && doneAll ? recent : folded.shown;
        const item = (row: OverviewRow) => (
          <OverviewCard
            key={row.agent.id}
            row={row}
            layout="row"
            workspace={several ? (names.get(row.agent.projectId) ?? "") : ""}
            now={now}
            onOpen={() => open(row.agent)}
            selected={!compact && reviewing === reviewKey(row)}
            onReview={
              !compact && row.group === "Needs you" && canReview(row)
                ? () => onReview(reviewKey(row))
                : undefined
            }
            onAsk={() => ask(row.agent)}
            canAsk={canAsk}
          />
        );
        return (
          grouped.length > 0 && (
            <SidebarSection
              key={group}
              title={group}
              label
              // Done is history, seen already: it starts folded to its header so what needs you,
              // what runs and what is ready for review lead.
              defaultExpanded={group !== "Done"}
              action={
                group === "Needs you" ? (
                  // What waits on the person, in the Needs you colour, as on the Board and in the
                  // sidebar.
                  <span data-list-needs-count="" className="mr-2 flex shrink-0">
                    <NeedsYouCount count={grouped.length} />
                  </span>
                ) : (
                  <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
                    {grouped.length}
                  </span>
                )
              }
            >
              <ul className="space-y-3 pt-1">
                {inView.map(item)}
                {earlier.length > 0 && (!more || doneAll) && (
                  // Finishes from past days, folded as the sidebar folds closed chats: history,
                  // not work in hand.
                  <li>
                    <button
                      type="button"
                      aria-expanded={earlierOpen}
                      onClick={() => setEarlierOpen(!earlierOpen)}
                      className="flex h-7 w-full items-center gap-2 rounded-md pr-2 pl-2 text-left text-xs text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                    >
                      <span className="flex size-[20px] shrink-0 items-center justify-center">
                        <ChevronRight
                          aria-hidden="true"
                          className={cn(
                            "size-3.5 transition-transform motion-reduce:transition-none",
                            earlierOpen && "rotate-90",
                          )}
                        />
                      </span>
                      <span className="flex-1">Earlier</span>
                    </button>
                    {earlierOpen && (
                      <ul aria-label="Earlier" className="mt-2 space-y-3">
                        {earlier.map(item)}
                      </ul>
                    )}
                  </li>
                )}
                {more && (
                  <li>
                    {/* Quiet as the Earlier fold, in the rows' text column; a full tap on a phone. */}
                    <button
                      type="button"
                      aria-expanded={doneAll}
                      onClick={() => setDoneAll(!doneAll)}
                      className={cn(
                        "flex w-full items-center rounded-md pr-2 pl-8 text-left text-xs text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                        compact ? "min-h-[44px]" : "h-7",
                      )}
                    >
                      {doneAll ? "Show fewer" : "Show all"}
                    </button>
                  </li>
                )}
              </ul>
            </SidebarSection>
          )
        );
      })}
    </div>
  );

  return (
    <div
      data-overview-list=""
      // Room at the end for the Supervisor's button, so it never covers a row's actions.
      className="chat-scroll h-full min-h-0 overflow-y-auto px-2 pt-2 pb-[calc(var(--mobile-safe-bottom,0px)+88px)]"
    >
      <div className="mx-auto w-full max-w-chat">{list}</div>
    </div>
  );
}
