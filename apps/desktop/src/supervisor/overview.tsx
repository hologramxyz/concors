import { useLayoutEffect, useRef, useState } from "react";
import { useCardMotion } from "./card-motion";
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
import { GroupIcon, OverviewCard } from "./overview-card";
import { groupEmptyWords } from "./group-empty";

/** Whether Done lists every row: kept while the app is open, as the panel opens and closes. */
let doneAllKept = false;

/**
 * A group's header in the List: a band the list's width, pinned to the top of the scroll area while
 * its rows scroll under it. The subtle fill the view switch sits on, laid over the page's ground so
 * rows never show through, so the open row stays the one card on the page; hovered or focused, the
 * sidebar's row tint. On a phone, the card surface it has had.
 */
const BAND =
  "sticky top-0 z-10 rounded-lg bg-background hover:bg-background has-[:focus-visible:not([data-pointer-focus])]:bg-background [background-image:linear-gradient(var(--band),var(--band))] [--band:color-mix(in_oklab,var(--muted)_50%,transparent)] hover:[--band:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)] has-[:focus-visible:not([data-pointer-focus])]:[--band:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)]";
const PHONE_BAND =
  "sticky top-0 z-10 rounded-lg bg-card shadow-xs hover:bg-card has-[:focus-visible:not([data-pointer-focus])]:bg-card [background-image:linear-gradient(var(--band),var(--band))] [--band:transparent] hover:[--band:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)] has-[:focus-visible:not([data-pointer-focus])]:[--band:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)]";

/**
 * A group's count right after its name, in the body size, regular and muted; Needs you's in its
 * yellow pill, as in the sidebar.
 */
export function GroupCount({ group, count }: { group: string; count: number }) {
  return group === "Needs you" && count > 0 ? (
    <span data-group-needs-count="" className="flex shrink-0">
      <NeedsYouCount count={count} />
    </span>
  ) : (
    <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
  );
}

