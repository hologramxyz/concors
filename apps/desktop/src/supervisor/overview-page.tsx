import { useContext, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Folder,
  List,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { Popover } from "radix-ui";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { setReviewOpen } from "@/agents/review-changes-state";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isMachineOwner, useTeamAccess } from "@/team/access";
import { machineOf } from "@/team/shared";
import { WorkspaceImageContext, useWorkspaceImages } from "@/workspace/use-project-icons";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { SupervisorActions } from "./actions";
import { cardPath } from "./card-path";
import { OverviewCard, type OverviewCardActions } from "./overview-card";
import { OverviewDock } from "./overview-dock";
import {
  setOverviewNarrow,
  setOverviewView,
  setSupervisorOpen,
  useOverviewLayout,
} from "./overview-layout";
import {
  canActOn,
  currentScope,
  earlierFold,
  inScope,
  inStage,
  nextStage,
  overviewGroups,
  overviewNarrow,
  placeRows,
  reviewKey,
  reviewTitle,
  roleOn,
  scopeChoices,
  scopeKey,
  scopeLabel,
  stageCounts,
  unseenDone,
  type OverviewGroup,
  type OverviewScope,
  type PlacedRow,
  type ScopeChoices,
} from "./overview-model";
import { SourceScope } from "./overview-sources";
import { useOverviewSources, type OverviewSource } from "./overview-sources-store";
import { OverviewReview } from "./overview-review";
import { OverviewList } from "./overview";
import { sourceRows, useOverviewRows, workspaceNames } from "./use-overview";
import { SUPERVISOR_PANEL_WIDTHS } from "./overview-width";
import { SupervisorPage } from "./page";
import { supervisorPane } from "./pane";
import { useAskSupervisor } from "./use-ask-supervisor";
import { useOpenSupervisor } from "./use-open-supervisor";
import { SupervisorAskButton, SupervisorFace, SupervisorTitle } from "./supervisor-face";
import { SupervisorMark } from "./nav";
import { useReviewSelection } from "./use-review";

/** Overview's filter: kept while the app is open, as pages come and go. */
let scopeKept: OverviewScope = { kind: "all" };
/** Whether the board's Done column is open: kept while the app is open. */
let boardDoneKept = false;

/**
 * Overview as a page, opened from the sidebar's Overview row: every session as a card, grouped by
 * what it needs from you (Needs you, Working, Ready for review, Done), with the Supervisor chat
 * beside it on desktop for the machine's owner, so asking about a card and answering it happen on
 * one page. The list can be shown as a board, a column per group; a group comes from what each
 * session is doing, so cards are never dragged between columns. A phone shows the list with a row
 * of stage chips that narrow it to one group, and asks Supervisor on its own page.
 */
