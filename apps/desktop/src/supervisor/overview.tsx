import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { AgentLoadingIcon } from "@/agents/activity";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import {
  doneInView,
  earlierFold,
  overviewGroups,
  unseenDone,
  type OverviewRow,
} from "./overview-model";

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
    ground === "bg-popover"
      ? // Square on a phone, where it has no hover tint, so rows do not show at its corners.
        "[&>section>div:first-child]:rounded-none [&>section>div:first-child]:bg-popover"
      : cn(
          "[--header-tint:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)] [&>section>div:first-child:has(:focus-visible:not([data-pointer-focus]))]:[background-image:linear-gradient(var(--header-tint),var(--header-tint))] [&>section>div:first-child:hover]:[background-image:linear-gradient(var(--header-tint),var(--header-tint))]",
          ground === "bg-sidebar"
            ? "[&>section>div:first-child]:bg-sidebar"
            : "[&>section>div:first-child]:bg-background",
        ),
  );

/**
 * Overview's groups (Needs you, Working, Ready for review, Done), each row drawn by `renderItem`. Rows stand apart by space alone, and groups
 * further apart than rows. Done starts folded unless `doneOpen`; Earlier folds inside it.
 */
export function OverviewList({
  rows,
  compact,
  ground,
  warning,
  loading,
  earlierOpen,
  onEarlierOpen,
  renderItem,
  doneOpen = false,
}: {
  rows: readonly OverviewRow[];
  compact: boolean;
  ground: "bg-sidebar" | "bg-popover" | "bg-background";
  warning: string | null;
  loading: boolean;
  earlierOpen: boolean;
  onEarlierOpen: (open: boolean) => void;
  /** Draws a row: Overview's page draws each as a card. */
  renderItem: (row: OverviewRow) => React.ReactNode;
  /** Done starts open, as when a phone's Done chip is chosen. */
  doneOpen?: boolean;
}) {
  const [doneAll, setDoneAllState] = useState(doneAllKept);
  const setDoneAll = (next: boolean) => {
    doneAllKept = next;
    setDoneAllState(next);
  };
  const item = (row: OverviewRow) => <Fragment key={row.agent.id}>{renderItem(row)}</Fragment>;
  const count = (grouped: readonly OverviewRow[], shownCount: number) => (expanded: boolean) =>
    shownCount > 0 && (
      <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
        {/* Beside the count as a row's sits beside its time, centred on the digits'
            lower half: its foot is raised half the x-height less half its size. */}
        {!expanded && grouped.some(unseenDone) && (
          <span data-header-unseen="" className="mr-2 inline-flex align-[calc(0.5ex-2.5px)]">
            <SidebarDot dot="done" />
          </span>
        )}
        {shownCount}
      </span>
    );
  return (
    <div className={cn("space-y-3", pinnedHeaders(ground))}>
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
        const fold = earlier.length > 0 && (!more || doneAll);
        return (
          grouped.length > 0 && (
            <SidebarSection
              key={group}
              title={group}
              label
              // Done is history: it starts folded to its header so what runs and what needs you
              // lead, and a folded Done still shows a finish nobody has opened by the rows' dot.
              defaultExpanded={doneOpen || group !== "Done"}
              action={count(grouped, recent.length)}
            >
              <ul className="space-y-2">
                {inView.map(item)}
                {fold && (
                  // Finishes from past days, folded as the sidebar folds closed chats: history,
                  // not work in hand.
                  <li>
                    <button
                      type="button"
                      aria-expanded={earlierOpen}
                      onClick={() => onEarlierOpen(!earlierOpen)}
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
                      <ul aria-label="Earlier" className="mt-1 space-y-1">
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
}
