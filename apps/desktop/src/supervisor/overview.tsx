import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Folder, ListChecks, MessageCircle } from "lucide-react";
import { Popover } from "radix-ui";
import {
  agentProviderName,
  modelName,
  type AgentInfo,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { cn } from "cn";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { useListedAgents } from "@/notifications/context";
import { NoticeChat, RowWorkspace } from "@/agents/timeline-item";
import { ProviderIcon } from "@/agents/provider-icon";
import { Button } from "@/components/ui/button";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { shortAge } from "@/lib/format-date";
import { RowWorking, SidebarDot } from "@/workspace/sidebar-tabs";
import { chatState, useMinuteClock } from "@/workspace/sidebar-rows";
import { briefLine } from "./brief";
import {
  canReview,
  doneInView,
  earlierFold,
  overviewChats,
  overviewGroups,
  overviewRows,
  reviewKey,
  reviewTitle,
  workspaceAgents,
  unseenDone,
  type OverviewRow,
} from "./overview-model";
import { ellipsisTrim } from "./finished-notice";
import { cardPath } from "./card-path";
import { OverviewReview } from "./overview-review";
import { supervisorPane } from "./pane";
import { ApprovalAction, QuickApproval } from "./quick-approval";
import { shortPath } from "@/agents/short-path";
import { useHomePath } from "@/workspace/home-path";
import { supervisorAgentName } from "./reference-context";
import { useOverviewCount, useSupervisorBriefs, useSupervisorDeliveries } from "./use-overview";

/**
 * Opens Overview. It counts what needs you, in the destructive colour the sidebar's dots use; a
 * finish nobody has seen is only a dot, since it can wait. Both come from the rows Overview lists,
 * so a closed chat it leaves out raises neither. A phone names it too, in the weight of the title
 * beside it, so it is not taken for the round button below that lists your messages.
 */
export function SupervisorOverviewButton({
  workspace,
  open,
  compact = false,
  onClick,
}: {
  workspace: WorkspaceSnapshot | null;
  open: boolean;
  compact?: boolean;
  onClick: () => void;
}) {
  const { blockers, unseen, label } = useOverviewCount(workspace);
  return (
    <SidebarTooltip place="title-bar" content={compact ? null : "Your sessions at a glance"}>
      <Button
        type="button"
        variant={open ? "secondary" : "ghost"}
        size="sm"
        id="supervisor-overview-toggle"
        aria-expanded={open}
        aria-label={label}
        onClick={onClick}
        className={cn(
          "relative text-muted-foreground hover:text-foreground",
          compact && "font-normal",
        )}
      >
        <ListChecks className="size-4" />
        Overview
        {blockers > 0 ? (
          <span className="rounded-full bg-destructive px-1.5 text-[11px] leading-4 font-medium text-white tabular-nums">
            {blockers}
          </span>
        ) : (
          unseen && (
            <span>
              <SidebarDot dot="done" />
            </span>
          )
        )}
      </Button>
    </SidebarTooltip>
  );
}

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
 * The rows Overview lists, with each one's gist once it has been read: the sessions in the
 * machine's workspaces, what Supervisor sent them, and their latest briefs. Folded rows need no
 * gist until Earlier is opened.
 */
function useOverviewRows(
  workspace: WorkspaceSnapshot | null,
  supervisorId: string | null,
  earlierOpen: boolean,
  /** Whether the rows are on screen; a closed panel stays mounted to slide shut. */
  visible = true,
) {
  const all = useAgents();
  const known = workspaceAgents(all, workspace);
  const { deliveries, warning, loading } = useSupervisorDeliveries(supervisorId);
  const { shown, closed } = overviewChats(workspace, all);
  const now = useMinuteClock();
  const listed = overviewRows(known, deliveries, shown, null, now, closed);
  const unopened = new Set(
    earlierOpen ? [] : earlierFold(listed.filter((row) => row.group === "Done")).earlier,
  );
  const briefs = useSupervisorBriefs(
    listed.filter((row) => !unopened.has(row)).map((row) => row.agent),
  );
  const rows = overviewRows(known, deliveries, shown, briefs, now, closed);
  // While Overview is open, what it lists needs no card on top of it.
  useListedAgents(visible ? rows.map((row) => row.agent.id).sort() : []);
  return { rows, warning, loading, now };
}

/** Workspace names by ID, closed workspaces included, for a row's "Workspace / Chat" line. */
function workspaceNames(workspace: WorkspaceSnapshot | null) {
  const projects = [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])];
  return new Map(projects.map((project) => [project.id, project.name]));
}