/**
 * Overview's List: every chat at a glance, grouped by what it needs (Needs you, Working, Ready for
 * review, Done), each saying what it needs and what it last said, so chats need not be opened one
 * by one to know where they stand. All four always show, empty ones at 0, as the Board's columns
 * do. It is drawn with the sidebar's own parts
 * (sections, rows, dots, spinner), so the two read as one product. A Needs you row opens the
 * Needs you dialog on a desktop, as a Board card does, and its chat on a phone; any other row
 * opens its chat.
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
  onReview,
  reviewing,
}: {
  workspace: WorkspaceSnapshot | null;
  /** What it lists, already filtered to the workspaces chosen (see `useOverviewRows`). */
  rows: readonly OverviewRow[];
  loading: boolean;
  warning: string | null;
  now: number;
  compact: boolean;
  /** The Needs you item the review dialog shows, opened from elsewhere (the header's count). */
  reviewing: string | null;
  onOpenAgent: (sessionId: string) => void;
  canAsk: boolean;
  /** Mentions the item's chat in the Supervisor's message. */
  onAsk: (agent: AgentInfo) => void;
  /** Opens the Needs you dialog on an item. */
  onReview: (key: string) => void;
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
  // A row that changes group fades into its new one; the rows around it close up.
  const scroller = useRef<HTMLDivElement>(null);
  useCardMotion(scroller);
  // The name column is as wide as the widest "Workspace / Chat" on the List needs (each row's
  // CSS caps it), so the same column lines up down the List and a name is cut only when it must be.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      const widths = [...element.querySelectorAll<HTMLElement>("[data-overview-name-probe]")].map(
        (probe) => probe.getBoundingClientRect().width,
      );
      const need = widths.length ? Math.ceil(Math.max(...widths)) : 0;
      element.style.setProperty("--overview-name", `${need}px`);
    };
    measure();
    let live = true;
    void document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
    };
  });
  const list = (
    // Each row a card of its own, and groups further apart than rows.
    <div className="space-y-4">
      {warning && <SidebarEmpty tone="alert">{warning}</SidebarEmpty>}
      {loading && (
        <p role="status" className="flex items-center gap-2 px-2 py-2 text-muted-foreground">
          <AgentLoadingIcon className="size-3.5" />
          Loading Overview…
        </p>
      )}
      {/* Not while it loads, nor when it could not load: four groups at 0 would say there is
          nothing. With no chats at all, the four headers at 0 say so themselves, as the Board's
          columns do. */}
      {!loading &&
        !(warning && !rows.length) &&
        overviewGroups.map((group) => {
          const grouped = rows.filter((row) => row.group === group);
          const { listed: recent, earlier } = earlierFold(grouped);
          // Done shows its latest few and every unopened finish until it is asked for all; the rest,
          // Earlier included, wait behind "Show all", which then reads "Show fewer".
          const folded =
            group === "Done" ? doneInView(recent, false) : { shown: recent, hidden: 0 };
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
              onAsk={() => ask(row.agent)}
              canAsk={canAsk}
              onReview={
                !compact && row.group === "Needs you" && canReview(row)
                  ? () => onReview(reviewKey(row))
                  : undefined
              }
            />
          );
          // Every group keeps its header and count, as the Board keeps every column: an empty one
          // shows 0 and no rows. All four start open.
          return (
            <SidebarSection
              key={group}
              title={group}
              group
              defaultExpanded
              lead={<GroupIcon group={group} empty={grouped.length === 0} />}
              count={<GroupCount group={group} count={grouped.length} />}
              className={compact ? PHONE_BAND : BAND}
              // On a desktop, nothing left of the mark: the chevron after the count, and the
              // header's content at the rows' edges.
              chevronEnd={!compact}
              inset={compact ? "px-2" : "px-3.5"}
            >
              <ul className={cn("pt-1", compact && "space-y-1")}>
                {grouped.length === 0 && (
                  // An empty group says so on a line of its own, in the rows' text column.
                  <li
                    data-group-empty=""
                    className={cn(
                      "flex min-h-[36px] items-center gap-2 text-xs text-muted-foreground",
                      compact ? "pr-2 pl-8" : "px-3.5",
                    )}
                  >
                    {!compact && <span aria-hidden="true" className="size-[20px] shrink-0" />}
                    {groupEmptyWords(group, rows.length === 0)}
                  </li>
                )}
                {inView.map(item)}
                {earlier.length > 0 && (!more || doneAll) && (
                  // Finishes from past days, folded as the sidebar folds closed chats: history,
                  // not work in hand.
                  <li>
                    <button
                      type="button"
                      aria-expanded={earlierOpen}
                      onClick={() => setEarlierOpen(!earlierOpen)}
                      className={cn(
                        "flex h-7 w-full items-center gap-2 rounded-md text-left text-xs text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                        // Its chevron under the rows' marks.
                        compact ? "px-2" : "px-3.5",
                      )}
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
                      <ul aria-label="Earlier" className={cn("mt-1", compact && "space-y-1")}>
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
                        "flex w-full items-center gap-2 rounded-md text-left text-xs text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                        compact ? "min-h-[44px] pr-2 pl-8" : "h-7 px-3.5",
                      )}
                    >
                      {/* On a desktop, its words under the rows' names, past the marks' slot. */}
                      {!compact && <span aria-hidden="true" className="size-[20px] shrink-0" />}
                      {doneAll ? "Show fewer" : "Show all"}
                    </button>
                  </li>
                )}
              </ul>
            </SidebarSection>
          );
        })}
    </div>
  );

  return (
    <div
      ref={scroller}
      data-overview-list=""
      data-motion-scroll=""
      // Room at the end for the Supervisor's button, so it never covers a row's actions.
      className={cn(
        // A container, so a row's "Ask Supervisor" shows its words only where the List has room.
        "chat-scroll @container/list h-full min-h-0 overflow-y-auto pt-2 pb-[calc(var(--mobile-safe-bottom,0px)+88px)]",
        // Switched to from the Board, it fades in (not under Reduce Motion).
        "duration-150 motion-safe:animate-in motion-safe:fade-in-0",
        // The page's own side padding, as the toolbar's and the Board's.
        compact ? "px-3" : "px-4",
      )}
    >
      {list}
    </div>
  );
}
