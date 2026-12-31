import { resourceKey, useFleet, type Source } from "@/machines/fleet-context";
import { Folder, Search } from "lucide-react";
import { useContext, useMemo, useRef, useState } from "react";
import type { WorkspaceProject } from "@concors/protocol";
import { WEBHOOK_TRIGGERS_CAPABILITY } from "@concors/protocol";
import { EmptyState } from "@/components/ui/empty-state";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useCommands } from "@/shortcuts/context";
import { isCompactCommand, type CommandId } from "@/shortcuts/bindings";
import { BoundShortcutKeys } from "@/shortcuts/shortcut-keys";
import { AgentStartedContext, useAgents } from "@/agents/context";
import { ProviderIcon } from "@/agents/provider-icon";
import { PaneProfileIcon } from "@/workspace/profile-icon";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useHomePath } from "@/workspace/home-path";
import { useShownThroughQuickSave, useSteadyInSave } from "@/workspace/steady-save";
import type { SessionPane } from "@/workspace/session-pane";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { ALL_NAV, type View } from "@/navigation";
import { startSetup } from "@/setup/store";
import type { ThemePreference } from "@/theme/use-theme";
import { matchScore, searchEntries, workspaceEntries, type SearchCategory } from "./index";

interface WorkspaceSearchProps {
  projects: readonly WorkspaceProject[];
  activeProjectId: string | undefined;
  canSelectProject: boolean;
  onSelectProject(id: string): void;
  onSelectPane(target: SessionPane): void;
  open: boolean;
  onOpenChange(open: boolean): void;
  onNavigate(view: View): void;
  onManageMachines(): void;
  onReconnect(): void;
  canReconnect: boolean;
  onSetTheme(theme: ThemePreference): void;
  onSignOut(): void;
}
interface Action {
  id: string;
  title: string;
  keywords: string;
  shortcut?: CommandId;
  run(): void;
}
interface ActionOptions {
  ownsFocus?: boolean;
  skipExitAnimation?: boolean;
}
const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "workspaces", label: "Projects" },
  { id: "tabs", label: "Tabs" },
  { id: "commands", label: "Commands" },
] as const;

export function WorkspaceSearch(props: WorkspaceSearchProps) {
  const compact = useContext(CompactLayoutContext);
  const returnFocus = useRef<HTMLElement | null>(null);
  const ranAction = useRef(false);
  const pendingAction = useRef<(() => void) | null>(null);
  // Held here, where it outlives the dialog: a search opened during a quick save says to reconnect
  // only if it would have before the save.
  const reconnect = useShownThroughQuickSave(!props.canSelectProject);
  const [skipExitAnimation, setSkipExitAnimation] = useState(false);
  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Search"
      skipExitAnimation={skipExitAnimation}
      // At the top, so it stays put as results come and go. The mobile drawer sits at the bottom.
      className={compact ? "" : "top-[12dvh] max-h-[76dvh] translate-y-0"}
      onOpenAutoFocus={() => {
        returnFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        ranAction.current = false;
        setSkipExitAnimation(false);
      }}
      onCloseAutoFocus={(event) => {
        // Wait for Radix to release its focus trap, not just for open=false. Otherwise
        // focusing an already-mounted pane can be swallowed by the closing dialog.
        const action = pendingAction.current;
        pendingAction.current = null;
        if (action) requestAnimationFrame(action);
        // A selected result owns destination focus, including on mobile. Cancelling restores Search.
        if (ranAction.current) {
          event.preventDefault();
          return;
        }
        if (compact) return;
        event.preventDefault();
        const target = returnFocus.current;
        requestAnimationFrame(() => {
          if (
            target?.isConnected &&
            !target.closest("[inert]") &&
            target.getClientRects().length &&
            !document.querySelector('[data-slot="dialog-content"][data-state="open"]')
          )
            target.focus();
        });
      }}
    >
      <SearchContent
        {...props}
        reconnect={reconnect}
        run={(action, { ownsFocus = true, skipExitAnimation = false } = {}) => {
          if (pendingAction.current) return;
          ranAction.current = ownsFocus;
          pendingAction.current = action;
          // Release the focus trap and backdrop without waiting for an exit animation.
          setSkipExitAnimation(!compact && skipExitAnimation);
          props.onOpenChange(false);
        }}
      />
    </CommandDialog>
  );
}

