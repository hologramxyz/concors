import {
  PROJECT_RENAME_CAPABILITY,
  type ProjectIcon,
  type WorkspaceOperation,
  type WorkspaceProject,
  type WorkspacePullRequests,
} from "@concors/protocol";
import { cn } from "cn";
import { AgentLoadingIcon } from "@/agents/activity";
import { ChevronRight } from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useRevealItem } from "@/components/ui/reveal";
import { ProjectActions, type ProjectNewTab } from "./project-actions";
import { ProjectImage } from "./project-image";
import { useContext, useRef, useState } from "react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { WorkspacePullRequestCount } from "@/pull-requests/workspace-count";
import { useAgents } from "@/agents/context";
import { useTerminalSessions } from "@/terminal/use-terminal-sessions";
import { useHomePath } from "./home-path";
import {
  AGENT_DOT_COLOR,
  workspaceAttention,
  workspaceAttentionLabel,
  type WorkspaceAttention,
} from "@/agents/agent-status";

export function WorkspaceSidebarItem({
  project,
  parent,
  compact,
  selected,
  current,
  expanded,
  canEdit,
  dropTarget = false,
  icon,
  pullRequests,
  onSelect,
  toggles = false,
  onNewTab,
  newTab,
  onToggleExpanded,
  onOpenPullRequests,
  execute,
  onCommand,
}: {
  project: WorkspaceProject;
  /** A chat being dragged would move here if dropped now. */
  dropTarget?: boolean;
  /** Shown beside the name only when another workspace has the same name. */
  parent?: string | undefined;
  compact: boolean;
  selected: boolean;
  /**
   * Whether this is the workspace you are in, when the sidebar also lists its tabs: its name is
   * then a little stronger than the others', and the selected tab row carries the fill.
   */
  current?: boolean | undefined;
  canEdit: boolean;
  icon: ProjectIcon | undefined;
  pullRequests?: WorkspacePullRequests | undefined;
  /** Its open list shows each dot on its own row, so the folder has no dot of its own. */
  expanded?: boolean;
  onSelect: (id: string) => void;
  /**
   * Choosing the row only expands or collapses it, so it says so to a screen reader and shows
   * desktop's fold chevron at its end.
   */
  toggles?: boolean;
  /** Offers New tab in the workspace's phone menu. */
  onNewTab?: ((projectId: string) => void) | undefined;
  /** Offers New tab, with every way to start one, in the project's desktop menu. */
  newTab?: ProjectNewTab | undefined;
  /** Folds the workspace independently of the selected chat. */
  onToggleExpanded?: () => void;
  onOpenPullRequests?: (projectId: string, repository?: string) => void;
  execute: (operation: WorkspaceOperation) => Promise<void>;
  onCommand: (operation: WorkspaceOperation) => void;
}) {
  const mobile = useContext(CompactLayoutContext);
  const connection = useContext(TerminalConnectionContext);
  const summed = workspaceAttention(project, useAgents(), useTerminalSessions());
  const attention = expanded
    ? { ...summed, kind: null, needsInput: 0, failed: 0, done: 0, working: 0 }
    : summed;
  // Older daemons reject `project.rename` outright, so the menu item stays disabled for them.
  const canRename =
    canEdit &&
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PROJECT_RENAME_CAPABILITY);
  // Mirrors the agent rename: the ref stops blur after Enter/Escape from committing a second time.
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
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
    const name = value.trim().slice(0, 120);
    // Clearing the field returns to the folder's name, which then follows the shell again.
    if (name ? name === project.name : !project.renamed) return;
    onCommand({
      kind: "project.rename",
      projectId: project.id,
      expectedVersion: project.version,
      name: name || null,
    });
  };
  const folder = useHomePath()(project.directory);
  const attentionLabel = workspaceAttentionLabel(attention);
  const details = (folder || attentionLabel) && (
    <>
      {folder && <p>{folder}</p>}
      {attentionLabel && <p className="opacity-75">{attentionLabel}</p>}
    </>
  );
  // Phones fold on the project name. Desktop has a separate, always visible toggle.
  const foldable = onToggleExpanded && !mobile && !compact && renaming === null;
  const image = (
    <span className="relative flex shrink-0">
      <ProjectImage
        key={icon?.source ?? "fallback"}
        source={icon?.source ?? null}
        isGit={icon?.isGit ?? false}
        name={project.name}
      />
      <AttentionBadge attention={attention} label={attentionLabel} />
    </span>
  );
  const count = !compact && onOpenPullRequests && (
    <WorkspacePullRequestCount
      project={project}
      listing={pullRequests}
      onOpen={onOpenPullRequests}
    />
  );
  const button = (
    <button
      type="button"
      data-steady-while-creating
      disabled={!canEdit}
      // A button's name replaces its contents for a screen reader, so the dot's text goes here too.
      aria-label={attentionLabel ? `${project.name}, ${attentionLabel}` : project.name}
      data-workspace-id={project.id}
      onClick={() => onSelect(project.id)}
      // The workspace you are in, even while one of its tab rows carries the selection's fill.
      aria-current={(current ?? selected) ? "page" : undefined}
      aria-expanded={toggles ? !!expanded : undefined}
      className={cn(
        "flex min-w-0 flex-1 items-center rounded-md text-ui disabled:opacity-50",
        compact
          ? "sidebar-rail-control font-semibold"
          : "h-(--ds-sidebar-row-height) gap-ds-2 px-ds-2",
      )}
    >
      {image}
      {/* Names are trimmed to their cap height, as the icon's letter is, so the row centres the
          capitals on the icon rather than the line, whose baseline the font sets a little high.
          The padding keeps descenders inside the clip and leaves the centre where it is. */}
      {!compact && (
        <span
          className={cn(
            "truncate py-1 [text-box:trim-both_cap_alphabetic]",
            mobile ? current === false && "text-sidebar-foreground/80" : "ds-sidebar-name",
          )}
        >
          {mobile ? (
            project.name
          ) : (
            // Only the name opens the tooltip, so the rest of the row stays free for its controls.
            <SidebarTooltip content={details}>
              <span>{project.name}</span>
            </SidebarTooltip>
          )}
        </span>
      )}
      {!compact && parent && (
        <span className="min-w-0 shrink-[2] truncate py-1 text-muted-foreground [text-box:trim-both_cap_alphabetic]">
          {parent}
        </span>
      )}
      {toggles && !compact && (
        // Desktop's fold chevron, shown for good where touch has no hover to reveal it, at the
        // row's end so the workspace keeps its icon. The row itself is the toggle, so this only
        // shows which way it is folded.
        <span
          aria-hidden="true"
          data-workspace-chevron={expanded ? "expanded" : "collapsed"}
          className="ml-auto flex size-[20px] shrink-0 items-center justify-center text-muted-foreground"
        >
          <ChevronRight
            className={cn(
              "size-ds-icon-md transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
              expanded && "rotate-90",
            )}
          />
        </span>
      )}
    </button>
  );
  return (
    <li
      ref={item}
      data-drop-workspace={project.id}
      data-workspace-row={project.id}
      data-drop-target={dropTarget || undefined}
      onContextMenu={(event) => {
        // The name field keeps its own menu. An open menu's events pass through here too, though it
        // is drawn outside the row.
        if (mobile || compact || renaming !== null) return;
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        const row = event.currentTarget.getBoundingClientRect();
        setMenuAt({ x: event.clientX - row.left, y: event.clientY - row.top });
      }}
      // Read by the icon's attention badge, which matches the row's fill (styles.css).
      data-selected={selected || undefined}
      className={cn(
        // Keyboard focus shows, but a clicked row does not stay filled once selection moves on.
        // An open menu is matched by `aria-expanded`, as the tooltip around its trigger keeps
        // `data-state` closed, and by its popup, as the fold chevron is `aria-expanded` too.
        // `data-state` still marks the pull request count's open hover card.
        "group relative flex items-center rounded-(--ds-sidebar-row-radius)",
        selected
          ? "ds-row-selected has-[:focus-visible:not([data-pointer-focus])]:ring-1 has-[:focus-visible:not([data-pointer-focus])]:ring-focus"
          : "hover:bg-sidebar-row-hover has-[:focus-visible:not([data-pointer-focus])]:bg-sidebar-row-hover has-[[aria-haspopup=menu][aria-expanded=true]]:bg-sidebar-row-hover has-[[data-state=open]]:bg-sidebar-row-hover",
        !compact && (mobile ? "pr-ds-1" : "pr-ds-2"),
        mobile && "mobile-project",
      )}
    >
      {renaming !== null ? (
        <div className="flex h-(--ds-sidebar-row-height) min-w-0 flex-1 items-center gap-ds-2 px-ds-2">
          {image}
          <input
            ref={renameInput}
            aria-label="Project name"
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
      ) : mobile || !compact ? (
        button
      ) : (
        <SidebarTooltip content={details}>{button}</SidebarTooltip>
      )}
      {mobile && count}
      {!compact && (
        <ProjectActions
          project={project}
          canEdit={canEdit}
          execute={execute}
          renaming={renaming !== null}
          onRename={canRename ? () => setRename(project.name) : undefined}
          onNewTab={onNewTab && (() => onNewTab(project.id))}
          newTab={newTab}
          menuAt={menuAt}
          onMenuClose={() => setMenuAt(null)}
          onCloseAutoFocus={(event) => {
            // The menu's focus trap outlives the input's autoFocus, so hand focus over here
            // instead of returning it to the trigger.
            if (renameRef.current === null) return;
            event.preventDefault();
            renameInput.current?.focus();
          }}
        />
      )}
      {!mobile && count}
      {foldable && (
        <SidebarTooltip content={expanded ? "Collapse" : "Expand"}>
          <button
            type="button"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${project.name}`}
            aria-expanded={!!expanded}
            data-workspace-toggle={project.id}
            onClick={onToggleExpanded}
            className="grid size-ds-6 shrink-0 place-items-center rounded-ds-sm text-fg-secondary outline-none hover:bg-fill-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-focus"
          >
            <ChevronRight
              className={cn(
                "size-ds-icon-sm transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
                expanded && "rotate-90",
              )}
            />
          </button>
        </SidebarTooltip>
      )}
    </li>
  );
}

/**
 * The corner of a workspace's icon, when something in it wants a look: a question, a failure or a
 * finished turn, or, folded, an agent still at work, with the spinner a tab's badge has. Unfolded,
 * work in progress shows on its own row instead.
 */
export function AttentionBadge({
  attention,
  label,
}: {
  attention: WorkspaceAttention;
  label: string;
}) {
  if (!attention.kind) return null;
  return (
    <span
      role="img"
      aria-label={label}
      data-workspace-attention={attention.kind}
      // Cut out of whatever the row is filled with (`workspace-badge-surface`), in whole pixels so
      // it stays round.
      className="workspace-badge-surface pointer-events-none absolute -right-1 -bottom-1 z-20 flex size-[10px] items-center justify-center rounded-full"
    >
      {attention.kind === "working" ? (
        <AgentLoadingIcon className="size-ds-icon-xs" />
      ) : (
        <span
          className={cn(
            "size-[6px] rounded-full",
            AGENT_DOT_COLOR[attention.kind === "needs_input" ? "attention" : attention.kind],
          )}
        />
      )}
    </span>
  );
}