/**
 * Every session at a glance, beside the Supervisor chat on desktop and in a drawer on a phone: what
 * needs you, what is working, what is ready for review and what is done, each saying what it needs
 * and what it last said, so sessions need not be opened one by one to know where they stand. It is
 * drawn with the sidebar's own parts (sections, rows, dots, spinner), so the two read as one
 * product. A row opens its session, where approvals are answered; an approval also offers to ask
 * Supervisor. "Open board" shows the same groups as a page of their own (`OverviewBoard`).
 */
export function SupervisorOverview({
  workspace,
  compact,
  open: visible,
  onClose,
  onOpenAgent,
  onOpenBoard,
  supervisorId,
  canAsk,
  onAsk,
  focusComposer,
}: {
  workspace: WorkspaceSnapshot | null;
  compact: boolean;
  open: boolean;
  onClose: () => void;
  onOpenAgent: (sessionId: string) => void;
  /** Opens Overview as a page, where the sidebar's Overview row leads. */
  onOpenBoard?: (() => void) | undefined;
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
  const [earlierOpen, setEarlierOpen] = useState(false);
  const { rows, warning, loading, now } = useOverviewRows(
    workspace,
    supervisorId,
    earlierOpen,
    visible,
  );
  const names = workspaceNames(workspace);
  // The machine's workspace folders, which the review card writes paths from.
  const roots = [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].flatMap(
    (project) => (project.directory ? [project.directory] : []),
  );
  const listRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<{
    key: string;
    trigger: HTMLButtonElement;
    following: string[];
  } | null>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const reviewable = rows.filter((row) => row.group === "Needs you" && canReview(row));
  const keys = reviewable.map(reviewKey);
  const position = selected ? keys.indexOf(selected.key) : -1;
  const active = visible && !compact ? reviewable[position] : undefined;
  const choose = (key: string, trigger: HTMLButtonElement, following: string[]) => {
    returnFocus.current = trigger;
    setSelected({ key, trigger, following });
  };
  const findTrigger = (key: string) =>
    listRef.current?.querySelector<HTMLButtonElement>(
      `[data-overview-review="${CSS.escape(key)}"]`,
    );
  useLayoutEffect(() => {
    if (!selected) return;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      if (!visible || compact) {
        returnFocus.current = null;
        setSelected(null);
      } else if (position < 0) {
        for (const [index, key] of selected.following.entries()) {
          const trigger = findTrigger(key);
          if (trigger) {
            choose(key, trigger, selected.following.slice(index + 1));
            return;
          }
        }
        setSelected(null);
      }
    });
    return () => {
      current = false;
    };
  }, [compact, position, selected, visible]);
  const move = (index: number) => {
    const key = keys[index];
    const trigger = key && findTrigger(key);
    if (key && trigger) {
      trigger.scrollIntoView({ block: "nearest" });
      choose(key, trigger, keys.slice(index + 1));
    }
  };
  const closeReview = () => setSelected(null);
  // The chat's width beside the panel, which the card is never wider than.
  const [room, setRoom] = useState<number | null>(null);
  const reviewing = !!selected;
  useLayoutEffect(() => {
    const chat = listRef.current?.closest('aside[aria-label="Overview"]')?.previousElementSibling;
    if (!reviewing || !chat) return;
    const measure = () => setRoom(chat.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(chat);
    return () => observer.disconnect();
  }, [reviewing]);
  const open = (agent: AgentInfo) => {
    // On a phone the drawer covers the session being opened; beside a desktop chat it stays.
    if (compact) onClose();
    onOpenAgent(agent.id);
  };
  const board = onOpenBoard && (
    <OpenBoardButton
      onClick={() => {
        onClose();
        onOpenBoard();
      }}
    />
  );
  const list = (
    <OverviewList
      rows={rows}
      names={names}
      now={now}
      compact={compact}
      ground={compact ? "bg-popover" : "bg-sidebar"}
      warning={warning}
      loading={loading}
      canAsk={canAsk}
      onAsk={ask}
      onOpen={open}
      earlierOpen={earlierOpen}
      onEarlierOpen={setEarlierOpen}
      selected={active ? reviewKey(active) : null}
      onReview={
        compact
          ? undefined
          : (row, trigger) => {
              const key = reviewKey(row);
              if (selected?.key === key) closeReview();
              else choose(key, trigger, keys.slice(keys.indexOf(key) + 1));
            }
      }
    />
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
            {board && <div className="mt-2 flex px-1">{board}</div>}
          </div>
        </DialogContent>
      </Dialog>
    );

  // Beside the chat the panel is `OverviewDock`, which holds it and its close button.
  return (
    <Popover.Root open={!!selected && visible} onOpenChange={(open) => !open && closeReview()}>
      <div ref={listRef} className="chat-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {list}
      </div>
      {selected && <Popover.Anchor virtualRef={{ current: selected.trigger.closest("li") }} />}
      <Popover.Portal>
        <Popover.Content
          aria-label="Review Needs you item"
          side="left"
          align="start"
          sideOffset={8}
          sticky="always"
          onInteractOutside={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("[data-overview-needs-row]")
            )
              event.preventDefault();
            else returnFocus.current = null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = returnFocus.current;
            returnFocus.current = null;
            if (trigger?.isConnected) trigger.focus();
            else if (trigger) document.getElementById("supervisor-overview-toggle")?.focus();
          }}
          // Up to 480px, as the chat beside the panel allows, short of its far edge.
          style={room ? { maxWidth: `min(calc(100vw - 2rem), ${room - 16}px)` } : undefined}
          className="z-50 flex max-h-dvh w-[480px] max-w-[calc(100vw-2rem)] flex-col rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg outline-none"
        >
          {active && (
            <OverviewReview
              row={active}
              workspace={names.get(active.agent.projectId) ?? ""}
              sentence={
                // An approval's short title; a long command shows in full in the box under it.
                (() => {
                  const short = reviewTitle(active, roots);
                  return short && <span className="line-clamp-2">{short}</span>;
                })() ??
                (active.needs?.action === "Queue paused"
                  ? "Queue paused"
                  : active.needs && (
                      <NeedsText
                        // A failure's title is its whole error, which the card then says nowhere else.
                        needs={
                          active.needs.action === "Failed" && active.agent.error
                            ? { ...active.needs, text: active.agent.error.trim() }
                            : active.needs
                        }
                        short={(path) => path}
                        dot={false}
                        title
                      />
                    ))
              }
              short={(path) => cardPath(path, roots)}
              index={position}
              count={keys.length}
              onMove={(offset) => move(position + offset)}
              onClose={closeReview}
              onOpen={() => {
                returnFocus.current = null;
                closeReview();
                open(active.agent);
              }}
              onAsk={(quote) => {
                returnFocus.current = null;
                closeReview();
                ask(active.agent, quote);
              }}
              canAsk={canAsk}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** "Open board": a link in the words' own weight, as the rows' quiet actions are; it leads to the page. */
export function OpenBoardButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      className="text-muted-foreground hover:text-foreground"
      onClick={onClick}
    >
      Open board
    </Button>
  );
}

