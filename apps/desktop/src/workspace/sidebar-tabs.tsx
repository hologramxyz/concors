import {
  ChevronRight,
  ArrowRightLeft,
  Clock,
  Ellipsis,
  Eye,
  GitFork,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { useAudience } from "@/team/sharing";
import { TeamBindingContext } from "@/team/state";
import { useFleet } from "@/machines/fleet-context";
import type { ProjectChatBot } from "./project-chat-bots";
import { ProviderIcon } from "@/agents/provider-icon";
import { useContext, useRef, useState, type ReactNode } from "react";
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
import { Collapse } from "@/components/ui/collapse";
import { useRevealItem } from "@/components/ui/reveal";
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

/** The dot's colour on a provider's logo: the dots' own, and quiet when nothing has happened. */
function sessionColor(status: AgentStatus) {
  switch (status.status) {
    case "Done":
      return AGENT_DOT_COLOR.done;
    case "Needs input":
      return AGENT_DOT_COLOR.attention;
    case "Failed":
    case "Interrupted":
      return AGENT_DOT_COLOR.failed;
    default:
      return "bg-fg-disabled";
  }
}

/**
 * What an agent is doing, on the bottom right corner of its provider's logo and cut out of it in the
 * row's own fill (`workspace-badge-surface`). With no logo to sit on it stands in its place.
 */
function RowBadge({
  on,
  quiet,
  children,
  ...props
}: {
  on: boolean;
  quiet?: boolean;
  children: ReactNode;
  "data-row-working"?: string;
}) {
  return (
    <span
      data-row-badge={on ? "" : undefined}
      className={cn(
        "flex items-center justify-center",
        on &&
          quiet &&
          "group-focus-within/row:absolute group-focus-within/row:-right-[2px] group-focus-within/row:-bottom-[2px] group-hover/row:absolute group-hover/row:-right-[2px] group-hover/row:-bottom-[2px]",
        on &&
          !quiet &&
          "workspace-badge-surface absolute -right-[2px] -bottom-[2px] size-[10px] rounded-full",
      )}
      {...props}
    >
      {children}
    </span>
  );
}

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
  const phone = useContext(CompactLayoutContext);
  const quiet = !phone && !session && state !== "working";
  const hasIcon = !!status;
  return (
    <span
      role={status ? "img" : undefined}
      aria-label={status ? `Agent status: ${status.status}` : undefined}
      data-provider={status?.provider}
      data-row-state={state}
      data-background-agents={background || undefined}
      className="relative flex size-[20px] shrink-0 items-center justify-center"
    >
      {status && (
        <span
          data-provider-icon=""
          className={cn(
            // A hidden provider must leave the center free for an unanswered question.
            "absolute inset-0 flex items-center justify-center",
            quiet &&
              "group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:hover)]:opacity-0",
          )}
        >
          <ProviderIcon provider={status.provider} />
        </span>
      )}
      {state === "working" ? (
        <RowBadge on={hasIcon} data-row-working="">
          <AgentLoadingIcon className={hasIcon ? "size-ds-icon-xs shrink-0" : "size-ds-icon-md"} />
        </RowBadge>
      ) : state === "running" ? (
        <span aria-hidden="true" className="size-[5px] rounded-full bg-muted-foreground" />
      ) : (
        (session || state === "attention" || state === "failed" || state === "done") && (
          <RowBadge on={hasIcon} quiet={quiet}>
            <span
              className={cn(
                "size-[6px] rounded-full",
                status ? sessionColor(status) : state && AGENT_DOT_COLOR[state],
              )}
            />
          </RowBadge>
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
  chatBots,
  now,
  selected,
  scheduled,
  onOpen,
  onSession,
  onPane,
  selectedPane,
  paneMenu,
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
  chatBots: ReadonlyMap<string, ProjectChatBot>;
  now: number;
  selected: boolean;
  /** A schedule runs prompts in this chat. */
  scheduled: boolean;
  onOpen: () => void;
  onSession: (id: string) => void;
  /**
   * Opens one pane of the row's tab. Given, a split tab lists every pane, a plain shell included,
   * and not only its agents: for a sidebar that is the only way to a pane.
   */
  onPane?: ((paneId: string) => void) | undefined;
  /** The pane on screen, marked among the listed panes: there, no tab bar says which it is. */
  selectedPane?: string | null | undefined;
  /** More items for a pane's menu on a phone, where the sidebar stands in for the tab bar. */
  paneMenu?: ((paneId: string) => ReactNode) | undefined;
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
  const phone = useContext(CompactLayoutContext);
  // A phone's sidebar is its map of every chat, so a split tab starts unfolded there.
  const [expanded, setExpanded] = useState(phone);
  // Its sessions stay in the page until the list has shut.
  const [listed, setListed] = useState(phone);
  const toggle = (open: boolean) => {
    setExpanded(open);
    if (open) setListed(true);
  };
  const sessions =
    row.kind !== "tab"
      ? undefined
      : onPane
        ? row.panes?.map((pane) => ({ ...pane, open: () => onPane(pane.id) }))
        : row.sessions?.map((session) => ({
            ...session,
            id: session.status.id,
            terminal: false,
            open: () => onSession(session.status.id),
          }));
  const split = !!sessions && sessions.length > 1;
  const closed = row.kind !== "tab";
  const title = row.kind === "closed" ? row.chat.title : row.title;
  const status = rowAgentStatus(row);
  const chat = row.kind === "closed" ? row.chat.agent : row.kind === "tab" ? row.chat : undefined;
  const bot = !split && chat ? chatBots.get(chat.id) : undefined;
  const background = useContext(BackgroundTerminalsContext);
  const binding = useContext(TeamBindingContext);
  const fleet = useFleet();
  const shared = !!useAudience(binding?.machine ?? fleet?.focused, chat?.id)?.length;
  const terminal = row.kind === "terminal" && background ? row.terminal : undefined;
  // Mirrors the tab rename: the ref stops blur after Enter/Escape from committing a second time.
  const [renaming, setRenaming] = useState<string | null>(null);
  const item = useRef<HTMLLIElement>(null);
  useRevealItem(item);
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
  // A tab of one pane has its pane's items in its own menu; a split tab's panes each have theirs.
  const only = phone && !split && row.kind === "tab" ? row.panes?.[0]?.id : undefined;
  const more = only && paneMenu ? paneMenu(only) : undefined;
  const usable = !!onRename || !!onFork || !!onPin || !!onDelete || !!terminal || canMove || !!more;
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
      className={cn(
        "flex h-(--ds-sidebar-row-height) min-w-0 flex-1 items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) text-left ds-sidebar-chat outline-none focus-visible:ring-1 focus-visible:ring-ring",
        // A split row shares the icon-to-title gap with its disclosure button.
        phone ? "pl-ds-2" : split && "pl-ds-1",
      )}
    >
      {split ? (
        <span className="sr-only">
          {sessions
            .flatMap(({ status }) => (status ? [status.status + " " + status.providerName] : []))
            .join(", ")}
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
              {bot && <p className="opacity-75">Started by {bot.name}</p>}
              {providerName && <p className="opacity-75">{providerName}</p>}
              {statusLabel && <p className="opacity-75">{statusLabel}</p>}
            </>
          }
        >
          <span>{title}</span>
        </SidebarTooltip>
      </span>
      {shared && (
        <Eye className="size-ds-icon-xs shrink-0 text-fg-secondary" aria-label="Shared chat" />
      )}
      {pinned && <Pin className="size-ds-icon-xs shrink-0 text-fg-secondary" aria-label="Pinned" />}
      {scheduled && (
        <Clock
          className="size-ds-icon-xs shrink-0 text-fg-secondary"
          aria-label="Scheduled agent"
        />
      )}
      {/* The time gives its place to the "…" button while that shows: hovered, focused, with its menu
          open or on a touch screen. An agent at work says so on its logo, where a time would only say
          "now". */}
      {state !== "working" && (!selected || phone) && (
        <span className="shrink-0 ds-sidebar-meta text-muted-foreground tabular-nums group-hover/row:hidden group-has-[[aria-haspopup]:focus-visible]/row:hidden group-has-[[aria-haspopup][aria-expanded=true]]/row:hidden [@media(hover:none)]:hidden">
          {shortAge(row.time, now)}
        </span>
      )}
    </button>
  );
  // The expanded sessions have their own hover targets. Only the tab reveals its controls.
  const header = (
    <div
      data-tab-row=""
      data-selected={selected || undefined}
      className={cn(
        "group/row relative flex items-center gap-ds-1 rounded-(--ds-sidebar-row-radius)",
        selected
          ? "ds-row-selected"
          : "hover:bg-sidebar-row-hover has-[[aria-haspopup][aria-expanded=true]]:bg-sidebar-row-hover",
        // Keep the status and title in the same columns as the project icon and name.
        phone ? "mobile-sidebar-tab pr-ds-1" : "px-ds-2",
      )}
    >
      {split && renaming === null && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={(expanded ? "Collapse" : "Expand") + " sessions in " + title}
          onClick={() => toggle(!expanded)}
          className={cn(
            phone && "ml-ds-2",
            "group/disclosure grid size-[20px] shrink-0 place-items-center rounded-ds-sm text-fg-secondary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus [@media(hover:none)]:flex [@media(hover:none)]:w-auto",
          )}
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
              "invisible size-ds-icon-sm transition-transform duration-(--ds-motion-duration-quick) ease-ds-move [grid-area:1/1] group-hover/row:visible group-focus-visible/disclosure:visible motion-reduce:transition-none [@media(hover:none)]:visible",
              expanded && "rotate-90",
            )}
          />
        </button>
      )}
      {renaming !== null ? (
        <div
          className={cn(
            "flex h-(--ds-sidebar-row-height) min-w-0 flex-1 items-center gap-ds-2 pr-ds-2",
            phone && "pl-ds-2",
          )}
        >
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
          icon={<Ellipsis className="size-ds-icon-sm" />}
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
          {more && (
            <>
              <RowMenuSeparator />
              {more}
            </>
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
                // Share the trailing space with the timestamp. Leave the entire width
                // to the selected chat until its menu is revealed.
                "absolute right-ds-2 group-hover/row:static focus-visible:static aria-expanded:static [@media(hover:none)]:static",
                "mobile-tap-target flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:text-sidebar-foreground focus-visible:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100",
                // Kept mounted while renaming so closing the menu can hand focus to the input.
                renaming !== null && "invisible",
              )}
            >
              <Ellipsis className="size-ds-icon-sm" />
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
        phone && <span aria-hidden="true" className="mobile-row-spacer size-6 shrink-0" />
      )}
    </div>
  );
  return (
    <li
      ref={item}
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
      {split && listed && (
        <Collapse open={expanded} appear onClosed={() => setListed(false)}>
          <ul
            data-tab-sessions=""
            className={cn(
              "w-full min-w-0 space-y-0.5 pt-0.5 pl-ds-4",
              phone && "mobile-sidebar-sessions",
            )}
          >
            {sessions.map(({ id, name, terminal, status, open }) => (
              <li key={id} className={phone && paneMenu ? "flex items-center" : undefined}>
                <button
                  type="button"
                  data-tab-row=""
                  data-sidebar-session={status?.id}
                  data-sidebar-pane={status ? undefined : id}
                  data-provider={status?.provider}
                  aria-current={selected && id === selectedPane ? "true" : undefined}
                  title={[
                    name,
                    status?.providerName,
                    status?.status,
                    status &&
                      chatBots.has(status.id) &&
                      "Started by " + chatBots.get(status.id)?.name,
                  ]
                    .filter(Boolean)
                    .join("\n")}
                  className="flex h-(--ds-sidebar-row-height) w-full min-w-0 flex-1 items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) px-ds-2 text-left ds-sidebar-chat outline-none hover:bg-sidebar-row-hover focus-visible:ring-1 focus-visible:ring-ring aria-[current]:bg-fill-hover aria-[current]:font-medium"
                  onClick={open}
                >
                  {terminal && !status ? (
                    <span className="flex size-[20px] shrink-0 items-center justify-center">
                      <Terminal className="size-ds-icon-sm text-fg-secondary" />
                    </span>
                  ) : (
                    <RowDot
                      session={!!status}
                      status={status}
                      state={
                        status && (status.running || status.background > 0)
                          ? "working"
                          : status?.dot
                      }
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                </button>
                {phone && paneMenu && (
                  <RowMenuSheet
                    label={`Actions for ${name}`}
                    title={name}
                    className="mobile-tap-target flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground"
                    icon={<Ellipsis className="size-ds-icon-sm" />}
                  >
                    {paneMenu(id)}
                  </RowMenuSheet>
                )}
              </li>
            ))}
          </ul>
        </Collapse>
      )}
    </li>
  );
}

/** Chats whose workspace was removed: listed apart and muted, since there is nowhere to open them. */
export function UnavailableChats({ chats, now }: { chats: readonly AgentInfo[]; now: number }) {
  if (!chats.length) return null;
  return (
    <li>
      <p className="flex h-(--ds-sidebar-row-height) items-center px-ds-2 text-ui text-muted-foreground">
        Unavailable project
      </p>
      <ul className="space-y-0.5">
        {chats.map((chat) => (
          <li
            key={chat.id}
            data-agent-id={chat.id}
            className="flex h-(--ds-sidebar-row-height) items-center gap-ds-2 px-ds-2 ds-sidebar-chat text-muted-foreground"
          >
            <span aria-hidden="true" className="w-[20px] shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {chat.paneName ?? chat.tabName ?? chat.name}
            </span>
            <span className="shrink-0 ds-sidebar-meta tabular-nums">
              {shortAge(chat.updatedAt, now)}
            </span>
            <span aria-hidden="true" className="mobile-row-spacer size-6 shrink-0" />
          </li>
        ))}
      </ul>
    </li>
  );
}