/** Mounted with the dialog: queries and filters never leak into the next search. */
function SearchContent({
  run,
  reconnect,
  ...props
}: WorkspaceSearchProps & {
  run(action: () => void, options?: ActionOptions): void;
  /** Whether to say that the results open once reconnected. */
  reconnect: boolean;
}) {
  const compact = useContext(CompactLayoutContext);
  const connection = useContext(TerminalConnectionContext);
  const supportsWebhooks =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes(WEBHOOK_TRIGGERS_CAPABILITY);
  const commands = useCommands();
  const homePath = useHomePath();
  const agents = useAgents();
  const openAgent = useContext(AgentStartedContext);
  // A quick workspace save (a split or a resize just before the search opened) neither dims the
  // results nor says to reconnect (see `steady-save.ts`); they still cannot be opened until it ends.
  const steadyInSave = useSteadyInSave();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SearchCategory>("all");
  const searchLabel = compact
    ? "Search projects and tabs"
    : {
        all: "Search projects, tabs, and commands",
        workspaces: "Search projects",
        tabs: "Search tabs",
        commands: "Search commands",
      }[category];
  const [limit, setLimit] = useState(30);
  const input = useRef<HTMLInputElement>(null);
  const fleet = useFleet();
  const entries = useMemo(
    () =>
      fleet && fleet.sources.length > 1
        ? fleet.sources.flatMap((source) =>
            workspaceEntries(source.connection.workspace?.projects ?? [], source.agents).map(
              (entry) => ({
                ...entry,
                source,
                id: resourceKey(source.host.machineId, entry.id),
                keywords: entry.keywords + " " + source.host.label,
              }),
            ),
          )
        : workspaceEntries(props.projects, agents).map((entry) => ({
            ...entry,
            source: undefined as Source | undefined,
          })),
    [props.projects, agents, fleet],
  );
  // Same-name projects should be distinguishable before you hover or press Enter.
  const duplicateProjects = useMemo(() => {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const entry of entries) {
      if (entry.kind !== "workspace") continue;
      if (seen.has(entry.title)) duplicates.add(entry.title);
      seen.add(entry.title);
    }
    return duplicates;
  }, [entries]);
  const results = useMemo(
    () => searchEntries(entries, query, category, props.activeProjectId),
    [entries, query, category, props.activeProjectId],
  );
  const actions: Action[] = [
    {
      id: "settings:machines",
      title: "Go to Machines",
      keywords: "manage computers cloud settings",
      run: () => run(props.onManageMachines),
    },
    ...commands.items
      .filter(
        (item) => item.id !== "search" && item.enabled && (!compact || isCompactCommand(item.id)),
      )
      .map((item): Action => ({
        id: `command:${item.id}`,
        title: item.label,
        keywords: "action command",
        ...(!compact ? { shortcut: item.id } : {}),
        run: () => {
          // Closing a mobile search above the sidebar unregisters workspace commands.
          // Capture the enabled handler before closing, then open its destination next frame.
          const action = commands.getAction(item.id);
          if (action) run(action);
        },
      })),
    ...ALL_NAV.filter(
      (item) =>
        item.view !== "settings" &&
        !item.comingSoon &&
        (item.view !== "webhooks" || supportsWebhooks),
    ).map((item): Action => ({
      id: `navigate:${item.view}`,
      title: `Go to ${item.label}`,
      keywords: "navigate page",
      run: () => run(() => props.onNavigate(item.view)),
    })),
    ...(!compact
      ? [
          {
            id: "setup",
            title: "Set up Concors",
            keywords: "onboarding welcome setup tour help getting started machine agents",
            run: () => run(startSetup, { ownsFocus: false }),
          },
        ]
      : []),
    ...(props.canReconnect
      ? [
          {
            id: "reconnect",
            title: "Reconnect to machine",
            keywords: "daemon connection retry",
            run: () => run(props.onReconnect, { ownsFocus: false }),
          },
        ]
      : []),
    {
      id: "sign-out",
      title: "Sign out",
      keywords: "account logout",
      run: () => run(props.onSignOut),
    },
    ...(
      [
        { theme: "light", label: "Light" },
        { theme: "dark", label: "Dark" },
        { theme: "system", label: "System" },
      ] as const
    ).map((item): Action => ({
      id: `theme:${item.theme}`,
      title: `${item.label} theme`,
      keywords: "appearance theme",
      run: () => run(() => props.onSetTheme(item.theme), { ownsFocus: false }),
    })),
  ];
  const matches =
    category === "commands" || (category === "all" && query.trim())
      ? actions
          .map((action) => ({
            action,
            score: matchScore(query, action.title, "", action.keywords),
          }))
          .filter(({ score }) => score > 0)
          .sort((a, b) => b.score - a.score)
          .map(({ action }) => action)
      : [];
  return (
    <Command
      shouldFilter={false}
      loop
      // The phone's sheet has one height; the desktop's palette is as tall as its results.
      data-content-panel={compact ? "body" : undefined}
    >
      <CommandInput
        ref={input}
        maxLength={200}
        aria-label={searchLabel}
        placeholder={`${searchLabel}…`}
        value={query}
        onValueChange={(value) => {
          setQuery(value);
          setLimit(30);
        }}
      />
      <div
        role="group"
        aria-label="Search categories"
        className="mb-2 flex shrink-0 gap-1 overflow-x-auto"
      >
        {CATEGORIES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={category === item.id}
            className="min-h-9 shrink-0 rounded-lg px-3 text-sm text-muted-foreground hover:bg-muted/70 focus-visible:outline-1 focus-visible:outline-primary aria-pressed:bg-muted aria-pressed:font-medium aria-pressed:text-foreground"
            onClick={() => {
              setCategory(item.id);
              setLimit(30);
              input.current?.focus();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <CommandList aria-label="Search results">
        {results.length > 0 && (
          <CommandGroup
            heading={
              category === "workspaces"
                ? "Projects"
                : category === "tabs"
                  ? "Agents and terminals"
                  : "Projects and tabs"
            }
          >
            {results.slice(0, limit).map((entry) => (
              <SidebarTooltip
                key={entry.id}
                place="menu"
                content={entry.kind === "workspace" ? homePath(entry.detail) : undefined}
              >
                {/* cmdk replaces an item's onPointerMove, which a tooltip trigger needs. */}
                <div role="presentation">
                  <CommandItem
                    value={entry.id}
                    data-search-result={entry.kind}
                    data-search-project-id={entry.projectId}
                    data-search-pane-id={entry.target?.paneId}
                    {...steadyInSave}
                    disabled={
                      !entry.source?.indexed && !(entry.source?.canEdit ?? props.canSelectProject)
                    }
                    onSelect={() =>
                      run(
                        () =>
                          entry.source && fleet
                            ? fleet.visit(
                                entry.source.host,
                                entry.target
                                  ? { kind: "pane", pane: entry.target }
                                  : entry.kind === "closed-chat" && entry.agent
                                    ? { kind: "agent", id: entry.agent.id }
                                    : { kind: "project", id: entry.projectId },
                              )
                            : entry.target
                              ? props.onSelectPane(entry.target)
                              : entry.kind === "closed-chat" && entry.agent && openAgent
                                ? openAgent(entry.agent.id)
                                : props.onSelectProject(entry.projectId),
                        { skipExitAnimation: entry.kind === "workspace" },
                      )
                    }
                    className="flex-nowrap gap-3"
                  >
                    {entry.kind === "workspace" ? (
                      <Folder aria-hidden="true" />
                    ) : entry.agent ? (
                      <ProviderIcon provider={entry.agent.provider} />
                    ) : entry.profile ? (
                      <PaneProfileIcon profile={entry.profile} />
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {entry.title}
                        {entry.source && (
                          <span className="ml-ds-2 text-xs font-normal text-fg-secondary">
                            {entry.source.host.label}
                          </span>
                        )}
                      </span>
                      {(compact ||
                        entry.kind !== "workspace" ||
                        duplicateProjects.has(entry.title)) &&
                        entry.detail !== entry.title && (
                          <span
                            className="block truncate text-xs text-muted-foreground"
                            style={
                              entry.kind === "workspace"
                                ? { direction: "rtl", textAlign: "left" }
                                : undefined
                            }
                          >
                            <bdi dir="ltr">
                              {entry.kind === "workspace" && !compact
                                ? homePath(entry.detail)
                                : entry.detail}
                            </bdi>
                          </span>
                        )}
                    </span>
                    {entry.kind === "closed-chat" && (
                      <span className="shrink-0 text-xs text-muted-foreground">Closed chat</span>
                    )}
                  </CommandItem>
                </div>
              </SidebarTooltip>
            ))}
            {results.length > limit && (
              <CommandItem value="show-more" onSelect={() => setLimit((value) => value + 30)}>
                Show more results ({results.length - limit} remaining)
              </CommandItem>
            )}
          </CommandGroup>
        )}
        {matches.length > 0 && (
          <CommandGroup heading="Commands">
            {matches.map((action) => (
              <CommandItem key={action.id} value={action.id} onSelect={action.run}>
                {action.title}
                {action.shortcut && (
                  <CommandShortcut className="flex">
                    <BoundShortcutKeys id={action.shortcut} />
                  </CommandShortcut>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!results.length && !matches.length && (
          <EmptyState
            raised
            role="status"
            icon={<Search />}
            title={
              !props.projects.length && !props.canSelectProject
                ? "No machine connected"
                : query.trim()
                  ? "No results"
                  : category === "tabs"
                    ? "No tabs yet"
                    : "No projects yet"
            }
            description={
              !props.projects.length && !props.canSelectProject
                ? "Connect a machine to search its projects and tabs."
                : undefined
            }
          />
        )}
      </CommandList>
      {reconnect && (
        <p className="shrink-0 px-2 pt-3 text-xs text-muted-foreground">
          Reconnect to open project results.
        </p>
      )}
    </Command>
  );
}
