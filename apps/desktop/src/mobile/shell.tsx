import { OverviewNav } from "@/supervisor/nav";
import { SupervisorAskButton, SupervisorTitle } from "@/supervisor/supervisor-face";
import { OverviewPage } from "@/supervisor/overview-page";
import { SupervisorPage } from "@/supervisor/page";
import { SchedulesNav } from "@/schedules/nav";
import { SchedulesPage } from "@/schedules/page";
import { WebhooksNav } from "@/webhooks/nav";
import { WebhooksPage } from "@/webhooks/page";
import { PullRequestsNav } from "@/pull-requests/nav";
import { PullRequestsPage } from "@/pull-requests/page";
import { allPullRequests, type PullRequestsView } from "@/pull-requests/view";
import { ColorThemeProvider } from "@/theme/color-theme-provider";
import { machineAvailability } from "@concors/client-core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { ArrowLeft, FolderOpen, LoaderCircle, Menu, Search } from "lucide-react";
import type { DaemonConnection } from "@concors/daemon-client";
import type { MobileState, MobileTarget } from "@concors/client-core";
import type {
  PaneProfile,
  TerminalInfo,
  WorkspaceOperation,
  WorkspaceSnapshot,
} from "@concors/protocol";
import { ShortcutProvider } from "@/shortcuts/provider";
import { useCommand } from "@/shortcuts/context";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { TerminalProfilesContext } from "@/terminal/profiles-context";
import { BackgroundTerminalsContext } from "@/terminal/background-terminals";
import { useBackgroundTerminals } from "@/terminal/use-background-terminals";
import { DEFAULT_TERMINAL_PROFILES } from "@concors/protocol";
import { AgentsProvider } from "@/agents/state";
import { CompactLayoutContext, PaneVisibilityContext } from "@/components/compact-layout";
import { NotificationProvider } from "@/notifications/provider";
import { setNotificationPreferences } from "@/notifications/preferences";
import { MobileWorkspaceTree } from "./workspace-tree";
import { ChatMenuProvider } from "./chat-menu";
import { Chat, ChatPane } from "@/agents/chat";
import { AgentDraftScopeContext } from "@/agents/draft";
import { TerminalPane } from "@/terminal/terminal-pane";
import { ProjectSetupDialog } from "@/workspace/project-setup-dialog";
import { NewWorkspaceMenu } from "@/workspace/new-workspace-menu";
import { recentlyClosed } from "@/workspace/closed-workspaces";
import { useNewWorkspace } from "@/workspace/use-new-workspace";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { NewTabMenu } from "@/workspace/new-tab-menu";
import { NewBotProvider } from "@/bots/new-bot";
import { DirectMessagesProvider } from "@/direct-messages/context";
import { DirectMessagesSection } from "@/direct-messages/sidebar";
import { ConversationHeader, ConversationPage } from "@/direct-messages/conversation";
import { dmTeam, useDmSnapshot } from "@/direct-messages/use-direct-messages";
import type { OpenDmCard } from "@/direct-messages/open-card";
import { ChannelsProvider } from "@/channels/context";
import { ChannelsSection } from "@/channels/sidebar";
import { ChannelHeaderActions, ChannelView } from "@/channels/channel-page";
import { BrowseChannels } from "@/channels/browse";
import { useChannel } from "@/channels/use-channels";
import { ResumeChatDialog } from "@/agents/resume-chat";
import { nextWorkspaceTabName } from "@concors/protocol";
import { WorkspaceSearch } from "@/search/workspace-search";
import { MobileAccountMenu } from "@/components/account-menu";
import { Button } from "@/components/ui/button";
import { embeddedConnection, getHostState, hostAction, subscribeHost } from "./bridge";
import { resolveMobileSelection, projectPanes } from "./selection";
import { useSidebarGesture } from "./sidebar-gesture";
import { SettingsDrawer } from "./settings-drawer";
import { MobileTabStrip } from "./tab-strip";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { MobileFiles, MobileFilesProvider } from "./files";
import { fileScope, useFiles } from "@/files/context";
import { ProjectFileLinks } from "@/files/provider";
import { preloadCodeEditor } from "@/files/editor-loader";
import { TabVisibility } from "@/workspace/tab-visibility";
import { MobileMachinePicker } from "./machine-picker";
import { MobileOrganizationPicker } from "./organization-picker";
import type { SettingsPage } from "@/settings/navigation";
import { NativeSurfaces } from "./native-surfaces";
import { NativeHeaderButton } from "./native-header-button";
import { MobileReviewChangesButton } from "./review-changes-button";
import { useHostCollapsedWorkspaces } from "./collapsed-workspaces";
import { FollowUpPreferencesContext } from "@/agents/follow-ups";
import { isMachineOwner, OWNER_ONLY_VIEWS, useConnectionAccess } from "@/team/access";
import { RemotePaneOnPhone, SharedMachinesList } from "@/team/shared-with-you";
import { ResourceStatus } from "@/host/resource-status";
import { ResourcesView } from "@/host/resources-view";
import { ArtifactsSidebar } from "@/host/artifacts-sidebar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

const subscribeState = (listener: () => void) =>
  subscribeHost((message) => {
    if (message.type === "state") listener();
  });
