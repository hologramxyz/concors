import { useMachineRows } from "./machine-rows";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { MachineIcon } from "@/machines/machine-icon";
import { TeamConversations, TeamNav } from "@/team/sidebar";
import { PullRequestsNav } from "@/pull-requests/nav";
import { NewWorkspaceMenu } from "@/workspace/new-workspace-menu";
import { recentlyClosed } from "@/workspace/closed-workspaces";
import { WorkspaceTree } from "@/workspace/workspace-tree";
import { useRef } from "react";
import { setWorkspaceExpanded, useCollapsedWorkspaces } from "@/workspace/collapsed-workspaces";
import { ChevronRight, Plus, FolderOpen, GitBranch } from "lucide-react";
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
import { SidebarEmpty, SidebarSection } from "./sidebar-section";
import { SearchButton } from "@/components/search-button";
import { ChatLimitBanner } from "@/agents/chat-limit";
import { useChatActions } from "@/agents/chat-actions";
import { useAgents } from "@/agents/context";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { cn } from "cn";
import { useWindowChrome } from "@/window/context";
import type { WorkspaceSnapshot, WorkspaceOperation } from "@concors/protocol";
import type { View } from "@/navigation";
import { type SignedInAuth } from "@/auth/auth-state";
import { AccountMenu } from "@/components/account-menu";
import { MobileAppCard } from "@/components/mobile-app";
import { GuestSignInCard } from "@/auth/guest-sign-in-card";
import { SidebarNotice } from "@/notifications/provider";
import { UpdateBadge } from "@/update/update-badge";
import { WorkspaceSwitcher } from "@/team/workspace-switcher";

import { settings, pullRequests } from "@/startup/desktop-chunks";

interface AppSidebarProps {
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
  const rows = useMachineRows(props.hostScope, fleet?.sources ?? []);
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
        <div className={cn("min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-2 py-3")}>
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
                        className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent"
                      >
                        <Plus className="size-4" />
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
                                  className="size-4"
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
                  rows.sources.map((source) => {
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
                            "mb-1 rounded-md",
                            rows.over === host.machineId && "ring-1 ring-primary",
                          )}
                        >
                          {multiple && (
                            <div className="group/host flex items-center px-1 pt-1">
                              <button
                                type="button"
                                aria-expanded={!collapsed(host.machineId)}
                                aria-label={
                                  (collapsed(host.machineId) ? "Expand " : "Collapse ") + host.label
                                }
                                className="group/fold grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-sidebar-accent"
                                onClick={() => fold(host.machineId, !collapsed(host.machineId))}
                              >
                                <MachineIcon
                                  local={host.machineId === "local"}
                                  icon={source.icon}
                                  className="size-3.5 [grid-area:1/1] group-hover/host:invisible group-focus-visible/fold:invisible [@media(hover:none)]:invisible"
                                />
                                <ChevronRight
                                  aria-hidden="true"
                                  className={cn(
                                    "invisible size-3.5 transition-transform [grid-area:1/1] group-hover/host:visible group-focus-visible/fold:visible [@media(hover:none)]:visible",
                                    !collapsed(host.machineId) && "rotate-90",
                                  )}
                                />
                              </button>
                              <button
                                type="button"
                                {...rows.handle(host.machineId)}
                                className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 rounded-md px-1 py-1 text-xs text-muted-foreground hover:bg-sidebar-accent active:cursor-grabbing"
                                onClick={() => fleet.visit(host, { kind: "resources" })}
                                aria-label={host.label}
                                aria-description="Open resources. Drag or press Alt and the up or down arrow to reorder."
                              >
                                <span className="truncate">{host.label}</span>
                                {connection.link !== "connected" && (
                                  <span className="text-[10px]">
                                    {connection.failed ? "Offline" : "Connecting…"}
                                  </span>
                                )}
                              </button>
                            </div>
                          )}
                          {!collapsed(host.machineId) && (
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
                            />
                          )}
                          {!collapsed(host.machineId) && workspace?.projects.length === 0 && (
                            <SidebarEmpty>No projects yet.</SidebarEmpty>
                          )}
                        </section>
                      </MachineScope>
                    );
                  })}
              </SidebarSection>
            </div>
          </>
        </div>
        <SidebarChatLimit workspace={props.workspace} execute={props.execute} />
        <SidebarNotice />
        {props.guest && (
          <GuestSignInCard
            onSignIn={props.onSignIn}
            onDismissed={() => footer.current?.querySelector("button")?.focus()}
          />
        )}
        <MobileAppCard onDismissed={() => footer.current?.querySelector("button")?.focus()} />
        <div ref={footer} className="space-y-1 p-2">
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

/** The near-limit line, apart from the sidebar so chat updates repaint only it. */
function SidebarChatLimit({ workspace, execute }: Pick<AppSidebarProps, "workspace" | "execute">) {
  const chats = useAgents();
  const actions = useChatActions(execute);
  return <ChatLimitBanner workspace={workspace} chats={chats} actions={actions} />;
}