export function OverviewPage({
  workspace,
  connected,
  onOpenAgent,
  onOpenSupervisor,
  onOpenProject,
  onOpenPullRequests,
  machineName,
  accountName,
  onOpenElsewhere,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  onOpenAgent: (sessionId: string) => void;
  /** The machine in view, as the machine switcher names it. */
  machineName?: string | undefined;
  /** The signed-in person: whose chats this machine's are when it names no owner. */
  accountName?: string | undefined;
  /** Opens a chat listed from another machine (see `OverviewFeeds`), as "Shared with you" does. */
  onOpenElsewhere?: ((source: OverviewSource, agent: AgentInfo) => void) | undefined;
  /** Supervisor's own page, where a phone asks. */
  onOpenSupervisor: () => void;
  /** Brings up a workspace, where a file the Supervisor links to opens. */
  onOpenProject: (projectId: string) => void;
  onOpenPullRequests: () => void;
}) {
  const compact = useContext(CompactLayoutContext);
  const workspaceImages = useWorkspaceImages(workspace);
  const access = useTeamAccess();
  // Supervisor, schedules and bots are the machine owner's alone (see `isMachineOwner`).
  const owner = isMachineOwner(access);
  const layout = useOverviewLayout();
  const view = compact ? "list" : layout.view;
  const panel = owner && !compact;
  // A narrow window leaves no room for the cards beside the Supervisor panel: it folds, and opens
  // over the list.
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element || compact) return;
    const measure = () => setOverviewNarrow(overviewNarrow(element.clientWidth));
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(element);
    return () => observer.disconnect();
  }, [compact]);
  const { ask, canAsk, focusComposer } = useAskSupervisor(workspace, connected);
  // A card's Ask Supervisor needs its chat open, folded panel or phone alike.
  useOpenSupervisor(connected, owner);
  const supervisorId = supervisorPane(workspace)?.sessionId ?? null;
  const [earlierOpen, setEarlierOpen] = useState(false);
  const {
    rows: here,
    warning,
    loading,
    now,
  } = useOverviewRows(workspace, supervisorId, earlierOpen);
  // This machine's cards, then every other machine's that Overview lists (desktop only).
  const others = useOverviewSources();
  const thisMachine = {
    machineId: workspace?.machineId ?? "",
    machine: owner
      ? machineName || "This machine"
      : machineOf(access?.machineOwner?.name || "Teammate"),
    mine: owner,
    offline: false,
  };
  const rows: PlacedRow[] = [
    ...placeRows(here, thisMachine, access),
    ...others.flatMap((source) => sourceRows(source, now)),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sourceOf = (row: PlacedRow) =>
    row.place.machineId === thisMachine.machineId
      ? undefined
      : others.find((source) => source.machineId === row.place.machineId);
  const names = new Map([
    ...workspaceNames(workspace),
    ...others.flatMap((source) => [...workspaceNames(source.workspace)]),
  ]);
  const roots = [workspace, ...others.map((source) => source.workspace)].flatMap((snapshot) =>
    [...(snapshot?.projects ?? []), ...(snapshot?.closedProjects ?? [])].flatMap((project) =>
      project.directory ? [project.directory] : [],
    ),
  );
  const yours = (label: string, mine: boolean) => (mine ? `${label} (yours)` : label);
  const choices = scopeChoices(rows, [
    {
      machineId: thisMachine.machineId,
      label: yours(thisMachine.machine, owner),
      workspaces: [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])],
    },
    ...others.map((source) => ({
      machineId: source.machineId,
      label: yours(source.label, source.mine),
      workspaces: [...source.workspace.projects, ...(source.workspace.closedProjects ?? [])],
    })),
  ]);
  // Several machines: each card says whose it is, even where its machine names nobody.
  const ownerOf = (row: PlacedRow) =>
    !choices.everything
      ? undefined
      : row.place.mine
        ? accountName
        : (sourceOf(row)?.access?.machineOwner?.name ?? undefined);
  const [kept, setKept] = useState(scopeKept);
  const setScope = (next: OverviewScope) => {
    scopeKept = next;
    setKept(next);
  };
  const scope = currentScope(kept, choices);
  const inWorkspace = inScope(rows, scope);
  const [stage, setStage] = useState<OverviewGroup | null>(null);
  const shown = compact ? inStage(inWorkspace, stage) : inWorkspace;
  const listRef = useRef<HTMLDivElement>(null);
  const review = useReviewSelection(
    shown.filter((row) => !row.place.offline),
    !compact,
    listRef,
  );
  const { active, returnFocusRef } = review;
  // Supervisor's chat mounts over the next frames once unfolded; its message takes focus once it
  // is there, and a phone focuses its native field itself.
  const focusSoon = () => {
    if (compact) return;
    let frames = 0;
    const focus = () => {
      if (!focusComposer() && ++frames < 120) requestAnimationFrame(focus);
    };
    requestAnimationFrame(focus);
  };
  const askAbout = (row: PlacedRow, quote?: string) => {
    const elsewhere = sourceOf(row);
    ask(
      row.agent,
      quote,
      elsewhere
        ? { workspace: names.get(row.agent.projectId) ?? "", machine: elsewhere.label }
        : undefined,
    );
    if (compact) onOpenSupervisor();
    else setSupervisorOpen(true);
    focusSoon();
  };
  // A card from another machine opens there, as "Shared with you" opens it, and is answered there.
  const actionsFor = (row: PlacedRow): OverviewCardActions => {
    const elsewhere = sourceOf(row);
    const open = (agent: AgentInfo) =>
      elsewhere ? onOpenElsewhere?.(elsewhere, agent) : onOpenAgent(agent.id);
    return {
      onOpen: open,
      onReviewChanges: (agent) => {
        if (elsewhere) return open(agent);
        setReviewOpen(agent.id, true);
        onOpenAgent(agent.id);
      },
      onPullRequests: elsewhere ? () => open(row.agent) : onOpenPullRequests,
      onReview: compact ? undefined : review.toggle,
      onAsk: owner ? () => askAbout(row) : undefined,
      canAsk,
      canAnswer: () => canActOn(row, roleOn(elsewhere ? elsewhere.access : access, row.agent)),
    };
  };
  const card = (row: PlacedRow, small = false) => (
    <SourceScope key={row.agent.id} source={sourceOf(row)}>
      <OverviewCard
        row={row}
        workspace={names.get(row.agent.projectId) ?? ""}
        now={now}
        selected={!!active && reviewKey(active) === reviewKey(row)}
        compact={small}
        actions={actionsFor(row)}
        owner={ownerOf(row)}
      />
    </SourceScope>
  );
  const top = (
    <div className="mb-3 flex flex-wrap items-center gap-2 px-1">
      <ScopeFilter choices={choices} scope={scope} onChange={setScope} />
      {!compact && <ViewSwitch view={view} />}
    </div>
  );
  const body =
    view === "board" ? (
      <div data-overview-board="" className="min-w-full px-4 pt-3 pb-6">
        {top}
        <OverviewColumns
          rows={shown}
          card={(row) => card(row, true)}
          earlierOpen={earlierOpen}
          onEarlierOpen={setEarlierOpen}
        />
      </div>
    ) : (
      <div className="mx-auto w-full max-w-3xl px-3 pt-3 pb-6">
        {top}
        {compact && (
          <StageChips
            rows={inWorkspace}
            stage={stage}
            onPick={(next) => setStage(nextStage(stage, next))}
          />
        )}
        <OverviewList
          // A chosen chip's group opens, Done included, so the narrowed list is never folded away.
          key={stage ?? "all"}
          rows={shown}
          compact={compact}
          ground="bg-background"
          warning={warning}
          loading={loading}
          earlierOpen={earlierOpen}
          onEarlierOpen={setEarlierOpen}
          renderItem={(row) => card(row)}
          doneOpen={stage === "Done"}
        />
      </div>
    );
  return (
    <WorkspaceImageContext value={workspaceImages}>
      <div ref={page} data-testid="overview-page" className="relative flex h-full min-h-0 min-w-0">
        <Popover.Root
          open={!!review.selected && !compact}
          onOpenChange={(open) => !open && review.close()}
        >
          <div
            ref={listRef}
            className={cn(
              "chat-scroll min-h-0 min-w-0 flex-1",
              view === "board" ? "overflow-x-hidden overflow-y-auto" : "overflow-y-auto",
            )}
          >
            {body}
          </div>
          {review.selected && (
            <Popover.Anchor
              virtualRef={{
                current:
                  view === "board"
                    ? review.selected.trigger.closest("li")
                    : listAnchor(review.selected.trigger),
              }}
            />
          )}
          <Popover.Portal>
            <Popover.Content
              aria-label="Review Needs you item"
              // Beside a board's narrow card; under a list's wide one, or over it near the bottom.
              data-overview-review-card=""
              side={view === "board" ? "right" : "bottom"}
              align={view === "board" ? "start" : "end"}
              sideOffset={view === "board" ? 8 : 6}
              collisionPadding={8}
              // The list's card places itself (`listAnchor`); the board's turns aside and slides.
              avoidCollisions={view === "board"}
              sticky="always"
              onInteractOutside={(event) => {
                if (
                  event.target instanceof Element &&
                  event.target.closest("[data-overview-needs-row]")
                )
                  event.preventDefault();
                else returnFocusRef.current = null;
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                const trigger = returnFocusRef.current;
                returnFocusRef.current = null;
                if (trigger?.isConnected) trigger.focus();
              }}
              className="z-50 flex max-h-[calc(100dvh-1rem)] w-[480px] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg outline-none"
            >
              {active && (
                <SourceScope source={sourceOf(active)}>
                  <OverviewReview
                    row={active}
                    workspace={names.get(active.agent.projectId) ?? ""}
                    sentence={(() => {
                      const short = reviewTitle(active, roots);
                      return short ? (
                        <span className="line-clamp-2">{short}</span>
                      ) : active.needs?.action === "Queue paused" ? (
                        "Queue paused"
                      ) : active.needs?.action === "Failed" ? (
                        // Its whole error, which the card then says nowhere else.
                        `Failed: ${active.agent.error?.trim() || active.needs.text}`
                      ) : (
                        active.needs?.text || active.needs?.action
                      );
                    })()}
                    short={(path) => cardPath(path, roots)}
                    index={review.position}
                    count={review.keys.length}
                    onMove={review.move}
                    onClose={review.close}
                    onOpen={() => {
                      returnFocusRef.current = null;
                      review.close();
                      actionsFor(active).onOpen(active.agent);
                    }}
                    onAsk={(quote) => {
                      returnFocusRef.current = null;
                      review.close();
                      askAbout(active, quote);
                    }}
                    canAsk={owner && canAsk}
                    showAsk={owner}
                    canAnswer={actionsFor(active).canAnswer(active.agent)}
                    now={now}
                    onReviewChanges={() => {
                      returnFocusRef.current = null;
                      review.close();
                      actionsFor(active).onReviewChanges(active.agent);
                    }}
                  />
                </SourceScope>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        {panel && (
          <SupervisorPanel
            workspace={workspace}
            connected={connected}
            open={layout.supervisorOpen}
            narrow={layout.narrow}
            onOpenAgent={onOpenAgent}
            onOpenProject={onOpenProject}
          />
        )}
      </div>
    </WorkspaceImageContext>
  );
}

/**
 * Where the list's review card hangs from: under its card when it fits, else over it, else as low
 * as the window lets it, so it is always whole inside the window. A line across the card's width,
 * at the height the review card's top should be less its 6px gap.
 */
function listAnchor(trigger: HTMLElement): { getBoundingClientRect: () => DOMRect } | null {
  const li = trigger.closest("li");
  if (!li) return null;
  return {
    getBoundingClientRect: () => {
      const row = li.getBoundingClientRect();
      const card = document.querySelector<HTMLElement>("[data-overview-review-card]");
      const height = card?.offsetHeight ?? 0;
      const room = window.innerHeight - 8;
      const top =
        row.bottom + 6 + height <= room
          ? row.bottom + 6
          : row.top - 6 - height >= 8
            ? row.top - 6 - height
            : Math.max(8, room - height);
      return new DOMRect(row.left, top - 6, row.width, 0);
    },
  };
}

/**
 * The Supervisor chat at Overview's right, resizable as Overview is beside the Supervisor chat.
 * Folded, it leaves a slim edge to open it again, and the title bar offers "Ask Supervisor". On a
 * narrow page it covers the list while open, and folds away whole, the title bar's button being
 * the way back.
 */
function SupervisorPanel({
  workspace,
  connected,
  open,
  narrow,
  onOpenAgent,
  onOpenProject,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  open: boolean;
  narrow: boolean;
  onOpenAgent: (sessionId: string) => void;
  onOpenProject: (projectId: string) => void;
}) {
  const icon = "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground";
  const header = (
    <div className="flex h-9 shrink-0 items-center gap-1 px-2 select-none">
      <h2 className="mx-1 flex min-w-0 flex-1 text-ui">
        <SupervisorTitle live />
      </h2>
      <SupervisorActions workspace={workspace} />
      <SidebarTooltip place="title-bar" content="Fold Supervisor">
        <button
          type="button"
          aria-label="Fold Supervisor"
          className={icon}
          onClick={() => setSupervisorOpen(false)}
        >
          <PanelRightClose className="size-4" />
        </button>
      </SidebarTooltip>
    </div>
  );
  const chat = (
    <SupervisorPage
      workspace={workspace}
      connected={connected}
      onOpenAgent={onOpenAgent}
      onOpenProject={onOpenProject}
      embedded
    />
  );
  if (narrow)
    return open ? (
      <aside
        aria-label="Supervisor"
        className="absolute inset-0 z-20 flex flex-col bg-background text-ui text-foreground"
      >
        {header}
        {chat}
      </aside>
    ) : null;
  return (
    <>
      <OverviewDock
        open={open}
        onClose={() => setSupervisorOpen(false)}
        label="Supervisor"
        widths={SUPERVISOR_PANEL_WIDTHS}
        className="bg-background text-ui text-foreground"
        header={header}
      >
        {chat}
      </OverviewDock>
      {!open && (
        <aside
          aria-label="Supervisor, folded"
          className="flex w-10 shrink-0 flex-col items-center gap-1 border-l bg-background py-1.5"
        >
          <SidebarTooltip place="title-bar" content="Open Supervisor">
            <button
              type="button"
              aria-label="Open Supervisor"
              className={icon}
              onClick={() => setSupervisorOpen(true)}
            >
              <PanelRightOpen className="size-4" />
            </button>
          </SidebarTooltip>
          <span className="p-1">
            <SupervisorFace width={24} />
          </span>
          <SupervisorMark workspace={workspace} />
        </aside>
      )}
    </>
  );
}

/** In Overview's title bar while the Supervisor panel is folded: opens it with its message focused. */
export function OverviewAskSupervisor({ workspace }: { workspace: WorkspaceSnapshot | null }) {
  const compact = useContext(CompactLayoutContext);
  const owner = isMachineOwner(useTeamAccess());
  const { supervisorOpen } = useOverviewLayout();
  const { focusComposer } = useAskSupervisor(workspace, true);
  if (!owner || compact || supervisorOpen) return null;
  return (
    <SupervisorAskButton
      onClick={() => {
        setSupervisorOpen(true);
        let frames = 0;
        const focus = () => {
          if (!focusComposer() && ++frames < 120) requestAnimationFrame(focus);
        };
        requestAnimationFrame(focus);
      }}
    />
  );
}

/**
 * "In: All workspaces": narrows Overview to one workspace with a session listed. With other
 * machines listed too it starts at "Everything", then "My machine" and "Shared with me", then each
 * workspace under the machine it is on.
 */
function ScopeFilter({
  choices,
  scope,
  onChange,
}: {
  choices: ScopeChoices;
  scope: OverviewScope;
  onChange: (scope: OverviewScope) => void;
}) {
  const label = scopeLabel(scope, choices);
  const options = new Map<string, OverviewScope>([
    ["all", { kind: "all" }],
    ["mine", { kind: "mine" }],
    ["shared", { kind: "shared" }],
  ]);
  for (const machine of choices.machines)
    for (const item of machine.workspaces) {
      const value: OverviewScope = {
        kind: "workspace",
        machineId: machine.machineId,
        projectId: item.id,
      };
      options.set(scopeKey(value), value);
    }
  const item = (value: OverviewScope, name: string) => (
    <DropdownMenuRadioItem key={scopeKey(value)} value={scopeKey(value)}>
      <span className="min-w-0 flex-1 truncate">{name}</span>
    </DropdownMenuRadioItem>
  );
  const workspaces = (machine: ScopeChoices["machines"][number]) =>
    machine.workspaces.map((project) =>
      item(
        { kind: "workspace", machineId: machine.machineId, projectId: project.id },
        project.name,
      ),
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          aria-label={`Workspace: ${label}`}
          disabled={!choices.machines.length}
          className="max-w-full min-w-0"
        >
          <Folder className="size-4" aria-hidden="true" />
          <span className="min-w-0 truncate">In: {label}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={choices.everything ? "w-60" : "w-56"}>
        <DropdownMenuRadioGroup
          value={scopeKey(scope)}
          onValueChange={(value) => onChange(options.get(value) ?? { kind: "all" })}
        >
          {choices.everything ? (
            <>
              {item({ kind: "all" }, "Everything")}
              {item({ kind: "mine" }, "My machine")}
              {item({ kind: "shared" }, "Shared with me")}
              {choices.machines.map((machine) => (
                <div key={machine.machineId} role="group" aria-label={machine.label}>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{machine.label}</DropdownMenuLabel>
                  {workspaces(machine)}
                </div>
              ))}
            </>
          ) : (
            <>
              {item({ kind: "all" }, "All workspaces")}
              {choices.machines.flatMap(workspaces)}
            </>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** List or Board, drawn as a bot's Chat, Job, Memory and Runs tabs are. Remembered (see layout). */
function ViewSwitch({ view }: { view: "list" | "board" }) {
  const tabs = [
    { id: "list", label: "List", icon: List },
    { id: "board", label: "Board", icon: Columns3 },
  ] as const;
  return (
    <div
      role="tablist"
      aria-label="Overview layout"
      className="inline-flex rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
    >
      {tabs.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          onClick={() => setOverviewView(id)}
          className={cn(
            "mobile-hit-area flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui",
            view === id
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * A phone's stand-in for columns: a chip per group with its count, in a row that scrolls sideways.
 * A chip shows only its group; the chosen one, tapped again, shows them all.
 */
function StageChips({
  rows,
  stage,
  onPick,
}: {
  rows: readonly PlacedRow[];
  stage: OverviewGroup | null;
  onPick: (group: OverviewGroup) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Stages"
      className="-mx-3 mb-3 flex scroll-px-4 [scrollbar-width:none] gap-1.5 overflow-x-auto px-4"
    >
      {stageCounts(rows).map(({ group, count }) => (
        <Button
          key={group}
          size="xs"
          variant={stage === group ? "default" : "secondary"}
          aria-pressed={stage === group}
          className="mobile-hit-area shrink-0 font-normal whitespace-nowrap"
          onClick={() => onPick(group)}
        >
          {group === "Needs you" && count > 0 && <SidebarDot dot="attention" />}
          {group}
          <span className={cn("tabular-nums", stage !== group && "text-muted-foreground")}>
            {count}
          </span>
        </Button>
      ))}
    </div>
  );
}

/**
 * The board: a column per group, each card the list's card cut to its lines. Done is history, so
 * it starts as a thin folded column with its count, and its dot for a finish nobody opened; open,
 * it lists today's finishes with Earlier folded under them.
 */
function OverviewColumns({
  rows,
  card,
  earlierOpen,
  onEarlierOpen,
}: {
  rows: readonly PlacedRow[];
  card: (row: PlacedRow) => React.ReactNode;
  earlierOpen: boolean;
  onEarlierOpen: (open: boolean) => void;
}) {
  const [doneOpen, setDoneOpenState] = useState(boardDoneKept);
  const setDoneOpen = (next: boolean) => {
    boardDoneKept = next;
    setDoneOpenState(next);
  };
  const head = (group: OverviewGroup, count: number, extra?: React.ReactNode) => (
    <div className="flex h-8 items-center gap-2 px-2">
      <h2 className="min-w-0 flex-1 truncate text-ui font-medium text-muted-foreground">{group}</h2>
      {extra}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count}</span>
    </div>
  );
  return (
    // Columns give way down to a narrow card each; past that they scroll sideways under their own
    // scrollbar, right below them, rather than the page's at the window's foot.
    <div data-overview-columns="" className="flex items-start gap-3 overflow-x-auto pb-2">
      {overviewGroups.map((group) => {
        const grouped = rows.filter((row) => row.group === group);
        if (group !== "Done")
          return (
            <section
              key={group}
              aria-label={group}
              className="flex max-w-[380px] min-w-[170px] flex-1 flex-col rounded-xl bg-muted/50 p-1.5"
            >
              {head(group, grouped.length)}
              <ul className="space-y-2">{grouped.map(card)}</ul>
            </section>
          );
        const { listed, earlier } = earlierFold(grouped);
        if (!doneOpen)
          return (
            <section key={group} aria-label="Done, folded" className="shrink-0">
              <button
                type="button"
                aria-expanded={false}
                aria-label={`Open Done, ${grouped.length}`}
                onClick={() => setDoneOpen(true)}
                className="flex w-10 flex-col items-center gap-2 rounded-xl bg-muted/50 py-2 text-muted-foreground hover:text-foreground"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
                <span className="text-xs tabular-nums">{grouped.length}</span>
                {grouped.some(unseenDone) && (
                  <span data-header-unseen="" className="flex">
                    <SidebarDot dot="done" />
                  </span>
                )}
                <span className="text-ui font-medium [writing-mode:vertical-rl]">Done</span>
              </button>
            </section>
          );
        return (
          <section
            key={group}
            aria-label={group}
            className="flex max-w-[380px] min-w-[170px] flex-1 flex-col rounded-xl bg-muted/50 p-1.5"
          >
            {head(
              group,
              grouped.length,
              <button
                type="button"
                aria-label="Fold Done"
                aria-expanded
                onClick={() => setDoneOpen(false)}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ChevronLeft className="size-4" />
              </button>,
            )}
            <ul className="space-y-2">{listed.map(card)}</ul>
            {earlier.length > 0 && (
              <div className="mt-2">
                <SidebarSection
                  title="Earlier"
                  label
                  defaultExpanded={earlierOpen}
                  onExpandedChange={onEarlierOpen}
                  action={
                    <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
                      {earlier.length}
                    </span>
                  }
                >
                  <ul className="space-y-2">{earlierOpen && earlier.map(card)}</ul>
                </SidebarSection>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