export function MobileApp() {
  const host = useSyncExternalStore(subscribeState, getHostState);
  useHostCollapsedWorkspaces(host?.preferences.collapsedWorkspaces ?? []);
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    for (const edge of ["top", "bottom", "left", "right"] as const) {
      if (host?.safeArea) style.setProperty(`--mobile-safe-${edge}`, `${host.safeArea[edge]}px`);
      else style.removeProperty(`--mobile-safe-${edge}`);
    }
  }, [host?.safeArea]);
  return host ? (
    <CompactLayoutContext value={true}>
      <FollowUpPreferencesContext
        value={{
          mode: host.preferences.followUps ?? "steer",
          save: (followUps) =>
            hostAction({
              kind: "preferences",
              preferences: { ...(getHostState()?.preferences ?? host.preferences), followUps },
            }),
        }}
      >
        <ShortcutProvider
          preferences={{
            overrides: host.preferences.shortcuts ?? {},
            save: (shortcuts) =>
              hostAction({
                kind: "preferences",
                preferences: { ...(getHostState()?.preferences ?? host.preferences), shortcuts },
              }),
          }}
        >
          <TooltipProvider>
            <NativeSurfaces key={host.scope} host={host}>
              <MobileWorkspace host={host} />
            </NativeSurfaces>
          </TooltipProvider>
        </ShortcutProvider>
      </FollowUpPreferencesContext>
    </CompactLayoutContext>
  ) : (
    <p role="status" className="p-6 text-sm">
      Opening your workspace…
    </p>
  );
}
function MobileWorkspace({ host }: { host: MobileState }) {
  const connection = useMemo(
    () => (host.connectionId ? embeddedConnection(host.connectionId) : null),
    [host.connectionId],
  );
  return (
    <TerminalConnectionContext value={connection}>
      <MobileFilesProvider direct={host.direct}>
        <MobileWorkspaceContent host={host} connection={connection} />
      </MobileFilesProvider>
    </TerminalConnectionContext>
  );
}
function MobileWorkspaceContent({
  host,
  connection,
}: {
  host: MobileState;
  connection: DaemonConnection | null;
}) {
  const files = useFiles();
  // Supervisor, schedules, webhooks and the machine's processes are its owner's alone.
  const owner = isMachineOwner(useConnectionAccess(connection));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** A full-height page over the workspace; Pull requests may show one workspace. */
  const [page, setPage] = useState<
    | { kind: "supervisor" }
    | { kind: "overview" }
    | { kind: "schedules" }
    | { kind: "webhooks" }
    | { kind: "pull-requests"; view: PullRequestsView }
    /** A conversation; with a chat one of its cards opened over it, which Back leaves. */
    | { kind: "messages"; id: string; chat?: OpenDmCard }
    /** A channel; its thread or a chat opened from it covers it, with Back. */
    | { kind: "channel"; id: string }
    | { kind: "browse-channels" }
    | null
  >(() =>
    host.target.conversationId
      ? { kind: "messages", id: host.target.conversationId }
      : host.target.channelId
        ? { kind: "channel", id: host.target.channelId }
        : host.target.view === "workspaces" ||
            host.target.projectId ||
            host.target.tabId ||
            host.target.paneId ||
            host.target.sessionId
          ? null
          : { kind: "overview" },
  );
  const [resourcesOpen, setResourcesOpen] = useState(false);
  // A teammate lands on the workspaces instead of a page only the machine's owner can use.
  if (
    !owner &&
    page &&
    (page.kind === "supervisor" ||
      (page.kind !== "messages" &&
        page.kind !== "channel" &&
        page.kind !== "browse-channels" &&
        OWNER_ONLY_VIEWS.has(page.kind)))
  )
    setPage({ kind: "overview" });
  if (!owner && resourcesOpen) setResourcesOpen(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("account");
  const [searchOpen, setSearchOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [addingProject, setAddingProject] = useState<"open" | "clone" | null>(null);
  // The sidebar's "+" sheet, which the header's workspace switcher also opens.
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const mutating = useRef(false);
  const [replica, setReplica] = useState<{
    machineId: string | null;
    workspace: WorkspaceSnapshot;
  } | null>(null);
  const [, refresh] = useState(0);
  const [local, setLocal] = useState<{ machineId: string | null; target: MobileTarget }>({
    machineId: host.machineId,
    target: host.target,
  });
  const memories = useRef(new Map<string, MobileTarget>());
  const onWorkspaceCreated = useCallback(
    (projectId: string) => {
      setLocal({ machineId: host.machineId, target: { projectId } });
      setSidebarOpen(false);
      setPage(null);
      setError(null);
    },
    [host.machineId],
  );
  const newWorkspace = useNewWorkspace(connection, onWorkspaceCreated);
  const [width, setWidth] = useState(() => Math.min(320, window.innerWidth * 0.84));
  const sidebar = useRef<HTMLElement>(null);
  const workspace = replica?.machineId === host.machineId ? replica.workspace : null;
  const ready = host.phase === "ready" && connection?.state.status === "ready" && !!workspace;
  const canEdit = !!ready && !pending;
  // As on desktop, a reconnect that settles within two seconds never flashes a notice.
  const [reconnectNotice, setReconnectNotice] = useState(false);
  const reconnecting = !!workspace && !ready;
  const connectionFailed =
    host.phase === "error" || host.phase === "paused" || (reconnecting && reconnectNotice);
  useEffect(() => {
    if (!reconnecting) return;
    const timer = setTimeout(() => setReconnectNotice(true), 2_000);
    return () => {
      clearTimeout(timer);
      setReconnectNotice(false);
    };
  }, [reconnecting]);
  const draftScope = useMemo(() => ({ machineId: host.machineId }), [host.machineId]);
  const openPullRequests = (projectId?: string, repository?: string) => {
    setPage({
      kind: "pull-requests",
      view: projectId
        ? { projectId, repository: repository ?? null, state: "open", pullRequest: null }
        : allPullRequests,
    });
    setSidebarOpen(false);
  };
  // Until something is picked on this machine, reopen the tab last opened on it.
  const picked =
    local.machineId === host.machineId &&
    !!(
      local.target.projectId ||
      local.target.tabId ||
      local.target.paneId ||
      local.target.sessionId
    );
  const selected = workspace
    ? resolveMobileSelection(workspace, picked ? local.target : (host.lastTarget ?? {}))
    : null;
  const { project, tab, pane } = selected ?? { project: null, tab: null, pane: null };
  const remembered = useRef<string | null>(null);
  useEffect(() => {
    if (!picked || local.target.sessionId || !host.machineId || !project || !tab || !pane) return;
    const key = `${host.machineId}:${project.id}:${tab.id}:${pane.id}`;
    if (remembered.current === key) return;
    remembered.current = key;
    void hostAction({
      kind: "remember-target",
      target: { machineId: host.machineId, projectId: project.id, tabId: tab.id, paneId: pane.id },
    }).catch(() => undefined);
  }, [picked, local.target.sessionId, host.machineId, project, tab, pane]);
  useEffect(() => {
    if (local.machineId !== host.machineId || !local.target.sessionId || !project || !tab || !pane)
      return;
    // Resolve a session deep link once, then keep the physical pane selected
    // when its provider/session binding changes on any connected client.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLocal({
      machineId: host.machineId,
      target: { projectId: project.id, tabId: tab.id, paneId: pane.id },
    });
  }, [local.machineId, local.target.sessionId, host.machineId, project, tab, pane]);
  const filesAvailable = !!(
    ready &&
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("project-files")
  );
  const scope =
    project && workspace ? fileScope(workspace.machineId, workspace.epoch, project.id) : "";
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const gesture = useSidebarGesture(sidebarOpen, setSidebarOpen, width, {
    direction: 1,
    enabled: !files.sidebar.open,
  });
  const filesGesture = useSidebarGesture(files.sidebar.open, files.sidebar.setOpen, viewportWidth, {
    direction: -1,
    enabled: !sidebarOpen,
    protectInputs: true,
  });
  useEffect(() => {
    const swipe = (event: Event) => {
      const right = (event as CustomEvent<string>).detail === "right";
      if (files.sidebar.open) {
        if (right) files.sidebar.setOpen(false);
      } else if (sidebarOpen) {
        if (!right) setSidebarOpen(false);
      } else if (right) setSidebarOpen(true);
      else files.sidebar.setOpen(true);
    };
    document.addEventListener("concors-native-swipe", swipe);
    return () => document.removeEventListener("concors-native-swipe", swipe);
  }, [files.sidebar, sidebarOpen]);
  useEffect(() => {
    const resize = () => {
      setWidth(Math.min(320, window.innerWidth * 0.84));
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    const dark =
      host.preferences.theme === "dark" || (host.preferences.theme === "system" && host.systemDark);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    document.documentElement.dataset["cornerStyle"] = host.preferences.corners;
    setNotificationPreferences({ sound: host.preferences.sound, desktop: false });
  }, [host.preferences, host.systemDark]);
  useEffect(() => {
    if (!connection) return;
    let current = true;
    const offWorkspace = connection.subscribeWorkspace((snapshot) => {
      if (current) setReplica({ machineId: host.machineId, workspace: snapshot });
    });
    const offState = connection.subscribe(() => {
      if (current) refresh((value) => value + 1);
    });
    void connection.connect().catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : "Could not open workspace");
    });
    return () => {
      current = false;
      offWorkspace();
      offState();
      connection.disconnect();
    };
  }, [connection, host.machineId]);
  const targetKey = JSON.stringify(host.target);
  const handledTarget = useRef<string | null>(null);
  useEffect(() => {
    if (handledTarget.current === targetKey) return;
    const target = JSON.parse(targetKey) as MobileTarget;
    // A push about a direct message or a channel: it, in its team, whatever machine is open.
    if (target.conversationId || target.channelId) {
      if (!host.me) return;
      handledTarget.current = targetKey;
      const team = dmTeam(host.organizations, host.me.session.activeOrganizationId);
      if (
        target.organizationId &&
        team?.id !== target.organizationId &&
        host.organizations.some((org) => org.id === target.organizationId && !org.isPersonal)
      )
        void hostAction({
          kind: "switch-organization",
          organizationId: target.organizationId,
        }).catch(() => undefined);
      // An external native notification/deep link is an imperative navigation event.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(
        target.channelId
          ? { kind: "channel", id: target.channelId }
          : { kind: "messages", id: target.conversationId ?? "" },
      );
      setSidebarOpen(false);
      return;
    }
    if (!target.machineId) return;
    if (host.direct ? !host.machineId : !host.machines.length) return;
    if (
      host.direct
        ? host.machineId !== target.machineId
        : !host.machines.some((machine) => machine.id === target.machineId)
    ) {
      setError(
        host.direct
          ? "This link belongs to a different desktop daemon."
          : "This session's machine is not available in your current organization.",
      );
      return;
    }
    handledTarget.current = targetKey;
    if (host.machineId !== target.machineId)
      void hostAction({ kind: "select-machine", machineId: target.machineId }).catch(
        (cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Could not open session"),
      );
    setLocal({ machineId: target.machineId, target });
    if (target.view === "supervisor") setPage({ kind: "supervisor" });
    else if (
      target.view === "workspaces" ||
      target.projectId ||
      target.tabId ||
      target.paneId ||
      target.sessionId
    )
      setPage(null);
  }, [targetKey, host.machines, host.machineId, host.direct, host.me, host.organizations]);
  // One available machine can connect automatically; choosing another always remains explicit.
  useEffect(() => {
    if (
      !host.machineId &&
      host.machines.length === 1 &&
      host.capabilities.remoteAccess &&
      !host.target.machineId
    ) {
      const machine = host.machines[0];
      if (machine && machineAvailability(machine) === "connectable")
        void hostAction({ kind: "select-machine", machineId: machine.id }).catch(() => undefined);
    }
  }, [host.machineId, host.machines, host.capabilities.remoteAccess, host.target.machineId]);
  useEffect(() => {
    if (!sidebarOpen) return;
    const prior = document.activeElement as HTMLElement | null;
    prior?.blur();
    sidebar.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        document.querySelector(
          '[role="dialog"]:not([aria-label="Workspace sidebar"]), [role="menu"], [role="listbox"]',
        )
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        setSidebarOpen(false);
      }
      if (event.key === "Tab") {
        const items = [
          ...(sidebar.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), select:not(:disabled), input:not(:disabled), [tabindex="0"]',
          ) ?? []),
        ].filter((item) => item.getClientRects().length);
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey
          ? index <= 0
            ? items.length - 1
            : index - 1
          : (index + 1) % items.length;
        event.preventDefault();
        items[next]?.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]'))
          document.getElementById("mobile-sidebar-toggle")?.focus({ preventScroll: true });
      });
    };
  }, [sidebarOpen]);
  const select = (target: MobileTarget) => {
    setPage(null);
    if (project && tab && pane)
      memories.current.set(`${host.machineId}:${project.id}`, {
        projectId: project.id,
        tabId: tab.id,
        paneId: pane.id,
      });
    setLocal({ machineId: host.machineId, target });
    setSidebarOpen(false);
    setError(null);
  };
  const selectProject = (projectId: string) =>
    select(
      memories.current.get(`${host.machineId}:${projectId}`) ??
        host.lastWorkspaceTargets?.[projectId] ?? { projectId },
    );
  const openConversation = useCallback((id: string) => {
    setPage({ kind: "messages", id });
    setSidebarOpen(false);
  }, []);
  const openChannel = useCallback((id: string) => {
    setPage({ kind: "channel", id });
    setSidebarOpen(false);
  }, []);
  const browseChannels = useCallback(() => {
    setPage({ kind: "browse-channels" });
    setSidebarOpen(false);
  }, []);
  const openAgent = useCallback(
    (sessionId: string) => {
      if (connection?.agents.some((a) => a.id === sessionId && a.supervisor)) {
        setPage({ kind: "supervisor" });
        setSidebarOpen(false);
        return;
      }
      const target =
        connection?.workspace && resolveMobileSelection(connection.workspace, { sessionId });
      if (!target?.pane || !target.tab) {
        if (connection)
          void connection
            .requestAgent({ kind: "open-session", sessionId }, crypto.randomUUID())
            .then((result) => {
              if (result.outcome.status === "error") throw new Error(result.outcome.message);
              setLocal({ machineId: host.machineId, target: { sessionId } });
              setPage(null);
              setSidebarOpen(false);
              setError(null);
            })
            .catch((cause: unknown) =>
              setError(cause instanceof Error ? cause.message : "Could not open agent"),
            );
        return;
      }
      setPage(null);
      setLocal({
        machineId: host.machineId,
        target: { projectId: target.project.id, tabId: target.tab.id, paneId: target.pane.id },
      });
      setSidebarOpen(false);
      setError(null);
    },
    [host.machineId, connection],
  );
  const execute = async (operation: WorkspaceOperation) => {
    // A selection shows at once and is not version-checked, so it never holds up the next action.
    const selecting = operation.kind === "selection.set";
    if (!connection?.workspace || !ready || (mutating.current && !selecting))
      throw new Error("Wait for the workspace to be ready");
    if (!selecting) {
      mutating.current = true;
      setPending(true);
    }
    try {
      const result = await connection.executeWorkspace({
        type: "workspace.command",
        commandId: crypto.randomUUID(),
        epoch: connection.workspace.epoch,
        operation,
      });
      if (result.outcome.status === "rejected") throw new Error(result.outcome.message);
    } finally {
      if (!selecting) {
        mutating.current = false;
        setPending(false);
      }
    }
  };
  // Desktop's actions for the terminals the sidebar lists as left running with their tab closed.
  // Reopening one shows the tab it comes back in.
  const background = useBackgroundTerminals(
    { transport: connection, workspace, execute: (operation) => execute(operation) },
    { onReopen: () => undefined, onError: setError },
  );
  const backgroundActions = {
    ...background.actions,
    reopen: (terminal: TerminalInfo) => {
      setPage(null);
      setLocal({ machineId: host.machineId, target: { sessionId: terminal.id } });
      setSidebarOpen(false);
      background.actions.reopen(terminal);
    },
  };
  const command = (operation: WorkspaceOperation) => {
    setError(null);
    void execute(operation).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : "Could not update workspace"),
    );
  };
  // The header's New tab sheet, for a workspace row's "New tab": that workspace is shown first, so
  // the sheet and the tab it creates are that workspace's, as they are from the tab strip's "+".
  const openNewTab = useRef<(() => void) | null>(null);
  const newTabIn = useRef<string | null>(null);
  useEffect(() => {
    const id = newTabIn.current;
    if (!id) return;
    // Once only: selecting the workspace (and closing the sidebar) rendered once already, so it
    // is shown by now or not at all.
    newTabIn.current = null;
    if (project?.id === id) openNewTab.current?.();
  });
  const createTab = (profile: PaneProfile, terminalProfileId?: string) => {
    if (!project) return;
    const tabId = crypto.randomUUID(),
      paneId = crypto.randomUUID();
    setError(null);
    void execute({
      kind: "tab.create",
      projectId: project.id,
      expectedVersion: project.version,
      tabId,
      paneId,
      name: nextWorkspaceTabName(project.tabs),
      profile,
      ...(terminalProfileId ? { terminalProfileId } : {}),
    })
      .then(() => select({ projectId: project.id, tabId, paneId }))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not create tab"),
      );
  };
  const runHost = (action: Parameters<typeof hostAction>[0]) => {
    setError(null);
    void hostAction(action).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : "Request failed"),
    );
  };
  const openSettings = (page: SettingsPage = host.direct ? "appearance" : "account") => {
    setSidebarOpen(false);
    setSettingsPage(page);
    setSettingsOpen(true);
  };
  const unobscured =
    !sidebarOpen &&
    !files.sidebar.open &&
    !settingsOpen &&
    !resourcesOpen &&
    !searchOpen &&
    !addingProject &&
    (!page || page.kind === "supervisor");
  const cycleTab = (delta: number) => {
    if (!project || !tab || !pane) return;
    const entries = projectPanes(project);
    const index = entries.findIndex((item) => item.tab.id === tab.id && item.pane.id === pane.id);
    const next = entries[(index + delta + entries.length) % entries.length];
    if (next) select({ projectId: project.id, tabId: next.tab.id, paneId: next.pane.id });
  };
  const commandsAvailable = (unobscured && !page) || searchOpen;
  useCommand("search", commandsAvailable, () => setSearchOpen((open) => !open));
  useCommand("settings", commandsAvailable, () => openSettings());
  useCommand("shortcuts", commandsAvailable, () => openSettings("shortcuts"));
  useCommand("new-project", commandsAvailable && canEdit && owner, newWorkspace.start);
  useCommand("resume-chat", commandsAvailable && canEdit && !!project, () => setResumeOpen(true));
  useCommand("previous-tab", commandsAvailable && !!tab, () => cycleTab(-1));
  useCommand("next-tab", commandsAvailable && !!tab, () => cycleTab(1));
  useCommand("focus-left", commandsAvailable && !!pane, () => cycleTab(-1));
  useCommand("focus-up", commandsAvailable && !!pane, () => cycleTab(-1));
  useCommand("focus-right", commandsAvailable && !!pane, () => cycleTab(1));
  useCommand("focus-down", commandsAvailable && !!pane, () => cycleTab(1));
  return (
    <ColorThemeProvider
      compact
      connection={connection}
      mode={
        host.preferences.theme === "dark" ||
        (host.preferences.theme === "system" && host.systemDark)
          ? "dark"
          : "light"
      }
      selection={host.preferences.colorTheme ?? { id: "concors" }}
      onSelect={(colorTheme) =>
        runHost({ kind: "preferences", preferences: { ...host.preferences, colorTheme } })
      }
    >
      <TerminalProfilesContext
        value={{
          profiles: workspace?.terminalProfiles ?? DEFAULT_TERMINAL_PROFILES,
          supported:
            connection?.state.status === "ready" &&
            !!connection.state.daemon.capabilities?.includes("terminal-profiles"),
        }}
      >
        <AgentDraftScopeContext value={draftScope}>
          <NotificationProvider
            connection={connection}
            onOpen={openAgent}
            inAppOnly
            sidebar={false}
          >
            <AgentsProvider connection={connection} onStarted={openAgent}>
              <NewBotProvider onOpen={openAgent}>
                <DirectMessagesProvider
                  account={
                    host.me && !host.direct
                      ? {
                          user: host.me.user,
                          organizations: host.organizations,
                          activeOrganizationId: host.me.session.activeOrganizationId,
                        }
                      : null
                  }
                  machineId={host.machineId}
                  alerts={false}
                  selectedId={page?.kind === "messages" ? page.id : null}
                  onSelect={openConversation}
                  onOpenCard={(card) => {
                    // A chat of the machine the phone is on opens over the conversation, and Back
                    // returns to it where it was. Another machine (one shared with you included)
                    // is picked first, as "Shared with you" does: the phone keeps one connection.
                    if (card.machineId === host.machineId) {
                      if (page?.kind === "messages") setPage({ ...page, chat: card });
                      else openAgent(card.sessionId);
                    } else if (host.machines.some((m) => m.id === card.machineId)) {
                      setLocal({
                        machineId: card.machineId,
                        target: { sessionId: card.sessionId },
                      });
                      setPage(null);
                      runHost({ kind: "select-machine", machineId: card.machineId });
                    } else setError("Switch to the machine this chat is on to open it.");
                  }}
                >
                  <ChannelsProvider
                    alerts={false}
                    selectedId={page?.kind === "channel" ? page.id : null}
                    onSelect={openChannel}
                    browsing={page?.kind === "browse-channels"}
                    onBrowse={browseChannels}
                  >
                    <ChatMenuProvider
                      canEdit={canEdit}
                      execute={execute}
                      isSelected={(id) => pane?.sessionId === id}
                      onReopenSelected={openAgent}
                    >
                      <div
                        className="mobile-shell"
                        data-sidebar-open={sidebarOpen}
                        data-files-open={files.sidebar.open}
                        onPointerDownCapture={(event) => {
                          gesture.handlers.onPointerDown(event);
                          filesGesture.handlers.onPointerDown(event);
                        }}
                        onPointerMoveCapture={(event) => {
                          gesture.handlers.onPointerMove(event);
                          filesGesture.handlers.onPointerMove(event);
                        }}
                        onPointerUpCapture={(event) => {
                          gesture.handlers.onPointerUp(event);
                          filesGesture.handlers.onPointerUp(event);
                        }}
                        onPointerCancelCapture={(event) => {
                          gesture.handlers.onPointerCancel(event);
                          filesGesture.handlers.onPointerCancel(event);
                        }}
                        onLostPointerCapture={(event) => {
                          gesture.handlers.onLostPointerCapture(event);
                          filesGesture.handlers.onLostPointerCapture(event);
                        }}
                        onClickCapture={(event) => {
                          gesture.handlers.onClickCapture(event);
                          filesGesture.handlers.onClickCapture(event);
                        }}
                      >
                        <aside
                          ref={sidebar}
                          id="mobile-sidebar"
                          role={sidebarOpen ? "dialog" : undefined}
                          aria-label="Workspace sidebar"
                          aria-modal={sidebarOpen || undefined}
                          aria-hidden={!sidebarOpen}
                          inert={!sidebarOpen}
                          className="mobile-sidebar"
                          style={{ width }}
                        >
                          <div className="mobile-sidebar-head">
                            <div className="mobile-sidebar-machine">
                              <MobileMachinePicker
                                host={host}
                                onManageMachines={() => openSettings("machines")}
                                onOpenResources={
                                  owner
                                    ? () => {
                                        setSidebarOpen(false);
                                        setResourcesOpen(true);
                                      }
                                    : undefined
                                }
                                onSelect={(machineId) => {
                                  setLocal({ machineId, target: {} });
                                  runHost({ kind: "select-machine", machineId });
                                }}
                              />
                            </div>
                            <NativeHeaderButton
                              icon="search"
                              className="mobile-icon mobile-glass"
                              aria-label="Search workspace"
                              onClick={() => setSearchOpen(true)}
                            >
                              <Search />
                            </NativeHeaderButton>
                          </div>
                          <div className="mobile-sidebar-usage">
                            <ResourceStatus
                              compact
                              {...(owner
                                ? {
                                    onOpenResources: () => {
                                      setSidebarOpen(false);
                                      setResourcesOpen(true);
                                    },
                                  }
                                : {})}
                              connection={connection}
                              state={connection?.state ?? { status: "disconnected" }}
                              machine={
                                host.machines.find((machine) => machine.id === host.machineId)
                                  ?.name ?? "Desktop daemon"
                              }
                            />
                          </div>
                          <nav aria-label="Primary" className="mobile-sidebar-content">
                            <div className="space-y-0.5">
                              <OverviewNav
                                workspace={workspace}
                                selected={page?.kind === "overview"}
                                onClick={() => {
                                  setPage({ kind: "overview" });
                                  setSidebarOpen(false);
                                }}
                              />
                              {owner && (
                                <>
                                  <SchedulesNav
                                    selected={page?.kind === "schedules"}
                                    onClick={() => {
                                      setPage({ kind: "schedules" });
                                      setSidebarOpen(false);
                                    }}
                                  />
                                  <WebhooksNav
                                    selected={page?.kind === "webhooks"}
                                    onClick={() => {
                                      setPage({ kind: "webhooks" });
                                      setSidebarOpen(false);
                                    }}
                                  />
                                </>
                              )}
                              <PullRequestsNav
                                workspace={workspace}
                                selected={page?.kind === "pull-requests"}
                                onClick={() => openPullRequests()}
                              />
                            </div>
                            <ChannelsSection selected={page?.kind === "channel"} />
                            <DirectMessagesSection selected={page?.kind === "messages"} />
                            <SidebarSection
                              title="Workspaces"
                              action={
                                // Only the machine's owner adds workspaces; it refuses anyone else.
                                owner ? (
                                  <NewWorkspaceMenu
                                    disabled={!canEdit || newWorkspace.busy}
                                    onNew={newWorkspace.start}
                                    onOpen={setAddingProject}
                                    closed={recentlyClosed(workspace)}
                                    onReopen={(projectId) =>
                                      command({ kind: "project.reopen", projectId })
                                    }
                                    open={workspaceMenuOpen}
                                    onOpenChange={setWorkspaceMenuOpen}
                                  />
                                ) : undefined
                              }
                            >
                              <BackgroundTerminalsContext value={backgroundActions}>
                                <MobileWorkspaceTree
                                  workspace={workspace}
                                  canEdit={canEdit}
                                  collapsed={false}
                                  selection={
                                    page || !project
                                      ? null
                                      : { projectId: project.id, tabId: tab?.id ?? null }
                                  }
                                  onSelectAgent={openAgent}
                                  onSelectTab={(projectId, tabId) => select({ projectId, tabId })}
                                  onSelectProject={selectProject}
                                  onOpenPullRequests={openPullRequests}
                                  onNewTab={(projectId) => {
                                    selectProject(projectId);
                                    newTabIn.current = projectId;
                                  }}
                                  execute={execute}
                                  onCommand={command}
                                />
                              </BackgroundTerminalsContext>
                              {!workspace?.projects.length && (
                                <SidebarEmpty>No workspaces yet.</SidebarEmpty>
                              )}
                            </SidebarSection>
                            <SharedMachinesList
                              enabled={!host.direct && !!host.me}
                              currentMachineId={host.machineId}
                              onOpen={(machineId, sessionId) => {
                                setLocal({ machineId, target: sessionId ? { sessionId } : {} });
                                setSidebarOpen(false);
                                runHost({ kind: "select-machine", machineId });
                              }}
                            />
                            <ArtifactsSidebar
                              onOpenFile={(projectId, path) => {
                                const owner = workspace?.projects.find((p) => p.id === projectId);
                                if (!owner) return;
                                setPage(null);
                                selectProject(projectId);
                                setSidebarOpen(false);
                                // A phone shows files in their own sheet, which this opens.
                                files.open(owner, { path });
                              }}
                            />
                          </nav>
                          <div className="mobile-sidebar-footer">
                            <MobileAccountMenu
                              profile={host.profile ?? null}
                              {...(host.direct
                                ? { onOpenProfile: () => runHost({ kind: "open-profile" }) }
                                : {})}
                              auth={
                                host.me
                                  ? {
                                      status: "signed-in",
                                      ...host.me,
                                      organizations: host.organizations,
                                    }
                                  : null
                              }
                              organizationPicker={
                                host.me && !host.direct ? (
                                  <MobileOrganizationPicker
                                    auth={{
                                      status: "signed-in",
                                      ...host.me,
                                      organizations: host.organizations,
                                    }}
                                    onSelect={(organizationId) =>
                                      hostAction({ kind: "switch-organization", organizationId })
                                    }
                                  />
                                ) : undefined
                              }
                              onOpenSettings={() => openSettings()}
                              onSignOut={() => runHost({ kind: "sign-out" })}
                            />
                          </div>
                        </aside>
                        <div
                          className="mobile-workspace"
                          data-testid="mobile-workspace"
                          data-dragging={gesture.dragging}
                          style={
                            {
                              "--mobile-workspace-reveal": Math.min(1, gesture.offset / 32),
                              transform: `translateX(${gesture.offset}px)`,
                              transition: gesture.dragging ? "none" : undefined,
                            } as CSSProperties
                          }
                        >
                          <div
                            className="mobile-main"
                            inert={sidebarOpen || files.sidebar.open}
                            aria-hidden={sidebarOpen || files.sidebar.open || undefined}
                          >
                            <header className="mobile-header">
                              <div className="mobile-header-row">
                                {page?.kind === "messages" && page.chat ? (
                                  <NativeHeaderButton
                                    icon="back"
                                    className="mobile-icon mobile-glass"
                                    aria-label="Back to conversation"
                                    onClick={() => setPage({ kind: "messages", id: page.id })}
                                  >
                                    <ArrowLeft />
                                  </NativeHeaderButton>
                                ) : (
                                  <NativeHeaderButton
                                    icon="menu"
                                    id="mobile-sidebar-toggle"
                                    className="mobile-icon mobile-glass"
                                    aria-label="Open sidebar"
                                    aria-controls="mobile-sidebar"
                                    aria-expanded={sidebarOpen}
                                    onClick={() => setSidebarOpen(true)}
                                  >
                                    <Menu />
                                  </NativeHeaderButton>
                                )}
                                {page ? (
                                  <h1
                                    // Over a chat the header fade covers the row; the title sits above it.
                                    className={`min-w-0 flex-1 truncate ${page.kind === "supervisor" ? "relative z-30 text-ui" : page.kind === "messages" && page.chat ? "relative z-30 text-base font-medium" : "text-base font-medium"}`}
                                  >
                                    {page.kind === "messages" ? (
                                      page.chat ? (
                                        page.chat.name
                                      ) : (
                                        <ConversationName id={page.id} />
                                      )
                                    ) : page.kind === "channel" ? (
                                      <ChannelName id={page.id} />
                                    ) : page.kind === "browse-channels" ? (
                                      "Browse channels"
                                    ) : page.kind === "supervisor" ? (
                                      <SupervisorTitle />
                                    ) : page.kind === "overview" ? (
                                      "Overview"
                                    ) : page.kind === "schedules" ? (
                                      "Schedules"
                                    ) : page.kind === "webhooks" ? (
                                      "Webhooks"
                                    ) : (
                                      "Pull requests"
                                    )}
                                  </h1>
                                ) : project && workspace ? (
                                  <WorkspaceSwitcher
                                    workspace={workspace}
                                    project={project}
                                    onSelectProject={selectProject}
                                    onOpenWorkspace={() => setWorkspaceMenuOpen(true)}
                                    canOpenWorkspace={canEdit && !newWorkspace.busy}
                                  />
                                ) : (
                                  <h1 className="min-w-0 flex-1 truncate text-base font-medium">
                                    Workspace
                                  </h1>
                                )}
                                {page?.kind === "supervisor" && (
                                  // The Supervisor's chat is reached from Overview, and goes back there.
                                  <div className="pointer-events-auto relative z-30">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label="Back to Overview"
                                      className="text-muted-foreground hover:text-foreground"
                                      onClick={() => setPage({ kind: "overview" })}
                                    >
                                      <ArrowLeft />
                                      Overview
                                    </Button>
                                  </div>
                                )}
                                {page?.kind === "overview" && owner && (
                                  <div className="pointer-events-auto relative z-30">
                                    <SupervisorAskButton
                                      onClick={() => setPage({ kind: "supervisor" })}
                                    />
                                  </div>
                                )}
                                {!page && pane?.profile === "chat" && (
                                  <MobileReviewChangesButton sessionId={pane.sessionId} />
                                )}
                                {page?.kind === "messages" && !page.chat && (
                                  <ConversationMenu id={page.id} />
                                )}
                                {page?.kind === "channel" && (
                                  <ChannelHeaderActions id={page.id} compact />
                                )}
                                <NativeHeaderButton
                                  icon="files"
                                  id="mobile-files-toggle"
                                  className="mobile-icon mobile-glass"
                                  hidden={!!page}
                                  aria-label="Project files"
                                  aria-controls="mobile-project-files"
                                  aria-expanded={files.sidebar.open}
                                  onPointerEnter={preloadCodeEditor}
                                  onFocus={preloadCodeEditor}
                                  onClick={() => {
                                    preloadCodeEditor();
                                    files.select(scope, null);
                                    files.sidebar.setOpen(true);
                                  }}
                                >
                                  <FolderOpen />
                                </NativeHeaderButton>
                              </div>
                              {!page && project && (
                                <NewTabMenu
                                  keyboard={commandsAvailable}
                                  disabled={!canEdit}
                                  tabLimitReached={project.tabs.length >= 32}
                                  onCreate={createTab}
                                  onResume={() => setResumeOpen(true)}
                                  botProjectId={project.id}
                                  renderTrigger={(open) => {
                                    openNewTab.current = open;
                                    return (
                                      <MobileTabStrip
                                        project={project}
                                        tab={tab}
                                        pane={pane}
                                        canEdit={canEdit}
                                        keyboard={commandsAvailable}
                                        execute={execute}
                                        command={command}
                                        onSelect={select}
                                        onNewTab={open}
                                      />
                                    );
                                  }}
                                />
                              )}
                            </header>
                            {(error || host.message) && (
                              <div role="alert" className="mobile-notice">
                                <span>{error ?? host.message}</span>
                                <button
                                  onClick={() => {
                                    setError(null);
                                    runHost({ kind: "retry" });
                                    runHost({ kind: "refresh" });
                                  }}
                                >
                                  Retry
                                </button>
                                <button onClick={() => setError(null)} aria-label="Dismiss error">
                                  ×
                                </button>
                              </div>
                            )}
                            {workspace && !ready && reconnectNotice && (
                              <p role="status" className="mobile-notice">
                                Reconnecting… Saved workspace is read-only.
                              </p>
                            )}
                            <TabVisibility value={!files.sidebar.open}>
                              <PaneVisibilityContext value={unobscured}>
                                <main
                                  className="mobile-pane"
                                  data-pane-id={pane?.id}
                                  // A page shows instead of the pane, so it must not get a chat's layout.
                                  data-pane-profile={
                                    page?.kind === "supervisor" ||
                                    (page?.kind === "messages" && page.chat)
                                      ? "chat"
                                      : page
                                        ? undefined
                                        : pane?.profile
                                  }
                                >
                                  {page?.kind === "messages" ? (
                                    // The conversation stays underneath, so Back finds it as it was.
                                    <div className="relative flex min-h-0 flex-1 flex-col">
                                      <div
                                        className="flex min-h-0 flex-1 flex-col"
                                        inert={!!page.chat || undefined}
                                        aria-hidden={!!page.chat || undefined}
                                      >
                                        <ConversationPage key={page.id} conversationId={page.id} />
                                      </div>
                                      {page.chat && (
                                        <div className="absolute inset-0 flex min-h-0 flex-col bg-background">
                                          <Chat
                                            key={`${host.machineId}:${page.chat.sessionId}`}
                                            sessionId={page.chat.sessionId}
                                            canEdit={canEdit}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  ) : page?.kind === "channel" ? (
                                    <ChannelView
                                      key={page.id}
                                      channelId={page.id}
                                      compact
                                      machineName={
                                        host.machines.find((m) => m.id === host.machineId)?.name ??
                                        "This machine"
                                      }
                                      selectedMachineId={host.machineId ?? "local"}
                                      organizationId={
                                        host.me?.session.activeOrganizationId ?? undefined
                                      }
                                      me={{ name: host.me?.user.name ?? "" }}
                                      here={{ workspace, canEdit }}
                                      onOpenInWorkspace={(card) => openAgent(card.sessionId)}
                                    />
                                  ) : page?.kind === "browse-channels" ? (
                                    <div className="h-full overflow-y-auto">
                                      <BrowseChannels />
                                    </div>
                                  ) : page?.kind === "supervisor" ? (
                                    <SupervisorPage
                                      key={host.machineId}
                                      workspace={workspace}
                                      connected={!!ready}
                                      onOpenAgent={openAgent}
                                      onOpenProject={selectProject}
                                    />
                                  ) : page?.kind === "overview" ? (
                                    <OverviewPage
                                      key={host.machineId}
                                      workspace={workspace}
                                      connected={!!ready}
                                      onOpenAgent={openAgent}
                                      onOpenSupervisor={() => setPage({ kind: "supervisor" })}
                                      onOpenProject={selectProject}
                                      onOpenPullRequests={() => openPullRequests()}
                                    />
                                  ) : page?.kind === "schedules" ? (
                                    <div className="h-full overflow-y-auto">
                                      <SchedulesPage
                                        key={host.machineId}
                                        workspace={workspace}
                                        connected={!!ready}
                                        connectionFailed={connectionFailed}
                                        onOpenAgent={openAgent}
                                      />
                                    </div>
                                  ) : page?.kind === "webhooks" ? (
                                    <div className="h-full overflow-y-auto">
                                      <WebhooksPage
                                        key={host.machineId}
                                        workspace={workspace}
                                        connected={!!ready}
                                        hostname={
                                          host.machines.find((m) => m.id === host.machineId)
                                            ?.hostname ?? null
                                        }
                                        onOpenAgent={openAgent}
                                      />
                                    </div>
                                  ) : page?.kind === "pull-requests" ? (
                                    <div className="h-full overflow-y-auto">
                                      <PullRequestsPage
                                        key={host.machineId}
                                        workspace={workspace}
                                        connected={!!ready}
                                        connectionFailed={connectionFailed}
                                        canOpenFolder={canEdit}
                                        addsWorkspaces={owner}
                                        onOpenFolder={setAddingProject}
                                        view={page.view}
                                        onNavigate={(view) =>
                                          setPage({ kind: "pull-requests", view })
                                        }
                                      />
                                    </div>
                                  ) : project && tab && pane ? (
                                    <ProjectFileLinks
                                      // A chat stays where it started; the workspace may follow a terminal.
                                      project={
                                        pane.profile === "chat" && pane.directory
                                          ? { ...project, directory: pane.directory }
                                          : project
                                      }
                                    >
                                      {pane.remote ? (
                                        <RemotePaneOnPhone
                                          remote={pane.remote}
                                          onOpen={() => {
                                            const remote = pane.remote;
                                            if (!remote) return;
                                            setLocal({
                                              machineId: remote.machineId,
                                              target: { sessionId: remote.sessionId },
                                            });
                                            runHost({
                                              kind: "select-machine",
                                              machineId: remote.machineId,
                                            });
                                          }}
                                        />
                                      ) : pane.profile === "chat" ? (
                                        <ChatPane
                                          key={`${host.machineId}:${pane.id}`}
                                          project={project}
                                          tab={tab}
                                          node={pane}
                                          canEdit={canEdit}
                                        />
                                      ) : (
                                        <TerminalPane
                                          key={`${host.machineId}:${pane.id}:${pane.profile}:${pane.terminalProfile?.id}:${pane.terminalProfile?.version}`}
                                          project={project}
                                          tab={tab}
                                          node={pane}
                                          canEdit={canEdit}
                                        />
                                      )}
                                    </ProjectFileLinks>
                                  ) : host.capabilities.remoteAccess &&
                                    host.machineId &&
                                    !workspace ? (
                                    // Loading, not empty: no folder, no call to action, until the projects arrive.
                                    <div className="mobile-empty" role="status">
                                      <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
                                      <p>
                                        Connecting to{" "}
                                        {host.machines.find(
                                          (machine) => machine.id === host.machineId,
                                        )?.name ?? "your machine"}
                                        …
                                      </p>
                                    </div>
                                  ) : (
                                    <div className="mobile-empty">
                                      <FolderOpen className="size-8 text-muted-foreground" />
                                      <h1>
                                        {local.target.sessionId && workspace
                                          ? "Session unavailable"
                                          : project
                                            ? "Start a conversation"
                                            : !host.direct && !host.machines.length
                                              ? "Connect a machine to get started"
                                              : "Open a workspace"}
                                      </h1>
                                      {!host.capabilities.remoteAccess && (
                                        <p>
                                          Remote access is not available on this Concors server yet.
                                        </p>
                                      )}
                                      {project ? (
                                        <NewTabMenu
                                          empty
                                          disabled={!canEdit}
                                          onCreate={createTab}
                                          onResume={() => setResumeOpen(true)}
                                          botProjectId={project.id}
                                        />
                                      ) : (
                                        <div className="mobile-empty-actions">
                                          {ready && owner && (
                                            <Button onClick={() => setAddingProject("open")}>
                                              Open folder
                                            </Button>
                                          )}
                                          {!host.direct && !host.machines.length ? (
                                            <Button onClick={() => openSettings("machines")}>
                                              Manage machines
                                            </Button>
                                          ) : (
                                            <Button
                                              variant="outline"
                                              onClick={() => setSidebarOpen(true)}
                                            >
                                              Open workspace sidebar
                                            </Button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </main>
                              </PaneVisibilityContext>
                            </TabVisibility>
                          </div>
                          {sidebarOpen && (
                            <button
                              className="mobile-scrim"
                              aria-label="Return to workspace"
                              onClick={() => setSidebarOpen(false)}
                              tabIndex={-1}
                            />
                          )}
                        </div>
                        <MobileFiles
                          project={project}
                          workspace={workspace}
                          available={filesAvailable}
                          connected={ready}
                          demo={host.demo}
                          offset={filesGesture.offset}
                          dragging={filesGesture.dragging}
                        />
                      </div>
                      <Dialog open={resourcesOpen} onOpenChange={setResourcesOpen}>
                        <DialogContent size="wide" className="mobile-settings-drawer">
                          <DialogHeader>
                            <DialogTitle>Resources</DialogTitle>
                            <DialogDescription>
                              Process CPU and RAM usage on the selected machine.
                            </DialogDescription>
                          </DialogHeader>
                          {/* The sheet clips; its list scrolls here, under filter and sort. */}
                          {resourcesOpen && (
                            <div className="mobile-resources-body">
                              <ResourcesView />
                            </div>
                          )}
                        </DialogContent>
                      </Dialog>
                      <SettingsDrawer
                        key={host.machineId}
                        open={settingsOpen}
                        onOpenChange={setSettingsOpen}
                        host={host}
                        connectionState={connection?.state ?? { status: "disconnected" }}
                        page={settingsPage}
                        onPageChange={setSettingsPage}
                      />
                      {addingProject && (
                        <ProjectSetupDialog
                          key={host.machineId}
                          machineId={host.direct ? "local" : (host.machineId ?? "local")}
                          githubEnabled={!host.direct}
                          mode={addingProject}
                          onClose={() => setAddingProject(null)}
                          onAdded={() => {
                            setAddingProject(null);
                            setSidebarOpen(false);
                            if (connection?.workspace?.selection)
                              select({
                                projectId: connection.workspace.selection.projectId,
                                tabId: connection.workspace.selection.tabId ?? undefined,
                              });
                          }}
                        />
                      )}
                      {newWorkspace.error && (
                        <p role="alert" className="p-3 text-sm text-destructive">
                          {newWorkspace.error}
                        </p>
                      )}
                      <ResumeChatDialog
                        open={resumeOpen && canEdit}
                        onOpenChange={setResumeOpen}
                        workspace={workspace}
                        projectId={project?.id}
                        execute={execute}
                        onTabCreated={select}
                      />
                      <WorkspaceSearch
                        key={`${host.machineId}:${workspace?.epoch}`}
                        activeProjectId={project?.id}
                        projects={workspace?.projects ?? []}
                        canSelectProject={!!workspace}
                        onSelectProject={selectProject}
                        onSelectPane={select}
                        open={searchOpen}
                        onOpenChange={setSearchOpen}
                        onOpenSupervisor={() => {
                          setPage({ kind: "supervisor" });
                          setSidebarOpen(false);
                        }}
                        onNavigate={(view) => {
                          if (view === "settings") openSettings();
                          else if (view === "overview") {
                            setPage({ kind: "overview" });
                            setSidebarOpen(false);
                          } else if (view === "schedules") {
                            setPage({ kind: "schedules" });
                            setSidebarOpen(false);
                          } else if (view === "webhooks") {
                            setPage({ kind: "webhooks" });
                            setSidebarOpen(false);
                          } else if (view === "pull-requests") openPullRequests();
                          else if (view === "resources") {
                            setSidebarOpen(false);
                            setResourcesOpen(true);
                          } else setSidebarOpen(true);
                        }}
                        onManageMachines={() => openSettings("machines")}
                        onReconnect={() => runHost({ kind: "retry" })}
                        canReconnect={!ready}
                        onSetTheme={(theme) =>
                          runHost({
                            kind: "preferences",
                            preferences: { ...host.preferences, theme },
                          })
                        }
                        onSignOut={() => runHost({ kind: "sign-out" })}
                      />
                    </ChatMenuProvider>
                  </ChannelsProvider>
                </DirectMessagesProvider>
              </NewBotProvider>
            </AgentsProvider>
          </NotificationProvider>
        </AgentDraftScopeContext>
      </TerminalProfilesContext>
    </ColorThemeProvider>
  );
}

function ConversationName({ id }: { id: string }) {
  return <>{useDmSnapshot().conversations.find((c) => c.id === id)?.name ?? "Direct messages"}</>;
}

/** "# launch", for a channel's page on the phone. */
function ChannelName({ id }: { id: string }) {
  const channel = useChannel(id);
  return <>{channel ? `#${channel.name}` : "Channel"}</>;
}

/** The phone's header has room for the conversation's options, not its faces. */
function ConversationMenu({ id }: { id: string }) {
  const conversation = useDmSnapshot().conversations.find((c) => c.id === id);
  return <ConversationHeader conversation={conversation} compact />;
}
