import {
  ChevronRight,
  ArrowRightLeft,
  Clock,
  Ellipsis,
  GitFork,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react";
import { ProviderIcon } from "@/agents/provider-icon";
import { useContext, useRef, useState } from "react";
import { agentProviderName, type AgentInfo } from "@concors/protocol";
import { cn } from "cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AgentLoadingIcon } from "@/agents/activity";
import { AGENT_DOT_COLOR, type AgentDot, type AgentStatus } from "@/agents/agent-status";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { CompactLayoutContext } from "@/components/compact-layout";
import {
  RowMenuGroup,
  RowMenuItem,
  RowMenuSeparator,
  RowMenuSheet,
} from "@/components/row-menu-sheet";
import { BackgroundTerminalsContext } from "@/terminal/background-terminals";
import { shortAge } from "@/lib/format-date";
import { useShownThroughQuickSave } from "@/workspace/steady-save";
import {
  rowAgentStatus,
  rowPinned,
  rowState,
  rowStatusLabel,
  type SidebarRow,
} from "./sidebar-rows";

function sessionColor(status: AgentStatus) {
  switch (status.status) {
    case "Done":
      return "bg-emerald-500";
    case "Needs input":
      return "bg-amber-500";
    case "Failed":
    case "Interrupted":
      return "bg-destructive";
    default:
      return "bg-muted-foreground/40";
  }
}

/** An expanded session keeps its status even after its unread marker has cleared. */
function RowDot({
  state,
  status,
  session = false,
}: {
  state: ReturnType<typeof rowState>;
  status: AgentStatus | null | undefined;
  session?: boolean;
}) {
  const background = status?.background ?? 0;
  return (
    <span
      role={status ? "img" : undefined}
      aria-label={status ? `Agent status: ${status.status}` : undefined}
      data-provider={status?.provider}
      data-row-state={state}
      data-background-agents={background || undefined}
      // The workspace icon is 20px, not a spacing step, so titles line up with workspace names.
      className="relative flex size-[20px] shrink-0 items-center justify-center"
    >
      {status && <ProviderIcon provider={status.provider} size={15} />}
      {state === "working" ? (
        <span
          data-row-working
          className={cn(
            "flex items-center justify-center",
            status &&
              "absolute -right-px -bottom-px size-[10px] rounded-full bg-sidebar ring-1 ring-sidebar",
          )}
        >
          <AgentLoadingIcon className={status ? "size-[12px] shrink-0" : "size-4"} />
        </span>
      ) : state === "running" ? (
        <span aria-hidden="true" className="size-[5px] rounded-full bg-muted-foreground" />
      ) : (
        (session || state === "attention" || state === "done") && (
          <span
            className={cn(
              "flex",
              status && "absolute right-0 bottom-0 rounded-full ring-1 ring-sidebar",
            )}
          >
            {status ? (
              <span className={cn("size-[6px] rounded-full", sessionColor(status))} />
            ) : (
              state && <SidebarDot dot={state} />
            )}
          </span>
        )
      )}
    </span>
  );
}

/**
 * A status dot, in whole pixels: the browser paints a box on whole pixels, so a dot sized in rem
 * (4.875px at the app's 13px root) came out 4 wide and 5 tall wherever its row fell between them.
 */
export function SidebarDot({ dot }: { dot: AgentDot }) {
  return (
    <span aria-hidden="true" className={cn("size-[5px] rounded-full", AGENT_DOT_COLOR[dot])} />
  );
}

/**
 * One tab, closed chat, or background terminal under its workspace. Rows have no close button:
 * closing is the tab's job, and what was closed stays here, muted, while it can be opened again.
 */
export function SidebarTabRow({
  row,
  now,
  selected,
  scheduled,
  onOpen,
  onSession,
  onRename,
  onFork,
  onPin,
  onDelete,
  moveTargets = [],
  onMove,
  draggable,
  onMoveDragStart,
  onMoveDragEnd,
}: {
  row: SidebarRow;
  now: number;
  selected: boolean;
  /** A schedule runs prompts in this chat. */
  scheduled: boolean;
  onOpen: () => void;
  onSession: (id: string) => void;
  /** Absent when the row cannot be renamed right now. */
  onRename: ((name: string) => void) | undefined;
  /** Absent for terminals, and for a chat that cannot be forked right now. */
  onFork: (() => void) | undefined;
  /** Pins or unpins the row's chat; absent for terminals. */
  onPin?: (() => void) | undefined;
  /** Asks to delete the row's chat; absent for terminals. */
  onDelete?: (() => void) | undefined;
  /** The workspaces it could move to. */
  moveTargets?: readonly { id: string; name: string }[];
  /** Moves the row to a workspace; absent when it cannot move. */
  onMove?: ((projectId: string) => void) | undefined;
  /** Whether it can be dragged at all: to a workspace, or onto another tab's row. */
  draggable?: boolean | undefined;
  onMoveDragStart?: (() => void) | undefined;
  onMoveDragEnd?: (() => void) | undefined;
}) {
  const [expanded, toggle] = useState(false);
  const sessions = row.kind === "tab" ? row.sessions : undefined;
  const split = !!sessions && sessions.length > 1;
  const closed = row.kind !== "tab";
  const title = row.kind === "closed" ? row.chat.title : row.title;
  const status = rowAgentStatus(row);
  const background = useContext(BackgroundTerminalsContext);
  const phone = useContext(CompactLayoutContext);
  const terminal = row.kind === "terminal" && background ? row.terminal : undefined;
  // Mirrors the tab rename: the ref stops blur after Enter/Escape from committing a second time.
  const [renaming, setRenaming] = useState<string | null>(null);
  const renameRef = useRef<string | null>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const setRename = (value: string | null) => {
    renameRef.current = value;
    setRenaming(value);
  };
  const commitRename = () => {
    const value = renameRef.current;
    if (value === null) return;
    setRename(null);
    onRename?.(value);
  };
  const providerName =
    status?.providerName ??
    (row.kind === "closed"
      ? (row.chat.agent.providerLabel ?? agentProviderName(row.chat.agent.provider))
      : undefined);
  const statusLabel = rowStatusLabel(row);
  const state = rowState(row);
  const pinned = rowPinned(row);
  const canMove = !!onMove && moveTargets.length > 0;
  const usable = !!onRename || !!onFork || !!onPin || !!onDelete || !!terminal || canMove;
  // A quick workspace save leaves the "…" menu in place, unusable, rather than hiding it.
  const actions = useShownThroughQuickSave(usable);
  const button = (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      data-agent-id={status?.id ?? (row.kind === "closed" ? row.chat.agent.id : undefined)}
      data-agent-closed={row.kind === "closed" || undefined}
      data-sidebar-tab-id={row.kind === "tab" ? row.tabId : undefined}
      data-background-terminal={row.kind === "terminal" ? row.terminal.id : undefined}
      onClick={onOpen}
      className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {split ? (
        <span className="sr-only">
          {sessions.map(({ status }) => status.status + " " + status.providerName).join(", ")}
        </span>
      ) : (
        <RowDot state={state} status={status} />
      )}
      <span className={cn("min-w-0 flex-1 truncate", closed && "text-muted-foreground")}>
        {/* Only the name opens the details, so the rest of the row stays free for its "…" menu. */}
        <SidebarTooltip
          content={
            <>
              <p className="font-medium break-words">{title}</p>
              {providerName && <p className="opacity-75">{providerName}</p>}
              {statusLabel && <p className="opacity-75">{statusLabel}</p>}
            </>
          }
        >
          <span>{title}</span>
        </SidebarTooltip>
      </span>
      {pinned && <Pin className="size-3.5 shrink-0 text-muted-foreground" aria-label="Pinned" />}
      {scheduled && (
        <Clock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Scheduled agent" />
      )}
      {state !== "working" && (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {shortAge(row.time, now)}
        </span>
      )}
    </button>
  );
  // The expanded sessions have their own hover targets. Only the tab reveals its controls.
  const header = (
    <div
      className={cn(
        "group/row flex items-center rounded-md hover:bg-sidebar-accent/70",
        selected &&
          "bg-sidebar-accent hover:bg-sidebar-accent has-[[aria-expanded=true]]:bg-sidebar-accent",
        phone && "mobile-sidebar-tab",
      )}
    >
      {split && renaming === null && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={(expanded ? "Collapse" : "Expand") + " sessions in " + title}
          onClick={() => toggle(!expanded)}
          className="group/disclosure ml-2 grid size-[20px] shrink-0 place-items-center rounded text-muted-foreground hover:bg-background [@media(hover:none)]:flex [@media(hover:none)]:w-auto"
        >
          {/* The tab summarizes all its agents. It has no single provider logo. */}
          {state && (
            <span
              aria-hidden="true"
              className="[grid-area:1/1] [@media(hover:hover)]:group-hover/row:invisible [@media(hover:hover)]:group-focus-visible/disclosure:invisible [@media(hover:none)]:order-last"
            >
              <RowDot state={state} status={null} />
            </span>
          )}
          <ChevronRight
            className={cn(
              "invisible size-3.5 [grid-area:1/1] group-hover/row:visible group-focus-visible/disclosure:visible [@media(hover:none)]:visible",
              expanded && "rotate-90",
            )}
          />
        </button>
      )}
      {renaming !== null ? (
        <div className="flex h-8 min-w-0 flex-1 items-center gap-2 px-2">
          <span aria-hidden="true" className="w-[20px] shrink-0" />
          <input
            ref={renameInput}
            aria-label="Tab name"
            autoFocus
            value={renaming}
            maxLength={120}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setRename(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              // Keep Enter, Escape and app shortcuts away from the handlers outside the sidebar.
              event.stopPropagation();
              if (event.key === "Enter") {
                event.preventDefault();
                commitRename();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setRename(null);
              }
            }}
            className="min-w-0 flex-1 rounded bg-background px-1.5 py-0.5 text-ui text-foreground ring-1 ring-ring outline-none"
          />
        </div>
      ) : (
        button
      )}
      {actions && phone ? (
        // A phone opens row menus as sheets, with the same items; each runs once the sheet has gone.
        <RowMenuSheet
          label={`Actions for ${title}`}
          disabled={!usable}
          title={title}
          className={cn(
            "mobile-tap-target flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground",
            renaming !== null && "invisible",
          )}
          icon={<Ellipsis className="size-4" />}
        >
          {onPin && (
            <RowMenuItem icon={pinned ? <PinOff /> : <Pin />} onSelect={onPin}>
              {pinned ? "Unpin" : "Pin"}
            </RowMenuItem>
          )}
          {onRename && (
            <RowMenuItem icon={<Pencil />} onSelect={() => setRename(title)}>
              Rename
            </RowMenuItem>
          )}
          {onFork && (
            <RowMenuItem icon={<GitFork />} onSelect={onFork}>
              Fork chat
            </RowMenuItem>
          )}
          {canMove && (
            <RowMenuGroup label="Move to project">
              {moveTargets.map((target) => (
                <RowMenuItem
                  key={target.id}
                  icon={<ArrowRightLeft />}
                  onSelect={() => onMove?.(target.id)}
                >
                  {target.name}
                </RowMenuItem>
              ))}
            </RowMenuGroup>
          )}
          {onDelete && (
            <>
              <RowMenuSeparator />
              <RowMenuItem icon={<Trash2 />} destructive onSelect={onDelete}>
                Delete
              </RowMenuItem>
            </>
          )}
          {terminal && (
            <>
              <RowMenuItem icon={<RotateCcw />} onSelect={() => background?.reopen(terminal)}>
                Reopen
              </RowMenuItem>
              <RowMenuItem icon={<Square />} onSelect={() => background?.stop(terminal)}>
                Stop
              </RowMenuItem>
            </>
          )}
        </RowMenuSheet>
      ) : actions ? (
        <DropdownMenu>
          <SidebarTooltip content="Tab options">
            <DropdownMenuTrigger
              aria-label={`Actions for ${title}`}
              disabled={!usable}
              className={cn(
                "mobile-tap-target flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:text-sidebar-foreground focus-visible:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100",
                // Kept mounted while renaming so closing the menu can hand focus to the input.
                renaming !== null && "invisible",
              )}
            >
              <Ellipsis className="size-4" />
            </DropdownMenuTrigger>
          </SidebarTooltip>
          <DropdownMenuContent
            align="start"
            className="w-56"
            onCloseAutoFocus={(event) => {
              // The menu's focus trap outlives the input's autoFocus, so hand focus over here
              // instead of returning it to the trigger.
              if (renameRef.current === null) return;
              event.preventDefault();
              renameInput.current?.focus();
            }}
          >
            {onPin && (
              <DropdownMenuItem onSelect={onPin}>
                {pinned ? (
                  <>
                    <PinOff /> Unpin
                  </>
                ) : (
                  <>
                    <Pin /> Pin
                  </>
                )}
              </DropdownMenuItem>
            )}
            {onRename && (
              <DropdownMenuItem onSelect={() => setRename(title)}>
                <Pencil /> Rename tab
              </DropdownMenuItem>
            )}
            {onFork && (
              <DropdownMenuItem onSelect={onFork}>
                <GitFork /> Fork chat
              </DropdownMenuItem>
            )}
            {canMove && (
              // Dragging has no keyboard or touch equivalent; this is the same move.
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <ArrowRightLeft /> Move to project
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-80 max-w-72 overflow-y-auto">
                  {moveTargets.map((target) => (
                    <DropdownMenuItem key={target.id} onSelect={() => onMove?.(target.id)}>
                      <span className="truncate">{target.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {onDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </>
            )}
            {terminal && (
              <>
                <DropdownMenuItem onSelect={() => background?.reopen(terminal)}>
                  <RotateCcw /> Reopen
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => background?.stop(terminal)}>
                  <Square /> Stop
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span aria-hidden="true" className="mobile-row-spacer size-6 shrink-0" />
      )}
    </div>
  );
  return (
    <li
      data-sidebar-row={row.key}
      // Where a dragged pane or chat row can join this tab.
      data-drop-tab={row.kind === "tab" ? row.tabId : undefined}
      draggable={(draggable ?? canMove) && renaming === null}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        // Firefox starts no drag without data, and the row's name is what it is if dropped elsewhere.
        event.dataTransfer.setData("text/plain", title);
        onMoveDragStart?.();
      }}
      onDragEnd={onMoveDragEnd}
    >
      {header}
      {expanded && split && (
        <ul className="mb-1 w-full min-w-0 pl-4">
          {sessions.map(({ name, status }) => (
            <li key={status.id}>
              <button
                type="button"
                data-sidebar-session={status.id}
                data-provider={status.provider}
                title={name + " · " + status.providerName + " · " + status.status}
                className="flex h-8 w-full min-w-0 items-center gap-2 rounded px-1.5 text-left text-ui hover:bg-sidebar-accent"
                onClick={() => onSession(status.id)}
              >
                <RowDot
                  session
                  status={status}
                  state={status.running || status.background > 0 ? "working" : status.dot}
                />
                <span className="min-w-0 flex-1 truncate">{name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Chats whose workspace was removed: listed apart and muted, since there is nowhere to open them. */
export function UnavailableChats({ chats, now }: { chats: readonly AgentInfo[]; now: number }) {
  if (!chats.length) return null;
  return (
    <li>
      <p className="flex h-8 items-center px-2 text-ui text-muted-foreground">
        Unavailable project
      </p>
      <ul className="space-y-0.5">
        {chats.map((chat) => (
          <li
            key={chat.id}
            data-agent-id={chat.id}
            className="flex h-8 items-center gap-2 px-2 text-ui text-muted-foreground"
          >
            <span aria-hidden="true" className="w-[20px] shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {chat.paneName ?? chat.tabName ?? chat.name}
            </span>
            <span className="shrink-0 text-xs tabular-nums">{shortAge(chat.updatedAt, now)}</span>
            <span aria-hidden="true" className="mobile-row-spacer size-6 shrink-0" />
          </li>
        ))}
      </ul>
    </li>
  );
}
