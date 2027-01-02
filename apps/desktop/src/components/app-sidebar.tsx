import { EmptyState } from "@/components/ui/empty-state";
import { useMachineRows } from "./machine-rows";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { MachineIcon } from "@/machines/machine-icon";
import { TeamConversations, TeamNav } from "@/team/sidebar";
import { SharedWithMe } from "@/team/shared-with-me";
import { PullRequestsNav } from "@/pull-requests/nav";
import { NewWorkspaceMenu } from "@/workspace/new-workspace-menu";
import { recentlyClosed } from "@/workspace/closed-workspaces";
import { WorkspaceTree } from "@/workspace/workspace-tree";
import { useState, type ReactNode } from "react";
import { setWorkspaceExpanded, useCollapsedWorkspaces } from "@/workspace/collapsed-workspaces";
import { ChevronRight, FolderOpen, GitBranch, LogIn, Plus, Settings } from "lucide-react";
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
import type { AddBotAction } from "@/team/bot-connect";
import { ExploreCard, ExploreConcors } from "./explore-concors";
import { SidebarTooltip } from "./sidebar-tooltip";
import { SidebarItem } from "./ui/sidebar-item";
import { SidebarList } from "@/components/ui/sidebar-card";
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
  addBot?: AddBotAction | null;
  auth: SignedInAuth | null;
  /** Using this computer without an account; a session that could not be checked is not one. */
  guest: boolean;
  signInDisabled?: boolean;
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
  const rows = useMachineRows(props.hostScope, fleet, props.view === "resources");
  const multiple = rows.sources.length + (fleet?.unavailable.length ?? 0) > 1;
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
                "box-content flex h-11 shrink-0 items-center justify-end gap-0.5 pt-2 pr-2",
                trafficLights ? "pl-(--traffic-lights-width)" : "pl-2",
              )}
            >
              {search}
              {toggle}
            </div>
            <div className="mx-2 mb-ds-3 flex shrink-0 items-center">{switcher}</div>
          </>
        ) : (
          <div className="mx-2 mt-2 mb-ds-3 flex h-11 shrink-0 items-center gap-1">
            {switcher}
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              {search}
              {toggle}
            </div>
          </div>
        )}
        <SidebarList
          className="space-y-4"
          cards={
            <>
              <SidebarChatLimit
                hostScope={props.hostScope}
                workspace={props.workspace}
                execute={props.execute}
              />
              <SidebarNotice />
              {(props.guest || props.auth) && (
                <ExploreCard
                  addBot={props.addBot ?? null}
                  onMachines={props.onViewCloud}
                  whatsNew={props.guest ? props.whatsNew : undefined}
                />
              )}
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
                action={
                  rows.sources.length > 1 && fleet ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label="Open project menu"
                        title="Add project"
                        className="mr-ds-1 flex size-(--ds-size-control-sm) shrink-0 items-center justify-center rounded-ds-sm text-fg-secondary outline-none hover:bg-fill-hover hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus aria-expanded:bg-fill-active"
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
                                        .catch((reason: unknown) => fleet.report(reason, host));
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
                  rows.groups.map((row) => {
                    if (!("source" in row)) {
                      return (
                        <SidebarItem
                          key={row.id}
                          icon={<MachineIcon icon={row.icon} className="size-ds-icon-md" />}
                          label={<span className="ds-sidebar-name">{row.label}</span>}
                          trailing={
                            <span className="shrink-0 ds-sidebar-meta text-fg-secondary">
                              {row.status}
                            </span>
                          }
                          className="mb-ds-2 gap-ds-3 last:mb-0"
                          onClick={() => props.onViewCloud(row.id)}
                        />
                      );
                    }
                    const { source } = row;
                    const { host, connection, canEdit } = source;
                    const here = host.machineId === fleet.focused;
                    const workspace = here ? props.workspace : connection.workspace;
                    const execute = here ? props.execute : connection.execute;
                    const command = here
                      ? props.onCommand
                      : (operation: WorkspaceOperation) =>
                          void execute(operation).catch((reason: unknown) =>
                            fleet.report(reason, host),
                          );
                    return (
                      <MachineScope source={source} key={host.machineId}>
                        <section
                          aria-label={host.label}
                          {...rows.dropTarget(host.machineId)}
                          className={cn(
                            "group/machine rounded-(--ds-sidebar-row-radius)",
                            multiple && "mb-0.5 last:mb-0",
                            rows.over === host.machineId && "ring-1 ring-focus",
                          )}
                        >
                          {multiple && (
                            <div className="group/host flex h-(--ds-sidebar-row-height) items-center rounded-(--ds-sidebar-row-radius) pl-ds-1 text-sidebar-foreground transition-colors duration-(--ds-motion-duration-fast) hover:bg-sidebar-row-hover">
                              <button
                                type="button"
                                aria-expanded={!collapsed(host.machineId)}
                                aria-label={
                                  (collapsed(host.machineId) ? "Expand " : "Collapse ") + host.label
                                }
                                className="group/fold grid size-ds-6 shrink-0 place-items-center rounded-ds-sm text-fg-secondary outline-none focus-visible:ring-1 focus-visible:ring-focus"
                                onClick={() => fold(host.machineId, !collapsed(host.machineId))}
                              >
                                <MachineIcon
                                  local={host.machineId === "local"}
                                  icon={source.icon}
                                  className="size-ds-icon-md [grid-area:1/1] group-hover/host:invisible group-focus-visible/fold:invisible [@media(hover:none)]:invisible"
                                />
                                <ChevronRight
                                  aria-hidden="true"
                                  className={cn(
                                    "invisible size-ds-icon-md transition-transform duration-(--ds-motion-duration-quick) ease-ds-move [grid-area:1/1] group-hover/host:visible group-focus-visible/fold:visible motion-reduce:transition-none [@media(hover:none)]:visible",
                                    !collapsed(host.machineId) && "rotate-90",
                                  )}
                                />
                              </button>
                              <button
                                type="button"
                                {...rows.handle(host.machineId)}
                                className="flex h-full min-w-0 flex-1 cursor-grab items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) px-ds-2 ds-sidebar-name outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus active:cursor-grabbing"
                                onClick={() => fleet.visit(host, { kind: "resources" })}
                                aria-label={host.label}
                                aria-description="Open resources. Drag or press Alt and the up or down arrow to reorder."
                              >
                                <span className="truncate">{host.label}</span>
                                {connection.link !== "connected" && (
                                  <span className="ml-auto shrink-0 ds-sidebar-meta text-fg-tertiary">
                                    {connection.link === "reconnecting"
                                      ? "Reconnecting…"
                                      : connection.failed
                                        ? "Offline"
                                        : "Connecting…"}
                                  </span>
                                )}
                              </button>
                            </div>
                          )}
                          <MachineFold open={!collapsed(host.machineId)}>
                            {/* The gap after a machine belongs to its open project list, so folded and
                                empty machines sit as close as any two rows. */}
                            <div
                              className={cn(
                                multiple && "pl-ds-4",
                                multiple &&
                                  workspace?.projects.length &&
                                  "pb-ds-2 group-last/machine:pb-0",
                              )}
                            >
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
                                  fleet.visit(host, {
                                    kind: "pull-requests",
                                    projectId,
                                    repository,
                                  })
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
                                    (reason: unknown) => fleet.report(reason, host),
                                  );
                                }}
                              />
                              {workspace?.projects.length === 0 && (
                                <EmptyState compact title="No projects yet" />
                              )}
                            </div>
                          </MachineFold>
                        </section>
                      </MachineScope>
                    );
                  })}
                <SharedWithMe />
              </SidebarSection>
            </div>
          </>
        </SidebarList>
        <div className="shrink-0 space-y-0.5 p-2">
          <UpdateBadge collapsed={false} />
          {(props.guest || props.auth) && (
            <ExploreConcors
              canSetup={props.canSetup}
              guest={props.guest ? { whatsNew: props.whatsNew } : undefined}
              addBot={props.addBot ?? null}
              onMachines={props.onViewCloud}
            />
          )}
          {props.guest ? (
            <>
              <SidebarTooltip content="Settings" shortcut="settings" place="above">
                <SidebarItem
                  icon={<Settings aria-hidden className="size-ds-icon-sm" />}
                  label="Settings"
                  onPointerEnter={settings.preload}
                  onFocus={settings.preload}
                  onClick={props.onOpenSettings}
                />
              </SidebarTooltip>
              {!props.signInDisabled && (
                <SidebarItem
                  icon={<LogIn aria-hidden className="size-ds-icon-sm" />}
                  label="Sign in"
                  onClick={props.onSignIn}
                />
              )}
            </>
          ) : (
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
          )}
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
function SidebarChatLimit({
  hostScope,
  workspace,
  execute,
}: Pick<AppSidebarProps, "hostScope" | "workspace" | "execute">) {
  const chats = useAgents();
  const actions = useChatActions(execute);
  const scope = JSON.stringify([hostScope, workspace?.machineId]);
  return (
    <ChatLimitBanner
      key={scope}
      scope={scope}
      workspace={workspace}
      chats={chats}
      actions={actions}
    />
  );
}
