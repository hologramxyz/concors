import { Columns3 } from "lucide-react";
import { useRef, useState } from "react";
import { ChevronRight, ListChecks, MessageCircle } from "lucide-react";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { AgentLoadingIcon } from "@/agents/activity";
import { useAgents } from "@/agents/context";
import { useListedAgents } from "@/notifications/context";
import { Button } from "@/components/ui/button";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import {
  canReview,
  doneInView,
  earlierFold,
  overviewChats,
  overviewGroups,
  overviewRows,
  reviewKey,
  workspaceAgents,
  unseenDone,
  type OverviewRow,
} from "./overview-model";
import { fromWorkspace } from "./card-path";
import { supervisorPane, supervisorProject } from "./pane";
import { ApprovalAction } from "./quick-approval";
import { shortPath } from "@/agents/short-path";
import { useHomePath } from "@/workspace/home-path";
import { SessionRow } from "./session-row";
import {
  useNeedsYou,
  useSupervisorBriefs,
  useSupervisorChats,
  useSupervisorDeliveries,
} from "./use-overview";

/**
 * Opens Overview. A finish nobody has seen is a dot on it, from the rows Overview lists, so a
 * closed chat it leaves out raises none. What needs you is counted once on the page, by the
 * header's line, so it carries no count. A phone names it too, in the weight of the title beside
 * it, so it is not taken for the round button below that lists your messages.
 */
export function SupervisorOverviewButton({
  workspace,
  open,
  compact = false,
  onClick,
  botId = null,
}: {
  workspace: WorkspaceSnapshot | null;
  open: boolean;
  compact?: boolean;
  onClick: () => void;
  /** The bot whose page this is; null for the original Supervisor. Its count stays machine-wide. */
  botId?: string | null;
}) {
  const all = useAgents();
  // Only this Supervisor's chats. (The original's page on a desktop switches to its board
  // instead; see `SupervisorViewSwitch`.)
  const project = supervisorProject(workspace, botId)?.id ?? "";
  const mine = useSupervisorChats(workspace).get(project);
  const agents = workspaceAgents(all, workspace).filter((agent) => !!mine?.has(agent.id));
  const { deliveries } = useSupervisorDeliveries(
    supervisorPane(workspace, botId)?.sessionId ?? null,
  );
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const rows = overviewRows(agents, deliveries, shown, null, now, closed);
  const unseen = rows.some(unseenDone);
  const label = unseen ? "Overview, new" : "Overview";
  return (
    <SidebarTooltip place="title-bar" content={compact ? null : "Your sessions at a glance"}>
      <Button
        type="button"
        variant={open ? "secondary" : "ghost"}
        size="sm"
        aria-expanded={open}
        aria-label={label}
        id="supervisor-overview-toggle"
        onClick={onClick}
        className={cn(
          "relative text-muted-foreground hover:text-foreground",
          compact && "font-normal",
        )}
      >
        <ListChecks className="size-4" />
        Overview
        {unseen && (
          <span>
            <SidebarDot dot="done" />
          </span>
        )}
      </Button>
    </SidebarTooltip>
  );
}

/**
 * The original Supervisor's page shows its chat or the board of every bot's work: a two-part
 * switch, as the Pull requests page switches states, with the current view selected. What needs
 * you is counted by the chat's header and the Kanban's Needs you column, not here.
 */
export function SupervisorViewSwitch({
  board,
  onChange,
}: {
  board: boolean;
  onChange: (board: boolean) => void;
}) {
  const tab = (selected: boolean) =>
    cn(
      "mobile-hit-area flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring",
      selected
        ? "bg-background text-foreground shadow-xs"
        : "text-muted-foreground hover:text-foreground",
    );
  // Its ring is the app's, shown only for the keyboard. Pressed any other way (a click, or an
  // accessibility press, which focuses it with no pointer event), its focus counts as the
  // pointer's; Enter or Space keeps the ring.
  const keyed = useRef(false);
  const press = (next: boolean) => ({
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") keyed.current = true;
    },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!keyed.current) event.currentTarget.setAttribute("data-pointer-focus", "");
      keyed.current = false;
      onChange(next);
    },
  });
  return (
    <div
      role="tablist"
      aria-label="Supervisor view"
      data-supervisor-switch=""
      className="inline-flex rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
    >
      <button
        type="button"
        role="tab"
        aria-selected={!board}
        {...press(false)}
        className={tab(!board)}
      >
        <MessageCircle className="size-3.5" aria-hidden="true" />
        Chat
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={board}
        {...press(true)}
        className={tab(board)}
      >
        <Columns3 className="size-3.5" aria-hidden="true" />
        Kanban
      </button>
    </div>
  );
}

/** Whether Done lists every row: kept while the app is open, as the panel opens and closes. */
let doneAllKept = false;

/**
 * Pins each group's header to the top of the scroll area while its rows scroll under it, over the
 * panel's own background (`ground`) so rows do not show through; the header's hover and focus tint
 * is laid over that ground as an image, since the tint alone is see-through.
 */
