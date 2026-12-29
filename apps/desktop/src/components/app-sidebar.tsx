import { EmptyState } from "@/components/ui/empty-state";
import { useMachineRows } from "./machine-rows";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { MachineIcon } from "@/machines/machine-icon";
import { TeamConversations, TeamNav } from "@/team/sidebar";
import { PullRequestsNav } from "@/pull-requests/nav";
import { NewWorkspaceMenu } from "@/workspace/new-workspace-menu";
import { recentlyClosed } from "@/workspace/closed-workspaces";
import { WorkspaceTree } from "@/workspace/workspace-tree";
import { useRef, useState, type ReactNode } from "react";
import { setWorkspaceExpanded, useCollapsedWorkspaces } from "@/workspace/collapsed-workspaces";
import { SidebarItem } from "./ui/sidebar-item";
import { Bot, ChevronRight, Plus, FolderOpen, GitBranch } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { Collapse } from "./ui/collapse";
import { SidebarSection } from "./sidebar-section";
import { SearchButton } from "@/components/search-button";
import { ChatLimitBanner } from "@/agents/chat-limit";
import { useChatActions } from "@/agents/chat-actions";
import { useAgents } from "@/agents/context";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { cn } from "cn";
import { useWindowChrome } from "@/window/context";
import {
  nextWorkspaceTabName,
  type WorkspaceSnapshot,
  type WorkspaceOperation,
} from "@concors/protocol";
import type { View } from "@/navigation";
import { type SignedInAuth } from "@/auth/auth-state";
import { AccountMenu } from "@/components/account-menu";
import { MobileAppCard } from "@/components/mobile-app";
import { GuestSignInCard } from "@/auth/guest-sign-in-card";
import { SidebarList } from "@/components/ui/sidebar-card";
import { SidebarNotice } from "@/notifications/provider";
import { UpdateBadge } from "@/update/update-badge";
import { WorkspaceSwitcher } from "@/team/workspace-switcher";

import { settings, pullRequests } from "@/startup/desktop-chunks";

interface AppSidebarProps {
  onManageBots?: (() => void) | undefined;
  hostScope: string;
  collapsed: boolean;
  onCollapse: () => void;
  view: View;
  onOpenSettings: () => void;
  /** Opens the Pull requests page, for one workspace or one of its repositories when given. */
  onOpenPullRequests: (projectId?: string, repository?: string) => void;
  onOpenSearch: () => void;
  onOpenResources: () => void;
  workspace: WorkspaceSnapshot | null;
  onAddProject: () => void;
  canEdit: boolean;
  onOpenFolder: (mode: "open" | "clone", trigger?: HTMLElement | null) => void;
  onViewCloud: (machineId?: string) => void;
  auth: SignedInAuth | null;
  /** Using this computer without an account; a session that could not be checked is not one. */
  guest: boolean;
  /** The workspace is loaded, so Set up Concors has something to work on. */
  canSetup: boolean;
  whatsNew: React.ComponentProps<typeof AccountMenu>["whatsNew"];
  onSignIn: () => void;
  onSignOut: () => void;
  execute: (operation: WorkspaceOperation) => Promise<void>;
  /** Like `execute`, but a failure is shown in the window's error banner. */
  onCommand: (operation: WorkspaceOperation) => void;
}