/** Overview's workspace filter on the board: kept while the app is open, as pages come and go. */
let boardWorkspaceKept: string | null = null;

/**
 * Overview as a page of its own, opened from the sidebar's Overview row or "Open board" beside the
 * Supervisor chat: the same groups and rows, with room for them, and Earlier as a group of its own
 * at the end rather than a fold inside Done. "In" narrows it to one workspace. Asking Supervisor
 * about an approval drafts the question in Supervisor's message and goes there to send it.
 */
export function OverviewBoard({
  workspace,
  compact,
  onOpenAgent,
  onAskSupervisor,
}: {
  workspace: WorkspaceSnapshot | null;
  compact: boolean;
  onOpenAgent: (sessionId: string) => void;
  /** Mentions the chat in Supervisor's message and shows it there; absent where Supervisor is not. */
  onAskSupervisor: ((agent: AgentInfo) => void) | null;
}) {
  const supervisorId = supervisorPane(workspace)?.sessionId ?? null;
  const [earlierOpen, setEarlierOpen] = useState(false);
  const { rows, warning, loading, now } = useOverviewRows(workspace, supervisorId, earlierOpen);
  const names = workspaceNames(workspace);
  const [filter, setFilterState] = useState(boardWorkspaceKept);
  const setFilter = (next: string | null) => {
    boardWorkspaceKept = next;
    setFilterState(next);
  };
  // Only workspaces with a session listed can be picked, in the sidebar's order.
  const listedIn = new Set(rows.map((row) => row.agent.projectId));
  const choices = [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].filter(
    (project) => listedIn.has(project.id),
  );
  const current = filter && listedIn.has(filter) ? filter : null;
  const shown = current ? rows.filter((row) => row.agent.projectId === current) : rows;
  return (
    <div data-testid="overview-page" className="flex h-full min-h-0 flex-col">
      <div className="chat-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-3 pt-3 pb-6">
          <div className="mb-3 flex items-center gap-2 px-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Workspace: ${current ? (names.get(current) ?? "") : "All workspaces"}`}
                  disabled={!choices.length}
                >
                  <Folder className="size-4" aria-hidden="true" />
                  In: {current ? names.get(current) : "All workspaces"}
                  <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuRadioGroup
                  value={current ?? ""}
                  onValueChange={(value) => setFilter(value || null)}
                >
                  <DropdownMenuRadioItem value="">All workspaces</DropdownMenuRadioItem>
                  {choices.map((project) => (
                    <DropdownMenuRadioItem key={project.id} value={project.id}>
                      <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <OverviewList
            rows={shown}
            names={names}
            now={now}
            compact={compact}
            ground="bg-background"
            warning={warning}
            loading={loading}
            canAsk={!!onAskSupervisor}
            onAsk={(agent) => onAskSupervisor?.(agent)}
            onOpen={(agent) => onOpenAgent(agent.id)}
            earlierOpen={earlierOpen}
            onEarlierOpen={setEarlierOpen}
            board
          />
        </div>
      </div>
    </div>
  );
}

/**
 * The groups themselves, shared by the panel and the board. Rows stand apart by space alone, and
 * groups further apart than rows. On the board, Earlier is a group of its own after Done; beside
 * the chat it folds inside Done, where there is less room for headers.
 */
function OverviewList({
  rows,
  names,
  now,
  compact,
  ground,
  warning,
  loading,
  canAsk,
  onAsk,
  onOpen,
  earlierOpen,
  onEarlierOpen,
  selected = null,
  onReview,
  board = false,
}: {
  rows: readonly OverviewRow[];
  names: ReadonlyMap<string, string>;
  now: number;
  compact: boolean;
  ground: "bg-sidebar" | "bg-popover" | "bg-background";
  warning: string | null;
  loading: boolean;
  canAsk: boolean;
  onAsk: (agent: AgentInfo) => void;
  onOpen: (agent: AgentInfo) => void;
  earlierOpen: boolean;
  onEarlierOpen: (open: boolean) => void;
  /** The Needs you item whose review card is open (`reviewKey`), beside the Supervisor chat. */
  selected?: string | null;
  /** Opens or closes a Needs you item's review card; absent where there is none (a phone, the board). */
  onReview?: ((row: OverviewRow, trigger: HTMLButtonElement) => void) | undefined;
  board?: boolean;
}) {
  const [doneAll, setDoneAllState] = useState(doneAllKept);
  const setDoneAll = (next: boolean) => {
    doneAllKept = next;
    setDoneAllState(next);
  };
  const item = (row: OverviewRow) => (
    <OverviewItem
      key={row.agent.id}
      row={row}
      workspace={names.get(row.agent.projectId) ?? ""}
      now={now}
      onOpen={() => onOpen(row.agent)}
      selected={selected !== null && selected === reviewKey(row)}
      onReview={
        onReview && row.group === "Needs you" && canReview(row)
          ? (trigger) => onReview(row, trigger)
          : undefined
      }
      onAsk={row.agent.pending[0]?.kind === "approval" ? () => onAsk(row.agent) : undefined}
      canAsk={canAsk}
    />
  );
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
  const doneRows = rows.filter((row) => row.group === "Done");
  const earlierRows = board ? earlierFold(doneRows).earlier : [];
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
        const fold = !board && earlier.length > 0 && (!more || doneAll);
        return (
          grouped.length > 0 && (
            <SidebarSection
              key={group}
              title={group}
              label
              // Done is history: beside the chat it starts folded to its header so what runs and
              // what needs you lead, and a folded Done still shows a finish nobody has opened by
              // the rows' dot. The board has room for it, so it starts open there.
              defaultExpanded={board || group !== "Done"}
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
      {earlierRows.length > 0 && (
        // History from past days, a group of its own that starts folded; its rows' gists are read
        // only once it is opened.
        <SidebarSection
          title="Earlier"
          label
          defaultExpanded={earlierOpen}
          onExpandedChange={onEarlierOpen}
          action={count(earlierRows, earlierRows.length)}
        >
          <ul className="space-y-2">{earlierOpen && earlierRows.map(item)}</ul>
        </SidebarSection>
      )}
    </div>
  );
}

/**
 * One session, led by the Supervisor chat's notice line so the two read as one row: its provider's
 * mark, "Workspace / Chat" with the chat's name in the stronger weight, how it ended or what is
 * queued, then its age (a spinner while it works, the unseen dot before an unopened finish). Under
 * it, in the text's column, its one-liners, because they are the reason to look: what it needs from
 * you, what it is doing or what it did, two lines at most; last, its model, quietest of all. A
 * paused queue offers "Review queue", which opens the session where it is resumed. An approval says only what it
 * would do, on one line so several fit at once and each starts where the others do; a longer one
 * unfolds in place from the chevron after its cut, since nobody should approve what they cannot
 * read in full.
 */
function OverviewItem({
  row,
  workspace,
  now,
  onOpen,
  selected,
  onReview,
  onAsk,
  canAsk,
}: {
  row: OverviewRow;
  workspace: string;
  now: number;
  onOpen: () => void;
  selected: boolean;
  onReview?: ((trigger: HTMLButtonElement) => void) | undefined;
  onAsk: (() => void) | undefined;
  canAsk: boolean;
}) {
  const { agent } = row;
  const home = useHomePath();
  // A file the request names, written from the session's folder, else with "~" for home.
  const short = (path: string) => {
    const relative = shortPath(path, [agent.directory], null);
    return relative === path ? home(path) : relative;
  };
  // An approval is answered here as in its chat; anything else is answered by opening it.
  const request = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  const approval = request && row.needs ? row.needs : null;
  const [unfolded, setUnfolded] = useState(false);
  const [cut, setCut] = useState(false);
  // Held as state, not a ref: the line becomes a button once it is cut, which mounts it afresh.
  const [action, setAction] = useState<HTMLSpanElement | null>(null);
  // Whether one line cuts what the approval would do short, measured again as the panel or the
  // text changes; a cut one's "…" follows a word, never a stop (see `trimTruncateEnd`).
  const approvalText = approval ? `${approval.verb ?? ""} ${approval.text}` : "";
  useLayoutEffect(() => {
    const element = action;
    if (!element || unfolded) return;
    let restore: (() => void) | null = null;
    const check = () => {
      restore?.();
      const over = element.scrollWidth > element.clientWidth + 0.5;
      setCut(over);
      restore = over ? trimTruncateEnd(element) : null;
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => {
      observer.disconnect();
      restore?.();
    };
  }, [action, unfolded, approvalText]);
  const foldable = !!approval && (cut || unfolded);
  const name = supervisorAgentName(agent);
  const task = briefLine(row.task);
  const state = chatState(agent);
  const outcome =
    row.group === "Done" && agent.status === "failed"
      ? "Failed"
      : row.group === "Done" && agent.status === "interrupted"
        ? "Stopped"
        : "";
  const model = agent.model
    ? modelName(agent.model)
    : (agent.providerLabel ?? agentProviderName(agent.provider));
  // A paused queue says what waits in its own line, with the action that resumes it.
  const paused = row.needs?.action === "Queue paused";
  const extras = [row.queued && !paused ? `${row.queued} queued` : "", outcome].filter(Boolean);
  // The latest update leads; before a session has said anything, what it was asked stands in,
  // quieter, since it is the request rather than anything the session said. An approval or a
  // paused queue says what it needs and nothing more, as the Supervisor chat's rows do.
  const said = row.group === "Needs you" ? "" : row.update || (row.group === "Done" ? "" : task);
  // The whole row is one target, as a notice row's toggle lies under its line: the button spans
  // the row and the row's own controls sit above it. A row with a review card opens the card, and
  // its chat's name is then the way to the chat; any other row opens its session.
  const control = "pointer-events-auto";
  return (
    <li
      data-overview-needs-row={row.group === "Needs you" ? "" : undefined}
      className={cn(
        "relative rounded-md hover:bg-sidebar-accent/70 has-[:focus-visible]:bg-sidebar-accent/70",
        selected && "bg-sidebar-accent",
      )}
    >
      {onReview ? (
        <button
          type="button"
          onClick={(event) => onReview(event.currentTarget)}
          aria-label={`Review ${name}`}
          aria-haspopup="dialog"
          aria-expanded={selected}
          data-overview-row={row.group}
          data-overview-review={reviewKey(row)}
          className="absolute inset-0 rounded-md outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${name}`}
          data-overview-row={row.group}
          className="absolute inset-0 rounded-md outline-none"
        />
      )}
      <div className="pointer-events-none relative flex min-w-0 items-start gap-2 px-2 py-2 text-ui">
        <span className="flex h-5 shrink-0 items-center">
          <RowWorkspace sessionId={agent.id} />
        </span>
        <div className="min-w-0 flex-1">
          {/* The Supervisor chat's notice line: "Workspace / Chat", then how it ended or what waits. */}
          <div className="flex h-5 min-w-0 items-center gap-2">
            <NoticeChat
              title
              chat={{ workspace, label: name }}
              sessionId={agent.id}
              onOpen={onReview ? onOpen : undefined}
              className="flex-1"
            >
              {extras.length > 0 &&
                extras.map((part) => (
                  <span
                    key={part}
                    className={cn(
                      "text-xs [text-box:trim-both_cap_alphabetic]",
                      part === "Failed" ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {part}
                  </span>
                ))}
            </NoticeChat>
            {row.group === "Working" && state === "working" ? (
              <span className="ml-auto flex shrink-0">
                <RowWorking />
              </span>
            ) : (
              <span className="ml-auto flex shrink-0 items-center gap-2">
                {state === "done" && (
                  // Level with the middle of the time's lowercase letters, not its capitals: it
                  // rests on the time's baseline, raised by half the x-height less half its size.
                  <span className="mb-[calc(0.5ex-2.5px)] flex self-end text-xs">
                    <SidebarDot dot="done" />
                  </span>
                )}
                <span className="text-xs text-muted-foreground tabular-nums [text-box:trim-both_cap_alphabetic]">
                  {shortAge(row.updatedAt, now)}
                </span>
              </span>
            )}
          </div>
          {row.needs?.text && (!approval || approval.description) && (
            <span className="mt-1 block leading-5 break-words text-muted-foreground">
              <NeedsText needs={row.needs} short={short} />
            </span>
          )}
          {approval &&
            !approval.description &&
            (() => {
              // Every approval reads the same way, so the dot and "Approve:" stand at the same place
              // in each row: what it would do on one line after them, cut with "…" when too long,
              // and then, right after it, the chevron that unfolds it in place, wrapped under its
              // own first letter, since nobody should approve what they cannot read in full. A line
              // that fits, or one in a row with a review card, which shows it whole, leaves the row's
              // own button under it.
              const content = (
                <>
                  <span className="shrink-0 whitespace-pre">
                    <NeedsText needs={approval} short={short} lead />{" "}
                  </span>
                  <span
                    ref={setAction}
                    className={cn("min-w-0", unfolded ? "break-words" : "truncate")}
                  >
                    <ApprovalAction needs={approval} short={short} />
                  </span>
                  {foldable && (
                    // As the chevron after "Finished" on a Supervisor chat row, right after its word.
                    <span className="flex h-5 shrink-0 items-center">
                      <ChevronRight
                        aria-hidden="true"
                        className={cn(
                          "size-3 text-muted-foreground transition-transform motion-reduce:transition-none",
                          unfolded && "rotate-90",
                        )}
                      />
                    </span>
                  )}
                </>
              );
              const line = "mt-1 flex w-full min-w-0 items-start leading-5 text-muted-foreground";
              return foldable && !onReview ? (
                <button
                  type="button"
                  data-overview-fold=""
                  aria-expanded={unfolded}
                  onClick={() => setUnfolded(!unfolded)}
                  className={cn(
                    control,
                    line,
                    "mobile-hit-area rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  {content}
                </button>
              ) : (
                <span className={line}>{content}</span>
              );
            })()}
          {said && (
            <span
              className={cn(
                // A step smaller than the title above it, so the title reads as one.
                "mt-1 block text-xs leading-5 break-words text-muted-foreground",
                // Needs you keeps its line as it is; an unopened finish keeps two lines, as it is
                // news; the rest say their gist in one.
                row.needs ? "" : unseenDone(row) ? "line-clamp-2" : "truncate",
              )}
            >
              {said}
            </span>
          )}
          {paused && (
            <div className="my-2.5 flex">
              {/* Outlined as the Supervisor chat's "Review queue" and the approval card's Decline. */}
              <Button size="xs" variant="outline" className={control} onClick={onOpen}>
                Review queue
              </Button>
            </div>
          )}
          {/* While its card is open, the card holds these answers; the row keeps only what it says. */}
          {onAsk && !selected && (
            // Asking is not an answer: it stands apart at the row's right edge, under the time,
            // and on a line of its own there when the row is too narrow for both.
            <div className="my-2.5 flex flex-wrap items-center gap-x-5 gap-y-2">
              {request && <QuickApproval agent={agent} pending={request} className={control} />}
              <button
                type="button"
                disabled={!canAsk}
                onClick={onAsk}
                className={cn(
                  control,
                  "mobile-hit-area ml-auto flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                )}
              >
                <MessageCircle className="size-3.5" />
                {/* Trimmed to its capitals, so the icon centres on the letters rather than on a line
                    box that runs below them. */}
                <span className="[text-box:trim-both_cap_alphabetic]">Ask Supervisor</span>
              </button>
            </div>
          )}
          {/* The provider's mark before the model's name, as the composer's model picker has them;
              set off from the line above it as lines in a row are, unless actions already are. */}
          <span
            className={cn(
              "flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-muted-foreground",
              !paused && (!onAsk || selected) && "mt-1",
            )}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center opacity-80">
              <ProviderIcon provider={agent.provider} size={12} />
            </span>
            <span className="min-w-0 truncate">{model}</span>
          </span>
        </div>
      </div>
    </li>
  );
}

/**
 * What a session needs. The action leads in full ink and what it is about follows a step quieter;
 * only a failure keeps the error colour, since a request is not an error. A command reads as code
 * by its font alone: a highlight would turn a long one into a block, and a clamped one would show
 * the next line's edge.
 */
function NeedsText({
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

/**
 * Takes the stops a one-line cut would leave before its "…" (see `ellipsisTrim`) out of the shown
 * text, writing the "…" itself after the word, so a cut path never reads "permission-3.…". Only
 * when the cut falls in the last text, so nothing after it shows; left alone if the line would still
 * overflow. Returns what puts the text back, unless React has since rewritten it.
 */
function trimTruncateEnd(element: HTMLElement): (() => void) | null {
  const style = getComputedStyle(element);
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return null;
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  // The line ends where its "…" begins.
  const edge =
    element.getBoundingClientRect().right -
    parseFloat(style.paddingRight) -
    context.measureText("…").width;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let end: { node: Text; offset: number } | null = null;
  let last: Text | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    last = text;
    for (let offset = 0; offset < text.length; offset++) {
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      const rect = range.getClientRects()[0];
      if (rect?.width && rect.right <= edge + 0.5) end = { node: text, offset: offset + 1 };
    }
  }
  if (!end || end.node !== last) return null;
  const { node, offset } = end;
  const original = node.data;
  const drop = ellipsisTrim(original.slice(0, offset));
  if (!drop) return null;
  const trimmed = `${original.slice(0, offset - drop)}…`;
  node.data = trimmed;
  const restore = () => {
    if (node.data === trimmed) node.data = original;
  };
  if (element.scrollWidth > element.clientWidth + 0.5) {
    restore();
    return null;
  }
  return restore;
}