const pinnedHeaders = (ground: "bg-sidebar" | "bg-popover") =>
  cn(
    "[&>section>div:first-child]:sticky [&>section>div:first-child]:top-0 [&>section>div:first-child]:z-10",
    ground === "bg-sidebar"
      ? "[--header-tint:color-mix(in_oklab,var(--sidebar-accent)_70%,transparent)] [&>section>div:first-child]:bg-sidebar [&>section>div:first-child:has(:focus-visible:not([data-pointer-focus]))]:[background-image:linear-gradient(var(--header-tint),var(--header-tint))] [&>section>div:first-child:hover]:[background-image:linear-gradient(var(--header-tint),var(--header-tint))]"
      : // Square on a phone, where it has no hover tint, so rows do not show at its corners.
        "[&>section>div:first-child]:rounded-none [&>section>div:first-child]:bg-popover",
  );

/**
 * Every session at a glance, beside the Supervisor chat on desktop and in a drawer on a phone: what
 * needs you, what is in progress and what is done, each saying what it needs and what it last said,
 * so sessions need not be opened one by one to know where they stand. It is drawn with
 * the sidebar's own parts (sections, rows, dots, spinner), so the two read as one product. A row
 * opens its session, where approvals are answered; an approval also offers to ask Supervisor.
 */