export function AppSidebar(props: AppSidebarProps) {
  const fleet = useFleet();
  const rows = useMachineRows(props.hostScope, fleet?.sources ?? [], props.view === "resources");
  const multiple = rows.sources.length > 1;
  const folded = useCollapsedWorkspaces();
  // Machine preferences live alongside project expansion, scoped to the signed-in account.
  const foldKey = (id: string) => JSON.stringify(["machine", props.auth?.user.id, id]);
  const collapsed = (id: string) => multiple && folded.has(foldKey(id));
  const fold = (id: string, value: boolean) => setWorkspaceExpanded(foldKey(id), !value);
  const windowChrome = useWindowChrome();
  const trafficLights = windowChrome.inset && !windowChrome.fullscreen;
  const switcher = (
    <WorkspaceSwitcher machines={props.onViewCloud} resources={props.onOpenResources} />
  );
  const search = <SearchButton onOpenSearch={props.onOpenSearch} />;
  const toggle = <SidebarToggle collapsed={false} onToggle={props.onCollapse} className="p-1.5" />;
  const footer = useRef<HTMLDivElement>(null);

  return (
    // Collapsed, the sidebar keeps its layout and is clipped to nothing, so it slides away whole;
    // inert keeps its hidden controls out of focus and the accessibility tree.
    <div className="sidebar-shell" data-collapsed={props.collapsed} inert={props.collapsed}>
      <nav
        id="app-sidebar"
        aria-label="Primary"
        className="flex h-full w-(--sidebar-width) flex-col bg-sidebar text-ui text-sidebar-foreground"
      >
        {windowChrome.inset ? (
          <>
            <div
              data-tauri-drag-region
              className={cn(
                "box-content flex h-11 shrink-0 items-center gap-0.5 pt-2",
                trafficLights ? "pl-(--traffic-lights-width)" : "pl-2",
              )}
            >
              {toggle}
              {search}
            </div>
            <div className="mx-2 flex h-9 shrink-0 items-center">{switcher}</div>
          </>
        ) : (
          <div className="m-2 flex h-11 shrink-0 items-center gap-1">
            {switcher}
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              {search}
              {toggle}
            </div>
          </div>
        )}
        <SidebarList
          className="space-y-4 pt-3"
          cards={
            <>
              <SidebarChatLimit workspace={props.workspace} execute={props.execute} />
              <SidebarNotice />
              {props.guest && (
                <GuestSignInCard
                  onSignIn={props.onSignIn}
                  onDismissed={() => footer.current?.querySelector("button")?.focus()}
                />
              )}
              <MobileAppCard onDismissed={() => footer.current?.querySelector("button")?.focus()} />
            </>
          }
        >
          {/* The team's layer first, as the agreed layout has it, then this person's workspaces. */}
          <div className="space-y-0.5">
            <TeamNav section="tasks" active={props.view === "teams"} />
            <PullRequestsNav
              workspace={props.workspace}
              selected={props.view === "pull-requests"}
              compact={false}
              onClick={() => props.onOpenPullRequests()}
              onIntent={pullRequests.preload}
            />
            <TeamNav section="artifacts" active={props.view === "teams"} />
          </div>
          <TeamConversations active={props.view === "teams"} />
          <>
            <div>
              <SidebarSection
                title="Projects"
                compact={false}
                action={
                  multiple && fleet ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label="Open project menu"
                        title="Add project"
                        className="flex size-(--ds-size-control) shrink-0 items-center justify-center rounded-ds-sm text-fg-secondary outline-none hover:bg-fill-hover hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus aria-expanded:bg-fill-active"
                      >
                        <Plus className="size-ds-icon-sm" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-48">
                        <DropdownMenuLabel>Choose a machine</DropdownMenuLabel>
                        {rows.sources.map(({ host, icon, canEdit, connection }) => {
                          const recent = recentlyClosed(connection.workspace);
                          const visit = (kind: "new" | "open" | "clone") => {
                            fold(host.machineId, false);
                            fleet.visit(host, { kind });
                          };
                          return (
                            <DropdownMenuSub key={host.machineId}>
                              <DropdownMenuSubTrigger disabled={!canEdit}>
                                <MachineIcon
                                  local={host.machineId === "local"}
                                  icon={icon}
                                  className="size-ds-icon-sm"
                                />
                                {host.label}
                              </DropdownMenuSubTrigger>
                              <DropdownMenuSubContent>
                                <DropdownMenuItem onSelect={() => visit("new")}>
                                  <Plus />
                                  New project
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => visit("open")}>
                                  <FolderOpen />
                                  Open folder
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => visit("clone")}>
                                  <GitBranch />
                                  Clone repository
                                </DropdownMenuItem>
                                {!!recent.length && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuLabel>Recently closed</DropdownMenuLabel>
                                  </>
                                )}
                                {recent.map((p) => (
                                  <DropdownMenuItem
                                    key={p.id}
                                    onSelect={() => {
                                      fold(host.machineId, false);
                                      void connection
                                        .execute({ kind: "project.reopen", projectId: p.id })
                                        .catch(fleet.report);
                                    }}
                                  >
                                    {p.name}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuSubContent>
                            </DropdownMenuSub>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <NewWorkspaceMenu
                      rail={false}
                      disabled={!props.canEdit}
                      onNew={props.onAddProject}
                      onOpen={props.onOpenFolder}
                      closed={recentlyClosed(props.workspace)}
                      onReopen={(projectId) =>
                        props.onCommand({ kind: "project.reopen", projectId })
                      }
                    />
                  )
                }
              >
                {fleet &&
                  rows.groups.map((source) => {
                    const { host, connection, canEdit } = source;
                    const here = host.machineId === fleet.focused;
                    const workspace = here ? props.workspace : connection.workspace;
                    const execute = here ? props.execute : connection.execute;
                    const command = here
                      ? props.onCommand
                      : (operation: WorkspaceOperation) =>
                          void execute(operation).catch(fleet.report);
                    return (
                      <MachineScope source={source} key={host.machineId}>
                        <section
                          aria-label={host.label}
                          {...rows.dropTarget(host.machineId)}
                          className={cn(
                            "rounded-(--ds-sidebar-row-radius)",
                            multiple && "pb-ds-2",
                            rows.over === host.machineId && "ring-1 ring-focus",
                          )}
                        >
                          {multiple && (
                            <div className="group/host flex h-(--ds-sidebar-row-height) items-center rounded-(--ds-sidebar-row-radius) pl-[6px] text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) hover:bg-sidebar-row-hover">
                              <button
                                type="button"
                                aria-expanded={!collapsed(host.machineId)}
                                aria-label={
                                  (collapsed(host.machineId) ? "Expand " : "Collapse ") + host.label
                                }
                                className="group/fold grid size-ds-6 shrink-0 place-items-center rounded-ds-sm outline-none focus-visible:ring-1 focus-visible:ring-focus"
                                onClick={() => fold(host.machineId, !collapsed(host.machineId))}
                              >
                                <MachineIcon
                                  local={host.machineId === "local"}
                                  icon={source.icon}
                                  className="size-ds-icon-xs [grid-area:1/1] group-hover/host:invisible group-focus-visible/fold:invisible [@media(hover:none)]:invisible"
                                />
                                <ChevronRight
                                  aria-hidden="true"
                                  className={cn(
                                    "invisible size-ds-icon-xs transition-transform duration-(--ds-motion-duration-quick) ease-ds-move [grid-area:1/1] group-hover/host:visible group-focus-visible/fold:visible motion-reduce:transition-none [@media(hover:none)]:visible",
                                    !collapsed(host.machineId) && "rotate-90",
                                  )}
                                />
                              </button>
                              <button
                                type="button"
                                {...rows.handle(host.machineId)}
                                className="flex h-full min-w-0 flex-1 cursor-grab items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) px-ds-1 text-xs outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus active:cursor-grabbing"
                                onClick={() => fleet.visit(host, { kind: "resources" })}
                                aria-label={host.label}
                                aria-description="Open resources. Drag or press Alt and the up or down arrow to reorder."
                              >
                                <span className="truncate">{host.label}</span>
                                {connection.link !== "connected" && (
                                  <span className="ml-auto shrink-0 pr-ds-1 text-fg-tertiary">
                                    {connection.failed ? "Offline" : "Connecting…"}
                                  </span>
                                )}
                              </button>
                            </div>
                          )}
                          <MachineFold open={!collapsed(host.machineId)}>
                            <WorkspaceTree
                              workspace={workspace}
                              canEdit={canEdit}
                              collapsed={false}
                              selection={
                                here && props.view === "projects"
                                  ? (workspace?.selection ?? null)
                                  : null
                              }
                              onSelectAgent={(id) => fleet.visit(host, { kind: "agent", id })}
                              onSelectTab={(id, tab) =>
                                fleet.visit(host, { kind: "project", id, tab })
                              }
                              onSelectProject={(id) => fleet.visit(host, { kind: "project", id })}
                              onOpenPullRequests={(projectId, repository) =>
                                fleet.visit(host, { kind: "pull-requests", projectId, repository })
                              }
                              execute={execute}
                              onCommand={command}
                              onCreateTab={(project, profile, terminalProfileId) => {
                                const tabId = crypto.randomUUID();
                                void execute({
                                  kind: "tab.create",
                                  projectId: project.id,
                                  expectedVersion: project.version,
                                  tabId,
                                  paneId: crypto.randomUUID(),
                                  name: nextWorkspaceTabName(project.tabs),
                                  profile,
                                  ...(terminalProfileId ? { terminalProfileId } : {}),
                                }).then(
                                  // Also leaves the page or machine that was on screen for it.
                                  () =>
                                    fleet.visit(host, {
                                      kind: "project",
                                      id: project.id,
                                      tab: tabId,
                                    }),
                                  fleet.report,
                                );
                              }}
                            />
                            {workspace?.projects.length === 0 && (
                              <EmptyState compact title="No projects yet" />
                            )}
                          </MachineFold>
                        </section>
                      </MachineScope>
                    );
                  })}
              </SidebarSection>
            </div>
          </>
        </SidebarList>
        {/* The dock loads after first paint. Keep this entry below the scroller so it
            cannot move Projects while someone is already using a machine submenu. */}
        {props.onManageBots && (
          <div className="shrink-0 px-2 pt-2">
            <SidebarItem
              icon={<Bot aria-hidden className="size-ds-icon-sm" />}
              label="Manage bots"
              className="text-fg-secondary"
              onClick={props.onManageBots}
            />
          </div>
        )}
        <div ref={footer} className="shrink-0 space-y-1 p-2">
          <UpdateBadge collapsed={false} />
          <AccountMenu
            collapsed={false}
            auth={props.auth}
            canSetup={props.canSetup}
            whatsNew={props.whatsNew}
            onSignOut={props.onSignOut}
            onSignIn={props.onSignIn}
            onOpenSettings={props.onOpenSettings}
            onSettingsIntent={settings.preload}
          />
        </div>
      </nav>
    </div>
  );
}

/** A machine's projects, which leave the page once they have folded shut. */
function MachineFold({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const [appear, setAppear] = useState(!open);
  if (open && !shown) setShown(true);
  if (!shown) return null;
  return (
    <Collapse
      open={open}
      appear={appear}
      onClosed={() => {
        setShown(false);
        setAppear(true);
      }}
    >
      {children}
    </Collapse>
  );
}

/** The near-limit card, apart from the sidebar so chat updates repaint only it. */
function SidebarChatLimit({ workspace, execute }: Pick<AppSidebarProps, "workspace" | "execute">) {
  const chats = useAgents();
  const actions = useChatActions(execute);
  return <ChatLimitBanner workspace={workspace} chats={chats} actions={actions} />;
}