export function SupervisorOverview({
  workspace,
  compact,
  open: visible,
  onClose,
  onOpenAgent,
  supervisorId,
  canAsk,
  onAsk,
  focusComposer,
  botId = null,
  reviewing,
  onReview,
  askLabel = "Ask Supervisor",
}: {
  workspace: WorkspaceSnapshot | null;
  /** The bot whose chats this lists; null for the original Supervisor. */
  botId?: string | null;
  /** The Needs you item the review card shows, which opens under the page's header. */
  reviewing: string | null;
  onReview: (key: string) => void;
  /** "Ask <bot name>" on a bot's page. */
  askLabel?: string;
  compact: boolean;
  open: boolean;
  onClose: () => void;
  onOpenAgent: (sessionId: string) => void;
  supervisorId: string | null;
  canAsk: boolean;
  /** Mentions the item's chat in the Supervisor's message, with the words quoted from it. */
  onAsk: (agent: AgentInfo, quote?: string) => void;
  focusComposer: () => void;
}) {
  // A phone's drawer returns focus to its button as it closes; after asking, the message takes it.
  const asked = useRef(false);
  const ask = (agent: AgentInfo, quote?: string) => {
    onAsk(agent, quote);
    if (!compact) return requestAnimationFrame(focusComposer);
    asked.current = true;
    onClose();
  };
  const all = useAgents();
  const mine = useSupervisorChats(workspace).get(supervisorProject(workspace, botId)?.id ?? "");
  const known = workspaceAgents(all, workspace).filter((agent) => !!mine?.has(agent.id));
  const { deliveries, warning, loading } = useSupervisorDeliveries(supervisorId);
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const roots = (workspace?.projects ?? []).map((project) => project.directory);
  const home = useHomePath();
  // A file a request names, written from the session's folder; a bot's request on a workspace's
  // file from that workspace's folder down, as its cards write it; else with "~" for home.
  const short = (agent: AgentInfo) => (path: string) => {
    const relative = shortPath(path, [agent.directory], null);
    if (relative !== path) return relative;
    return (agent.supervisor && fromWorkspace(path, roots)) || home(path);
  };
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [doneAll, setDoneAllState] = useState(doneAllKept);
  const setDoneAll = (next: boolean) => {
    doneAllKept = next;
    setDoneAllState(next);
  };
  const listed = overviewRows(known, deliveries, shown, null, now, closed);
  // Folded rows need no gist until Earlier is opened.
  const unopened = new Set(
    earlierOpen ? [] : earlierFold(listed.filter((row) => row.group === "Done")).earlier,
  );
  const briefs = useSupervisorBriefs(
    listed.filter((row) => !unopened.has(row)).map((row) => row.agent),
  );
  // Needs you is the shared list, the bot's own items included, so it agrees with every count.
  const waiting = useNeedsYou(workspace).get(supervisorProject(workspace, botId)?.id ?? "") ?? [];
  const rows = [
    ...waiting,
    ...overviewRows(known, deliveries, shown, briefs, now, closed).filter(
      (row) => row.group !== "Needs you",
    ),
  ];
  // While the panel is open, what it lists needs no card on top of it.
  useListedAgents(visible ? rows.map((row) => row.agent.id).sort() : []);
  const open = (agent: AgentInfo) => {
    // On a phone the drawer covers the session being opened; beside a desktop chat it stays.
    if (compact) onClose();
    onOpenAgent(agent.id);
  };
  const list = (
    // Rows stand apart by space alone, and groups further apart than rows.
    <div className={cn("space-y-3", pinnedHeaders(compact ? "bg-popover" : "bg-sidebar"))}>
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
        const item = (row: OverviewRow) => {
          const review =
            !compact && row.group === "Needs you" && canReview(row)
              ? () => onReview(reviewKey(row))
              : undefined;
          return (
            <SessionRow
              key={row.agent.id}
              agent={row.agent}
              update={row.update}
              task={row.task}
              updatedAt={row.updatedAt}
              workspace={names.get(row.agent.projectId) ?? ""}
              looks={workspace}
              now={now}
              onOpen={() => open(row.agent)}
              selected={visible && !compact && reviewing === reviewKey(row)}
              onReview={review}
              onAnswer={review}
              ask={{ label: askLabel, onAsk: () => ask(row.agent), canAsk }}
              short={short(row.agent)}
              className="hover:bg-sidebar-accent/70 has-[:focus-visible]:bg-sidebar-accent/70"
              rowData={{
                "data-overview-needs-row": row.group === "Needs you" ? "" : undefined,
              }}
              openData={{
                "data-overview-row": row.group,
                "data-overview-review": review ? reviewKey(row) : undefined,
              }}
            />
          );
        };
        return (
          grouped.length > 0 && (
            <SidebarSection
              key={group}
              title={group}
              label
              // Done is history: it starts folded to its header so what runs and what needs you
              // lead, and a folded Done still shows a finish nobody has opened by the rows' dot.
              defaultExpanded={group !== "Done"}
              action={(expanded) =>
                recent.length > 0 && (
                  <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
                    {/* Beside the count as a row's sits beside its time, centred on the digits'
                        lower half: its foot is raised half the x-height less half its size. */}
                    {!expanded && grouped.some(unseenDone) && (
                      <span
                        data-header-unseen=""
                        className="mr-2 inline-flex align-[calc(0.5ex-2.5px)]"
                      >
                        <SidebarDot dot="done" />
                      </span>
                    )}
                    {recent.length}
                  </span>
                )
              }
            >
              <ul className="space-y-2">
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

  if (compact)
    return (
      <Dialog open onOpenChange={(next) => !next && onClose()}>
        <DialogContent
          // The close button stays above the strip that keeps rows out of the drawer's top padding.
          className="gap-3 [&>[data-slot=dialog-actions]]:z-30"
          onCloseAutoFocus={(event) => {
            if (!asked.current) return;
            event.preventDefault();
            focusComposer();
          }}
        >
          <DialogHeader className="relative z-20">
            <DialogTitle>Overview</DialogTitle>
            <DialogDescription className="sr-only">Your sessions by status</DialogDescription>
          </DialogHeader>
          <div className="-mx-2">
            {/* The drawer scrolls inside its 34px top padding (mobile.css), where pinned headers
                stop short; this strip of its background rests there so rows do not show above
                them. It takes no room: it starts 34px above the list. */}
            <div
              aria-hidden="true"
              className="pointer-events-none sticky -top-[34px] z-10 -mt-[34px] h-[34px] bg-popover"
            />
            {list}
          </div>
        </DialogContent>
      </Dialog>
    );

  return <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">{list}</div>;
}

/**
 * What a session needs. The action leads in full ink and what it is about follows a step quieter;
 * only a failure keeps the error colour, since a request is not an error. A command reads as code
 * by its font alone: a highlight would turn a long one into a block, and a clamped one would show
 * the next line's edge.
 */
export function NeedsText({
  needs,
  short,
  lead = false,
  dot = true,
  title = false,
}: {
  needs: NonNullable<OverviewRow["needs"]>;
  short: (path: string) => string;
  /** Only the dot and the action, for a line that sets what it is about apart. */
  lead?: boolean;
  dot?: boolean;
  /** The review card's title, which keeps its own weight. */
  title?: boolean;
}) {
  // A whole sentence, a request's own words or a question, reads in the regular weight and full
  // ink, so the chat's name above it stays the row's one bold line; a label ("Approve:") stays
  // bold before its detail.
  const sentence = (text: React.ReactNode) =>
    title ? text : <span className="text-sidebar-foreground">{text}</span>;
  return (
    <>
      {/* Everything under Needs you waits on a person, so its state wears the attention dot, as the
          Supervisor chat's Needs block does, even when the chat's own state is quiet. */}
      {dot && (
        <span className="mr-1.5 inline-flex h-5 items-center align-top">
          <SidebarDot dot="attention" />
        </span>
      )}
      {needs.description && !title ? (
        sentence(needs.description)
      ) : (
        <span
          className={
            needs.action === "Failed"
              ? "font-medium text-destructive"
              : "font-semibold text-sidebar-foreground"
          }
        >
          {needs.description ?? (needs.action ? `${needs.action}:` : "")}
        </span>
      )}
      {!lead && !needs.description && (
        <>
          {needs.action && " "}
          {needs.action ? (
            <ApprovalAction needs={needs} short={short} />
          ) : (
            sentence(<ApprovalAction needs={needs} short={short} />)
          )}
        </>
      )}
    </>
  );
}
