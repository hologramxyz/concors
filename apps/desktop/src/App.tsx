import { setSupervisorOpen } from "@/supervisor/overview-layout";
import { OverviewAskSupervisor, OverviewPage } from "@/supervisor/overview-page";
import { X } from "lucide-react";
import { SchedulesPage } from "@/schedules/page";
import { WebhooksPage } from "@/webhooks/page";
import { webhookHostname } from "@/webhooks/helpers";
import { PullRequestsPage } from "@/pull-requests/page";
import { allPullRequests, type PullRequestsView } from "@/pull-requests/view";
import { StartupScreen } from "@/startup/startup-screen";
import { WindowControls, StandaloneWindowBar } from "@/window/controls";
import { useWindowChrome } from "@/window/context";
import { isTauri } from "@/tauri";
import { Button } from "@/components/ui/button";
import { ColorThemeProvider } from "@/theme/color-theme-provider";
import { useColorThemePreference } from "@/theme/use-color-theme";
import { FilesSidebar } from "@/files/sidebar";
import { ResourceStatus } from "@/host/resource-status";
import { ResourcesView } from "@/host/resources-view";
import { FilesProvider } from "@/files/provider";
import { openArtifactBeside } from "@/agents/artifact-beside";
import { useCommand } from "@/shortcuts/context";
import { ShortcutProvider } from "@/shortcuts/provider";
import {
  findSessionPane,
  type FileReveal,
  type PaneFocusRequest,
  type SessionPane,
} from "@/workspace/session-pane";
import { NotificationProvider } from "@/notifications/provider";
import { ShareContext } from "@/team/share-context";
import { isMachineOwner, useConnectionAccess, viewFor } from "@/team/access";
import { OverviewFeeds } from "@/supervisor/overview-sources";
import type { OverviewSource } from "@/supervisor/overview-sources-store";
import {
  RemoteChatsContext,
  useConnectionAgents,
  type RemoteChats,
} from "@/team/remote-connection";
import { MemberOpenersContext, type MemberOpeners } from "@/team/member-openers";
import { WatchLinkChat, WatchLinkPage } from "@/team/watch-link-page";
import { watchLinkCard, WatchLinkOpenerContext, watchLinkPlace } from "@/team/open-watch-link";
import { RunOnce } from "@/team/run-once";
import { useWatchLinkWay } from "@/team/use-watch-link-way";
import { SharedWithYou } from "@/team/shared-with-you";
import {
  machineOf,
  remoteChat,
  remotePaneOf,
  remotePanePlacement,
  sharedHost,
} from "@/team/shared";
import type { SharedMachine } from "@concors/api-client";
import { REMOTE_CHAT_PANES_CAPABILITY, watchLinkId, type AgentInfo } from "@concors/protocol";
import { AgentsProvider } from "@/agents/state";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { TerminalProfilesContext } from "@/terminal/profiles-context";
import { BackgroundTerminalsContext } from "@/terminal/background-terminals";
import { ClosedTerminalNotice, ManageTerminalsDialog } from "@/terminal/session-list";
import { RetiredChatsNotice } from "@/agents/chat-limit";
import { useBackgroundTerminals } from "@/terminal/use-background-terminals";
import { DEFAULT_TERMINAL_PROFILES, nextWorkspaceTabName } from "@concors/protocol";
import type { DaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import { useCallback, useEffect, useRef, useState, useMemo, type ReactNode } from "react";

import { api } from "@/auth/api";
import { AuthScreen } from "@/auth/auth-screen";
import { activeOrganization, describeAuthError } from "@/auth/auth-state";
import { GUEST_PROFILE_USER } from "@concors/protocol";
import { UnreachableHelpButton } from "@/daemon/unreachable-dialog";
import { useAuth } from "@/auth/use-auth";
import { useSignInOptions } from "@/auth/sign-in";
import { AppSidebar } from "@/components/app-sidebar";
import { NewBotProvider } from "@/bots/new-bot";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { SearchButton } from "@/components/search-button";
import { WorkspaceSearch } from "@/search/workspace-search";
import { TooltipProvider } from "@/components/ui/tooltip";
import { resolveStartupEndpoint, resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { env } from "@/config/env";
import { useDaemonConnection } from "@/daemon/use-daemon-connection";
import { cn } from "@/lib/utils";
import { navItemFor, type View } from "@/navigation";
import { DirectMessagesProvider } from "@/direct-messages/context";
import { useDmSnapshot } from "@/direct-messages/use-direct-messages";
import { ConversationHeader } from "@/direct-messages/conversation";
import { ChannelsProvider } from "@/channels/context";
import { ChannelHeaderActions, ChannelTitle, ChannelView } from "@/channels/channel-page";
import { BrowseChannels } from "@/channels/browse";
import { openCardTarget, type OpenDmCard } from "@/direct-messages/open-card";
import { ConversationWithChat, WatchHeader } from "@/direct-messages/chat-panel";
import {
  memberChatCard,
  openWatchPanel,
  panelFor,
  panelKey,
  toggleChatPanel,
  type DmPanel,
} from "@/direct-messages/chat-panel-state";
import { settingsNavItemFor, type SettingsPage } from "@/settings/navigation";
import { SettingsSidebar } from "@/settings/settings-sidebar";
import { useBillingStatus } from "@/billing/use-billing";
import { useTheme } from "@/theme/use-theme";
import { useCornerStyle } from "@/theme/use-corner-style";
import { SettingsView } from "@/views/settings-view";
import { useNewWorkspace } from "@/workspace/use-new-workspace";
import { ProjectSetupDialog } from "@/workspace/project-setup-dialog";
import {
  LOCAL_HOST,
  loadHosts,
  loadSelectedMachineId,
  machineAvailability,
  machineHost,
  saveHost,
  saveSelectedMachineId,
  type Host,
} from "@/workspace/machines";
import { ProjectWorkspace } from "@/workspace/project-workspace";
import { FirstRunSetup } from "@/setup/setup";
import {
  machineListResource,
  SETTLING_POLL_MS,
  sharedMachineListResource,
} from "@/machines/use-machines";
import { SidebarTooltip } from "@/components/sidebar-tooltip";

export function App() {
  // A chat's watch link (`/watch/<id>`) opens that chat alone, read only.
  const watch = watchLinkId(window.location.href);
  if (watch) return <WatchLinkPage id={watch} />;
  const setup = new URLSearchParams(window.location.search).get("setup");
  if (
    window.location.pathname === "/settings/billing" &&
    (setup === "success" || setup === "cancelled")
  ) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-background p-8 text-center text-foreground">
        <StandaloneWindowBar />
        <h1 className="text-xl font-semibold">
          {setup === "success" ? "Card setup submitted" : "Card setup cancelled"}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Return to your original Concors window to{" "}
          {setup === "success"
            ? "finish creating your VPS. Concors will verify your card with Stripe."
            : "continue. You can add a card again when you’re ready."}
        </p>
        <p className="text-xs text-muted-foreground">You can close this tab.</p>
      </div>
    );
  }
  return (
    <ShortcutProvider>
      <AppContent />
    </ShortcutProvider>
  );
}
function AppContent() {
  const windowChrome = useWindowChrome();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const toggleSidebar = (collapsed: boolean) => {
    setSidebarCollapsed(collapsed);
    requestAnimationFrame(() =>
      document.getElementById(collapsed ? "expand-sidebar" : "collapse-sidebar")?.focus(),
    );
  };
  const lastTabs = useRef(new Map<string, string>());
  const lastPanes = useRef(new Map<string, string>());
  const [paneFocus, setPaneFocus] = useState<PaneFocusRequest | null>(null);
  // A pinned file opened from Artifacts: its workspace shows it as a file tab, and the selection
  // that brings that workspace up must not focus a pane over it (see `openArtifactFile`).
  const [fileReveal, setFileReveal] = useState<FileReveal | null>(null);
  const revealing = useRef<FileReveal | null>(null);
  const [view, setView] = useState<View>(() =>
    window.location.pathname === "/settings/billing"
      ? "settings"
      : new URLSearchParams(window.location.search).get("view") === "workspaces"
        ? "projects"
        : "overview",
  );
  const [pullRequestsView, setPullRequestsView] = useState<PullRequestsView>(allPullRequests);
  const [conversationId, setConversationId] = useState<string | null>(null);
  // The chat a card opened beside its conversation, kept with that conversation.
  const [chatPanel, setChatPanel] = useState<DmPanel | null>(null);
  // A watch link opened outside a conversation (a chat's text, search): its chat on a page here.
  const [watching, setWatching] = useState<string | null>(null);
  const watchReturnView = useRef<Exclude<View, "watch">>("overview");
  const closeChatPanel = useCallback(() => setChatPanel(null), []);
  const openConversation = useCallback((id: string) => {
    setConversationId(id);
    setView("messages");
  }, []);
  const [channelId, setChannelId] = useState<string | null>(null);
  const openChannel = useCallback((id: string) => {
    setChannelId(id);
    setView("channel");
  }, []);
  const browseChannels = useCallback(() => setView("browse-channels"), []);
  const [focusedCloudMachineId, setFocusedCloudMachineId] = useState<string | null>(null);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>(() =>
    window.location.pathname === "/settings/billing" ? "billing" : "account",
  );
  const settingsReturnView = useRef<Exclude<View, "settings">>("overview");
  const [searchOpen, setSearchOpen] = useState(false);
  const [startedEndpoint, setLocalEndpoint] = useState<{
    readonly user: string;
    readonly endpoint: DaemonEndpoint;
  } | null>(null);
  const [selectionHost, setSelectionHost] = useState<{
    scope: string;
    host: Host;
    restoredShared?: boolean;
  } | null>(null);
  const [addingProject, setAddingProject] = useState<"open" | "clone" | null>(null);
  const projectDialogTrigger = useRef<HTMLElement | null>(null);
  const openProjectDialog = (mode: "open" | "clone", trigger?: HTMLElement | null) => {
    projectDialogTrigger.current = trigger ?? null;
    setAddingProject(mode);
  };
  const cancelProjectDialog = () => {
    setAddingProject(null);
    const trigger = projectDialogTrigger.current;
    // These controlled dialogs have no Radix DialogTrigger. Only cancellation returns
    // to the opener; successful setup leaves focus with the newly opened workspace. Focus moved
    // elsewhere meanwhile, by a click or a shortcut, stays where it went.
    requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.closest('[role="dialog"]')) return;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  };
  const [error, setError] = useState<string | null>(null);
  const [startupFailure, setLocalStartupError] = useState<{
    readonly user: string;
    readonly message: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const theme = useTheme();
  const colorTheme = useColorThemePreference();
  const corners = useCornerStyle();
  const auth = useAuth(api);
  const { unavailable: signInUnavailable, apple: appleSignInAvailable } = useSignInOptions(api);
  const organizationId =
    auth.state.status === "signed-in" ? activeOrganization(auth.state)?.id : undefined;
  // Nobody signed in is a guest using this computer. A saved session that could not be checked is
  // not: that person has an account, and would otherwise land in an empty workspace.
  const guest = auth.state.status === "signed-out";
  const hostScope =
    auth.state.status === "signed-in"
      ? `${auth.state.user.id}:${organizationId ?? ""}`
      : guest
        ? GUEST_PROFILE_USER
        : "";
  // Nothing is charged to this organization, so there is no billing to show.
  const billingStatus = useBillingStatus(organizationId ?? "", !!organizationId).data;
  const hiddenSettings = useMemo(
    () =>
      new Set<SettingsPage>(
        guest
          ? ["billing", "ssh-keys"]
          : billingStatus?.waived || billingStatus?.configured === false
            ? ["billing"]
            : [],
      ),
    [guest, billingStatus?.waived, billingStatus?.configured],
  );
  // The bundled runtime partitions its data by account, with a partition of its own for a guest.
  const runtimeUser =
    auth.state.status === "signed-in" ? auth.state.user.id : guest ? GUEST_PROFILE_USER : "";
  // Tagged with the account it was started for, so a newly signed-in user can never read the
  // previous account's gateway during the gap before its own runtime resolves.
  const localEndpoint =
    runtimeUser && startedEndpoint?.user === runtimeUser ? startedEndpoint.endpoint : null;
  const localStartupError =
    runtimeUser && startupFailure?.user === runtimeUser ? startupFailure.message : null;
  const selectedHost = selectionHost?.scope === hostScope ? selectionHost.host : LOCAL_HOST;
  const selectedMachineId = selectedHost.machineId;
  const endpoint = useMemo(
    () => resolveHostEndpoint(selectedHost, localEndpoint),
    [selectedHost, localEndpoint],
  );
  const hostRestored = selectionHost?.scope === hostScope;
  const connection = useDaemonConnection(
    hostScope && hostRestored ? endpoint : null,
    selectedMachineId,
    hostScope,
  );
  const workspace = connection.workspace;
  // Someone the machine is shared with has no Supervisor, schedules, webhooks or processes there.
  const access = useConnectionAccess(connection.transport);
  if (view !== "settings" && viewFor(view, access) !== view) setView(viewFor(view, access));
  const background = useBackgroundTerminals(connection, {
    onReopen: () => setView("projects"),
    onError: setError,
  });
  const canEdit = connection.state.status === "ready" && connection.workspaceReady && !pending;
  const selection = workspace?.selection;
  const memoryKey = `${selectedMachineId}:${workspace?.epoch}`;
  useEffect(() => {
    if (selection?.projectId && revealing.current?.projectId === selection.projectId) {
      revealing.current = null;
      if (selection.tabId)
        lastTabs.current.set(`${memoryKey}:${selection.projectId}`, selection.tabId);
      return;
    }
    if (!selection?.projectId || !selection.tabId) return;
    lastTabs.current.set(`${memoryKey}:${selection.projectId}`, selection.tabId);
    if (view !== "projects") return;
    const tab = workspace?.projects
      .find((p) => p.id === selection.projectId)
      ?.tabs.find((t) => t.id === selection.tabId);
    const remembered = lastPanes.current.get(`${memoryKey}:${selection.tabId}`);
    const pane =
      tab?.nodes.find((n) => n.kind === "pane" && n.id === remembered) ??
      tab?.nodes.find((n) => n.kind === "pane");
    if (pane)
      setPaneFocus({
        projectId: selection.projectId,
        tabId: selection.tabId,
        paneId: pane.id,
        requestId: crypto.randomUUID(),
      });
    // Restore focus only when navigating, not on background layout/session updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryKey, selection?.projectId, selection?.tabId, view]);

  useEffect(() => {
    // Until the session is known there is no partition to start; `localEndpoint` reads as null.
    if (!runtimeUser) return;
    let cancelled = false;
    let starting = false;
    const start = async () => {
      if (starting) return;
      starting = true;
      try {
        const resolved = await resolveStartupEndpoint({ origin: env.apiUrl, user: runtimeUser });
        if (!cancelled) {
          setLocalEndpoint((current) =>
            current?.user === runtimeUser && current.endpoint.url === resolved.url
              ? current
              : { user: runtimeUser, endpoint: resolved },
          );
          setLocalStartupError(null);
        }
      } catch (cause) {
        if (!cancelled)
          setLocalStartupError({
            user: runtimeUser,
            message: cause instanceof Error ? cause.message : "Could not connect to this computer",
          });
      } finally {
        starting = false;
      }
    };
    void start();
    // A crashed gateway can restart on a new free port without losing its persistent sessions.
    const timer = isTauri() ? window.setInterval(() => void start(), 5000) : undefined;
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [runtimeUser]);

  // Restore the machine picked before the last reload once the account scope is known.
  useEffect(() => {
    if (!hostScope || selectionHost?.scope === hostScope) return;
    const machineId = loadSelectedMachineId(hostScope);
    let cancelled = false;
    const restore = async () => {
      let host = LOCAL_HOST;
      let restoredShared = false;
      if (organizationId && machineId && machineId !== "local") {
        try {
          // Through the shared cache, so the machine switcher starts with this list.
          const list = machineListResource(organizationId);
          await list.load(SETTLING_POLL_MS);
          if (cancelled) return;
          const { data, fetchedAt } = list.getSnapshot();
          const machine = data?.find((m) => m.id === machineId);
          const saved = loadHosts(hostScope).find((h) => h.machineId === machineId);
          if (machine && machineAvailability(machine, fetchedAt ?? Date.now()) === "connectable") {
            host = machineHost(machine, saved);
          } else if (!machine) {
            const shared = sharedMachineListResource();
            await shared.load(SETTLING_POLL_MS);
            const entry = shared
              .getSnapshot()
              .data?.find(({ machine }) => machine.id === machineId);
            if (entry?.machine.hostname && entry.machine.status === "running") {
              host = machineHost(entry.machine, saved);
              restoredShared = true;
            }
          }
        } catch {
          /* Fall back to this computer when the saved machine cannot be restored. */
        }
      }
      if (!cancelled) setSelectionHost({ scope: hostScope, host, restoredShared });
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, [hostScope, organizationId, selectionHost]);

  const transport = connection.transport;
  const newWorkspace = useNewWorkspace(transport);
  const startWorkspace = () => {
    setView("projects");
    newWorkspace.start();
  };
  const openPane = useCallback(
    (target: SessionPane) => {
      const current = transport?.workspace;
      const pane = current?.projects
        .find((p) => p.id === target.projectId)
        ?.tabs.find((t) => t.id === target.tabId)
        ?.nodes.find((n) => n.kind === "pane" && n.id === target.paneId);
      if (!pane) {
        setError("This pane has been closed.");
        return;
      }
      if (!transport?.workspace) return;
      lastPanes.current.set(`${memoryKey}:${target.tabId}`, target.paneId);
      setError(null);
      void transport
        .executeWorkspace({
          type: "workspace.command",
          commandId: crypto.randomUUID(),
          epoch: transport.workspace.epoch,
          operation: { kind: "selection.set", projectId: target.projectId, tabId: target.tabId },
        })
        .then((result) => {
          if (result.outcome.status === "rejected") throw new Error(result.outcome.message);
          setView("projects");
          setPaneFocus({ ...target, requestId: crypto.randomUUID() });
        })
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Could not open pane"),
        );
    },
    [transport, memoryKey],
  );
  // The Supervisor's chat is the panel at Overview's right, so it opens there, unfolded.
  const openSupervisor = useCallback(() => {
    setSupervisorOpen(true);
    setView("overview");
  }, []);
  const openAgent = useCallback(
    (id: string) => {
      if (transport?.agents.some((a) => a.id === id && a.supervisor)) {
        openSupervisor();
        return;
      }
      const target = findSessionPane(transport?.workspace ?? null, id);
      if (target) openPane(target);
      else if (transport)
        void transport
          .requestAgent({ kind: "open-session", sessionId: id }, crypto.randomUUID())
          .then((result) => {
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
            const opened = findSessionPane(transport.workspace, id);
            if (opened) openPane(opened);
          })
          .catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : "Could not open agent"),
          );
    },
    [transport, openPane, openSupervisor],
  );
  const transportAgents = useConnectionAgents(transport);
  // A teammate's machine opened from "Shared with you", and what to show once it is up.
  const [sharedTarget, setSharedTarget] = useState<{
    machineId: string;
    projectId: string;
    sessionId?: string;
  } | null>(null);
  useEffect(() => {
    if (!sharedTarget || selectedMachineId !== sharedTarget.machineId) return;
    if (connection.state.status !== "ready" || !transport?.workspace) return;
    const { projectId, sessionId } = sharedTarget;
    if (sessionId && !transportAgents.some((agent) => agent.id === sessionId)) return;
    // Done once the teammate's machine is up: an imperative navigation, as a deep link is.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSharedTarget(null);
    if (sessionId) openAgent(sessionId);
    else {
      const project = transport.workspace.projects.find((item) => item.id === projectId);
      if (project)
        void transport.executeWorkspace({
          type: "workspace.command",
          commandId: crypto.randomUUID(),
          epoch: transport.workspace.epoch,
          operation: {
            kind: "selection.set",
            projectId,
            tabId: project.tabs[0]?.id ?? null,
          },
        });
    }
  }, [
    sharedTarget,
    selectedMachineId,
    connection.state.status,
    transport,
    openAgent,
    transportAgents,
  ]);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  /**
   * A watch link opens inside the app (docs/watch-links.md): in a conversation, beside it as a
   * chat card's chat does; anywhere else, on its own page, with Close back to where it was.
   */
  const openWatchLink = useCallback(
    (id: string) => {
      const place = watchLinkPlace(view, conversationId);
      if (place.kind === "conversation")
        return setChatPanel(openWatchPanel(place.conversationId, id));
      if (view !== "watch") watchReturnView.current = view;
      setWatching(id);
      setView("watch");
    },
    [view, conversationId],
  );
  const closeWatchLink = useCallback(() => {
    setWatching(null);
    setView(watchReturnView.current);
  }, []);
  const beforeLeaveFiles = useRef<(() => boolean | Promise<boolean>) | null>(null);
  const signOut = async () => {
    if ((await beforeLeaveFiles.current?.()) !== false) void auth.signOut();
  };
  const openSettings = (page: SettingsPage) => {
    if (view !== "settings") settingsReturnView.current = view;
    setSettingsPage(page);
    setView("settings");
  };
  const manageMachines = (machineId?: string) => {
    setFocusedCloudMachineId(machineId ?? null);
    openSettings("machines");
  };

  const signedIn = auth.state.status === "signed-in";
  const usable = signedIn || guest;
  const [signingIn, setSigningIn] = useState(false);
  if (signingIn && signedIn) setSigningIn(false);
  const [openedScope, setOpenedScope] = useState<string | null>(null);
  if (!usable && openedScope !== null) setOpenedScope(null);
  else if (
    openedScope !== hostScope &&
    ((workspace && connection.workspaceReady) ||
      (hostRestored && selectionHost.restoredShared && connection.failed))
  )
    setOpenedScope(hostScope);
  const starting =
    auth.state.status === "restoring" ||
    (usable && !signingIn && view !== "settings" && openedScope !== hostScope && !workspace);
  const connectionSettings = () => {
    setOpenedScope(hostScope);
    openSettings("machines");
  };
  // Panes may show teammates' chats from their own machines once someone is signed in.
  const remoteChats = useMemo(
    () => (signedIn ? { scope: hostScope } : null),
    [signedIn, hostScope],
  );
  useCommand("search", usable && !starting, () => setSearchOpen((open) => !open));
  useCommand(
    "new-project",
    usable && canEdit && isMachineOwner(access) && !newWorkspace.busy,
    startWorkspace,
  );
  useCommand("settings", usable && !starting, () => openSettings("account"));
  useCommand("shortcuts", usable && !starting, () => openSettings("shortcuts"));

  // The same splash remains mounted through auth, machine restoration, and the first snapshot.
  // All hooks run above this line, so the connection can finish while the shell stays hidden.
  if (starting || !usable || signingIn) {
    return (
      <ColorThemeProvider
        connection={connection.transport}
        mode={theme.resolved}
        selection={colorTheme.selection}
        onSelect={colorTheme.select}
      >
        <StandaloneWindowBar />
        {starting ? (
          <StartupScreen {...(usable ? { onOpenSettings: connectionSettings } : {})} />
        ) : auth.state.status !== "signed-in" ? (
          <AuthScreen
            state={auth.state}
            onSignIn={auth.signIn}
            signInUnavailable={signInUnavailable}
            appleAvailable={appleSignInAvailable}
            onRetry={() => void auth.refresh()}
            {...(guest ? { onBack: () => setSigningIn(false) } : {})}
          />
        ) : null}
      </ColorThemeProvider>
    );
  }
  const account = auth.state.status === "signed-in" ? auth.state : null;
  const accountOrganization = account ? activeOrganization(account) : undefined;
  // Sharing is for a cloud machine, by a signed-in person: a local daemon takes this computer only.
  const share =
    account && selectedHost.machineId !== "local"
      ? {
          machineId: selectedHost.machineId,
          user: account.user,
          organizations: account.organizations,
          activeOrganizationId: account.session.activeOrganizationId ?? null,
          createTeam: async (name: string) => {
            await api.createTeam(name);
            await auth.refresh();
          },
        }
      : null;
  const setupOrganization = accountOrganization
    ? { id: accountOrganization.id, name: accountOrganization.name }
    : null;
  const signIn = () => setSigningIn(true);
  const execute = async (operation: WorkspaceOperation) => {
    // A selection shows at once and is not version-checked, so it never holds up the next action.
    if (operation.kind === "selection.set") return connection.execute(operation);
    const closing = background.closing(operation);
    setPending(true);
    // Only the look: what `pending` disables stays disabled, see `data-steady-while-creating`.
    if (operation.kind === "tab.create") document.documentElement.dataset["creatingTab"] = "";
    try {
      await connection.execute(operation);
    } finally {
      setPending(false);
      delete document.documentElement.dataset["creatingTab"];
    }
    background.afterClose(closing);
  };
  const command = (operation: WorkspaceOperation) => {
    setError(null);
    void execute(operation).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : "Could not update workspace"),
    );
  };
  const selectProject = (projectId: string) => {
    const project = workspace?.projects.find((p) => p.id === projectId);
    const remembered = lastTabs.current.get(`${memoryKey}:${projectId}`);
    const tabId =
      project?.tabs.find((tab) => tab.id === remembered)?.id ?? project?.tabs[0]?.id ?? null;
    setView("projects");
    command({ kind: "selection.set", projectId, tabId });
  };
  const openArtifactFile = (projectId: string, path: string) => {
    const reveal = { projectId, path, requestId: crypto.randomUUID() };
    if (view === "projects" && selection?.projectId === projectId) return setFileReveal(reveal);
    // Bringing the workspace up focuses a pane in it, which would cover the file; this skips that
    // once. The file is shown once the workspace is up, so the navigation does not hide it again.
    revealing.current = reveal;
    const project = workspace?.projects.find((p) => p.id === projectId);
    const remembered = lastTabs.current.get(`${memoryKey}:${projectId}`);
    const tabId =
      project?.tabs.find((tab) => tab.id === remembered)?.id ?? project?.tabs[0]?.id ?? null;
    setView("projects");
    setError(null);
    void execute({ kind: "selection.set", projectId, tabId })
      .then(() => requestAnimationFrame(() => requestAnimationFrame(() => setFileReveal(reveal))))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not open the file"),
      );
  };
  const selectTab = (projectId: string, tabId: string) => {
    setView("projects");
    command({ kind: "selection.set", projectId, tabId });
  };
  const selectMachine = (host: Host, destination: View = "projects") => {
    if (beforeLeaveFiles.current?.() === false) return;
    saveHost(hostScope, host);
    saveSelectedMachineId(hostScope, host.machineId);
    setSelectionHost({ scope: hostScope, host });
    setView(destination);
    setError(null);
    setAddingProject(null);
  };
  const activeProject = workspace?.projects.find(
    (project) => project.id === workspace.selection?.projectId,
  );
  const focusedPane = () =>
    selection?.tabId ? (lastPanes.current.get(`${memoryKey}:${selection.tabId}`) ?? null) : null;
  /** Opens a teammate's machine itself, on one of its workspaces or chats. */
  const openSharedMachine = (entry: SharedMachine, projectId: string, sessionId?: string) => {
    const host = sharedHost(entry);
    if (!host) return setError(`${machineOf(entry.owner.name)} is offline.`);
    setSharedTarget({
      machineId: entry.machine.id,
      projectId,
      ...(sessionId ? { sessionId } : {}),
    });
    if (selectedMachineId !== entry.machine.id) selectMachine(host);
    else setView("projects");
  };
  /**
   * A teammate's chat goes beside what is in view on this desk, on this person's own machine. On a
   * machine that is not theirs (their teammate's desk is not theirs to change), or with no
   * workspace open, it opens on the teammate's machine instead.
   */
  const openSharedChat = (
    entry: SharedMachine,
    projectId: string,
    agent: Pick<AgentInfo, "id" | "name">,
  ) => {
    const ready = connection.state.status === "ready" ? connection.state : null;
    const placement = remotePanePlacement(workspace, focusedPane());
    if (
      !isMachineOwner(access) ||
      !ready?.daemon.capabilities?.includes(REMOTE_CHAT_PANES_CAPABILITY) ||
      !placement
    )
      return openSharedMachine(entry, projectId, agent.id);
    const existing = remotePaneOf(workspace, entry.machine.id, agent.id);
    if (existing) return openPane(existing);
    const remote = remoteChat(entry, projectId, agent);
    const { project, tab, paneId } = placement;
    const newPaneId = crypto.randomUUID();
    const tabId = tab && paneId ? tab.id : crypto.randomUUID();
    setError(null);
    setView("projects");
    void execute(
      tab && paneId
        ? {
            kind: "pane.split",
            projectId: project.id,
            expectedVersion: project.version,
            tabId,
            paneId,
            newPaneId,
            splitId: crypto.randomUUID(),
            axis: "horizontal",
            profile: "chat",
            remote,
          }
        : {
            kind: "tab.create",
            projectId: project.id,
            expectedVersion: project.version,
            tabId,
            paneId: newPaneId,
            name: remote.title,
            profile: "chat",
            remote,
          },
    )
      .then(() =>
        setPaneFocus({
          projectId: project.id,
          tabId,
          paneId: newPaneId,
          requestId: crypto.randomUUID(),
        }),
      )
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not open the chat"),
      );
  };
  // A session card's chat in its workspace: here, or on a machine shared with you, or one of yours.
  const openCard = (card: OpenDmCard) =>
    openCardTarget(card, {
      selectedMachineId,
      organizationId,
      openAgent,
      openShared: (entry, projectId, sessionId) => openSharedMachine(entry, projectId, sessionId),
      openOwn: (machine, projectId, sessionId) => {
        setSharedTarget({ machineId: machine.id, projectId, sessionId });
        selectMachine(
          machineHost(
            machine,
            loadHosts(hostScope).find((host) => host.machineId === machine.id),
          ),
        );
      },
      onError: setError,
    });
  // Overview's cards from other machines: a teammate's chat as "Shared with you" opens it, one of
  // yours on that machine.
  const openElsewhere = (source: OverviewSource, agent: AgentInfo) => {
    if (source.open.kind === "shared")
      return openSharedChat(source.open.entry, agent.projectId, agent);
    const machine = source.open.machine;
    setSharedTarget({ machineId: machine.id, projectId: agent.projectId, sessionId: agent.id });
    selectMachine(
      machineHost(
        machine,
        loadHosts(hostScope).find((host) => host.machineId === machine.id),
      ),
    );
  };
  // A teammate's panel opens their chats here, or on their own machine (docs/sharing.md).
  const memberOpeners: MemberOpeners = {
    openLocal: (agent) => openAgent(agent.id),
    openShared: openSharedChat,
  };
  // In a direct message's header, a teammate's chat opens beside the conversation, as a card's.
  const besideConversation = (card: OpenDmCard) => {
    if (conversationId) setChatPanel({ conversationId, card });
  };
  const conversationOpeners: MemberOpeners = {
    openLocal: (agent) => besideConversation(memberChatCard(agent, selectedMachineId)),
    openShared: (entry, _projectId, agent) =>
      besideConversation(memberChatCard(agent, entry.machine.id)),
  };
  const sharedWithYou = account && (
    <SharedWithYou
      enabled
      scope={hostScope}
      currentMachineId={selectedMachineId}
      onOpenChat={openSharedChat}
      onOpenWorkspace={(entry, projectId) => openSharedMachine(entry, projectId)}
    />
  );

  // Collapsed, the sidebar is gone and its toggle and search stay where the open sidebar has
  // them: pinned beside the traffic lights over the content's top row, which leaves them room.
  // Without a native title bar they simply lead that row.
  const collapsedToggle = view !== "settings" && sidebarCollapsed && (
    <div className="flex shrink-0 items-center gap-0.5">
      <SidebarToggle collapsed onToggle={() => toggleSidebar(false)} className="p-1.5" />
      <SearchButton onOpenSearch={openSearch} />
    </div>
  );
  const titleBarToggle = windowChrome.inset ? null : collapsedToggle || null;
  return (
    <ColorThemeProvider
      connection={connection.transport}
      mode={theme.resolved}
      selection={colorTheme.selection}
      onSelect={colorTheme.select}
    >
      <TerminalConnectionContext value={connection.transport}>
        <BackgroundTerminalsContext value={background.actions}>
          <TerminalProfilesContext
            value={{
              profiles: workspace?.terminalProfiles ?? DEFAULT_TERMINAL_PROFILES,
              supported:
                connection.state.status === "ready" &&
                !!connection.state.daemon.capabilities?.includes("terminal-profiles"),
            }}
          >
            <FilesProvider beforeLeaveRef={beforeLeaveFiles}>
              <NotificationProvider connection={connection.transport} onOpen={openAgent}>
                <AgentsProvider connection={connection.transport} onStarted={openAgent}>
                  <ShareContext value={share}>
                    <TeamLinks remoteChats={remoteChats} openWatchLink={openWatchLink}>
                      {account && (
                        <OverviewFeeds
                          scope={hostScope}
                          organizationId={organizationId}
                          userId={account.user.id}
                          currentMachineId={selectedMachineId}
                        />
                      )}
                      <NewBotProvider onOpen={openAgent}>
                        <DirectMessagesProvider
                          account={
                            account
                              ? {
                                  user: account.user,
                                  organizations: account.organizations,
                                  activeOrganizationId: account.session.activeOrganizationId,
                                }
                              : null
                          }
                          machineId={
                            selectedHost.machineId !== "local" ? selectedHost.machineId : null
                          }
                          selectedId={view === "messages" ? conversationId : null}
                          onSelect={openConversation}
                          // A card opens its chat beside the conversation; again, it closes it.
                          onOpenCard={(card) => {
                            if (conversationId)
                              setChatPanel((current) =>
                                toggleChatPanel(current, conversationId, card),
                              );
                          }}
                          openedCard={(() => {
                            const opened = panelFor(chatPanel, conversationId);
                            return opened ? panelKey(opened) : null;
                          })()}
                        >
                          <ChannelsProvider
                            selectedId={view === "channel" ? channelId : null}
                            onSelect={openChannel}
                            browsing={view === "browse-channels"}
                            onBrowse={browseChannels}
                          >
                            <TooltipProvider>
                              <div
                                // The gaps around the content card are part of the macOS title bar too.
                                data-tauri-drag-region={windowChrome.inset ? "true" : undefined}
                                className="app-frame flex h-dvh w-full overflow-hidden bg-sidebar"
                              >
                                {view === "settings" ? (
                                  <SettingsSidebar
                                    page={settingsPage}
                                    onBack={() => setView(settingsReturnView.current)}
                                    onNavigate={setSettingsPage}
                                    hidden={hiddenSettings}
                                  />
                                ) : (
                                  <AppSidebar
                                    collapsed={sidebarCollapsed}
                                    onCollapse={() => toggleSidebar(!sidebarCollapsed)}
                                    execute={execute}
                                    onCommand={command}
                                    onSelectAgent={openAgent}
                                    onSelectTab={selectTab}
                                    view={view}
                                    onOpenSettings={() => openSettings("account")}
                                    onOpenOverview={() => setView("overview")}
                                    onOpenFile={openArtifactFile}
                                    onOpenBeside={(sessionId, projectId, path) => {
                                      openArtifactBeside(sessionId, { projectId, path });
                                      openAgent(sessionId);
                                    }}
                                    onOpenSchedules={() => {
                                      setView("schedules");
                                    }}
                                    onOpenWebhooks={() => setView("webhooks")}
                                    onOpenPullRequests={(projectId, repository) => {
                                      setPullRequestsView({
                                        projectId: projectId ?? null,
                                        repository: repository ?? null,
                                        state: "open",
                                        pullRequest: null,
                                      });
                                      setView("pull-requests");
                                    }}
                                    onOpenSearch={openSearch}
                                    onOpenResources={() => setView("resources")}
                                    workspace={workspace}
                                    canEdit={canEdit && !newWorkspace.busy}
                                    onSelectProject={selectProject}
                                    onAddProject={startWorkspace}
                                    onOpenFolder={openProjectDialog}
                                    hostScope={hostScope}
                                    selectedHost={selectedHost}
                                    machineConnected={connection.link === "connected"}
                                    onSelectMachine={selectMachine}
                                    onViewCloud={manageMachines}
                                    auth={account}
                                    guest={guest}
                                    canSetup={connection.workspaceReady && !!workspace}
                                    onSignOut={signOut}
                                    onSignIn={signIn}
                                    shared={sharedWithYou}
                                  />
                                )}
                                {windowChrome.inset && collapsedToggle && (
                                  <div
                                    data-tauri-drag-region
                                    className="title-bar-start fixed top-0 left-0 z-20 box-content flex h-11 items-center pt-2"
                                  >
                                    {collapsedToggle}
                                  </div>
                                )}
                                <div className="workspace-surface my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-xs">
                                  {!(view === "projects" && activeProject) && (
                                    <header
                                      data-tauri-drag-region={
                                        windowChrome.enabled || windowChrome.inset
                                          ? "deep"
                                          : undefined
                                      }
                                      className={cn(
                                        "title-bar-row @container flex shrink-0 items-center gap-2 border-b select-none",
                                        view === "overview" ||
                                          view === "messages" ||
                                          view === "channel"
                                          ? "px-2"
                                          : "border-transparent pr-2 pl-4",
                                        windowChrome.inset ? "h-11" : "min-h-9 py-1",
                                      )}
                                    >
                                      {titleBarToggle}
                                      {view === "overview" ? (
                                        <h1 className="min-w-0 truncate border border-transparent px-2 py-0.5 text-ui">
                                          Overview
                                        </h1>
                                      ) : view === "messages" ? (
                                        <ConversationTitle id={conversationId} />
                                      ) : view === "channel" ? (
                                        <ChannelTitle id={channelId} />
                                      ) : (
                                        <>
                                          {/* Match the tab bar's height on pages that title themselves. */}
                                          <span
                                            aria-hidden="true"
                                            className="invisible border py-0.5 text-ui"
                                          >
                                            &nbsp;
                                          </span>
                                          <h1 className="sr-only">
                                            {view === "settings"
                                              ? settingsNavItemFor(settingsPage).label
                                              : view === "watch"
                                                ? "Watch link"
                                                : view === "browse-channels"
                                                  ? "Browse channels"
                                                  : navItemFor(view).label}
                                          </h1>
                                        </>
                                      )}
                                      <span className="flex-1" aria-hidden="true" />
                                      {view === "overview" && (
                                        <OverviewAskSupervisor workspace={workspace} />
                                      )}
                                      {view === "messages" && (
                                        <MemberOpenersContext value={conversationOpeners}>
                                          <ConversationActions id={conversationId} />
                                        </MemberOpenersContext>
                                      )}
                                      {view === "channel" && (
                                        <ChannelHeaderActions id={channelId} />
                                      )}
                                      <WindowControls />
                                    </header>
                                  )}
                                  {(error || localStartupError) && (
                                    <div
                                      role="alert"
                                      className="flex items-center justify-between gap-3 border-b bg-destructive/5 px-4 py-2 text-xs text-destructive"
                                    >
                                      <span>{error ?? localStartupError}</span>
                                      <Button
                                        variant="ghost"
                                        type="button"
                                        onClick={() => {
                                          setError(null);
                                          setLocalStartupError(null);
                                        }}
                                      >
                                        Dismiss
                                      </Button>
                                    </div>
                                  )}
                                  {connection.error && (
                                    <div
                                      role="alert"
                                      className="flex items-center justify-between gap-3 border-b bg-destructive/5 px-4 py-2 text-xs text-destructive"
                                    >
                                      <span className="min-w-0 flex-1">
                                        {connection.error === "Access revoked"
                                          ? connection.error
                                          : `Can't reach ${selectedHost.label}. Concors keeps retrying.`}
                                      </span>
                                      {connection.error !== "Access revoked" && (
                                        <UnreachableHelpButton
                                          host={selectedHost}
                                          organizationId={organizationId}
                                          onRetry={connection.reconnectNow}
                                        />
                                      )}
                                      <Button
                                        type="button"
                                        variant="outline"
                                        onClick={connection.reconnectNow}
                                      >
                                        Retry connection
                                      </Button>
                                    </div>
                                  )}
                                  {connection.link === "reconnecting" && (
                                    <div
                                      role="status"
                                      className="flex items-center gap-2 border-b bg-muted px-4 py-1 text-xs text-muted-foreground"
                                    >
                                      <span
                                        aria-hidden="true"
                                        className="size-[5px] shrink-0 animate-pulse rounded-full bg-warning"
                                      />
                                      <span className="min-w-0 flex-1 truncate">
                                        Reconnecting to {selectedHost.label}…
                                      </span>
                                      <UnreachableHelpButton
                                        host={selectedHost}
                                        organizationId={organizationId}
                                        onRetry={connection.reconnectNow}
                                      />
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        onClick={connection.reconnectNow}
                                      >
                                        Retry now
                                      </Button>
                                    </div>
                                  )}
                                  <main className="min-h-0 flex-1 overflow-auto">
                                    {view === "settings" ? (
                                      <SettingsView
                                        key={workspace?.machineId ?? endpoint?.url}
                                        page={settingsPage}
                                        machines={{
                                          onSelectLocal: () => selectMachine(LOCAL_HOST),
                                          localSelected: selectedHost.machineId === "local",
                                          focusedMachineId: focusedCloudMachineId,
                                          selectedMachineId,
                                          connection: { endpoint, state: connection.state },
                                        }}
                                        subscriptions={{
                                          localEndpoint,
                                          hostScope,
                                        }}
                                        theme={theme.preference}
                                        onSetTheme={theme.setPreference}
                                        cornerStyle={corners.preference}
                                        onSetCornerStyle={corners.setPreference}
                                        auth={account}
                                        onSignIn={signIn}
                                        onSetActiveOrganization={(organizationId) => {
                                          setError(null);
                                          void auth
                                            .setActiveOrganization(organizationId)
                                            .catch((cause: unknown) =>
                                              setError(describeAuthError(cause)),
                                            );
                                        }}
                                      />
                                    ) : view === "messages" && conversationId ? (
                                      <ConversationWithChat
                                        key={conversationId}
                                        conversationId={conversationId}
                                        panel={panelFor(chatPanel, conversationId)}
                                        selectedMachineId={selectedMachineId}
                                        organizationId={organizationId}
                                        me={{ name: account?.user.name ?? "" }}
                                        here={{
                                          workspace,
                                          canEdit:
                                            connection.state.status === "ready" &&
                                            connection.workspaceReady,
                                        }}
                                        onClose={closeChatPanel}
                                        onOpenInWorkspace={(card) => {
                                          setChatPanel(null);
                                          openCard(card);
                                        }}
                                      />
                                    ) : view === "channel" && channelId ? (
                                      <ChannelView
                                        key={channelId}
                                        channelId={channelId}
                                        machineName={selectedHost.label}
                                        selectedMachineId={selectedMachineId}
                                        organizationId={organizationId}
                                        me={{ name: account?.user.name ?? "" }}
                                        here={{
                                          workspace,
                                          canEdit:
                                            connection.state.status === "ready" &&
                                            connection.workspaceReady,
                                        }}
                                        onOpenInWorkspace={openCard}
                                      />
                                    ) : view === "browse-channels" ? (
                                      <BrowseChannels />
                                    ) : view === "watch" && watching ? (
                                      <WatchLinkView
                                        key={watching}
                                        id={watching}
                                        organizationId={organizationId}
                                        onClose={closeWatchLink}
                                        onOpenAsCard={(card) => {
                                          closeWatchLink();
                                          openCard(card);
                                        }}
                                      />
                                    ) : view === "overview" ? (
                                      <OverviewPage
                                        key={workspace?.machineId ?? endpoint?.url}
                                        workspace={workspace}
                                        connected={
                                          connection.workspaceReady &&
                                          connection.state.status === "ready"
                                        }
                                        onOpenAgent={openAgent}
                                        onOpenSupervisor={openSupervisor}
                                        onOpenProject={selectProject}
                                        onOpenPullRequests={() => {
                                          setPullRequestsView({
                                            projectId: null,
                                            repository: null,
                                            state: "open",
                                            pullRequest: null,
                                          });
                                          setView("pull-requests");
                                        }}
                                        machineName={selectedHost.label}
                                        accountName={account?.user.name}
                                        onOpenElsewhere={openElsewhere}
                                      />
                                    ) : view === "schedules" ? (
                                      <SchedulesPage
                                        key={workspace?.machineId ?? endpoint?.url}
                                        workspace={workspace}
                                        connected={
                                          connection.workspaceReady &&
                                          connection.state.status === "ready"
                                        }
                                        connectionFailed={connection.failed}
                                        onOpenAgent={openAgent}
                                      />
                                    ) : view === "webhooks" ? (
                                      <WebhooksPage
                                        key={selectedMachineId}
                                        workspace={workspace}
                                        connected={
                                          connection.workspaceReady &&
                                          connection.state.status === "ready"
                                        }
                                        hostname={webhookHostname(selectedHost)}
                                        onOpenAgent={openAgent}
                                      />
                                    ) : view === "pull-requests" ? (
                                      <PullRequestsPage
                                        key={workspace?.machineId ?? endpoint?.url}
                                        workspace={workspace}
                                        connected={
                                          connection.workspaceReady &&
                                          connection.state.status === "ready"
                                        }
                                        connectionFailed={connection.failed}
                                        canOpenFolder={canEdit && !newWorkspace.busy}
                                        addsWorkspaces={isMachineOwner(access)}
                                        onOpenFolder={openProjectDialog}
                                        view={pullRequestsView}
                                        onNavigate={setPullRequestsView}
                                      />
                                    ) : view === "projects" ? (
                                      workspace ? (
                                        <MemberOpenersContext value={memberOpeners}>
                                          <ProjectWorkspace
                                            onPaneFocus={(paneId) => {
                                              if (selection?.tabId)
                                                lastPanes.current.set(
                                                  `${memoryKey}:${selection.tabId}`,
                                                  paneId,
                                                );
                                            }}
                                            focusRequest={paneFocus}
                                            fileReveal={fileReveal}
                                            onFileRevealed={(requestId) =>
                                              setFileReveal((current) =>
                                                current?.requestId === requestId ? null : current,
                                              )
                                            }
                                            workspace={workspace}
                                            connected={
                                              connection.state.status === "ready" &&
                                              connection.workspaceReady
                                            }
                                            canEdit={canEdit && !newWorkspace.busy}
                                            onCommand={command}
                                            execute={execute}
                                            onAddProject={startWorkspace}
                                            onOpenFolder={openProjectDialog}
                                            sidebarToggle={titleBarToggle}
                                          />
                                        </MemberOpenersContext>
                                      ) : (
                                        <StartupScreen
                                          embedded
                                          onOpenSettings={connectionSettings}
                                        />
                                      )
                                    ) : (
                                      <ResourcesView />
                                    )}
                                  </main>
                                  {view !== "settings" && (
                                    <ResourceStatus
                                      connection={connection.transport}
                                      state={connection.state}
                                      reconnecting={connection.link === "reconnecting"}
                                      machine={selectedHost.label}
                                      {...(isMachineOwner(access)
                                        ? { onOpenResources: () => setView("resources") }
                                        : {})}
                                    />
                                  )}
                                </div>
                                <FilesSidebar
                                  project={view === "projects" ? activeProject : undefined}
                                />
                              </div>
                              {newWorkspace.error && (
                                <div
                                  role="alert"
                                  className="fixed top-14 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-md border bg-popover p-3 text-ui shadow-md duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
                                >
                                  <span>{newWorkspace.error}</span>
                                  <SidebarTooltip place="title-bar" content="Dismiss">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label="Dismiss"
                                      className="text-muted-foreground"
                                      onClick={newWorkspace.dismiss}
                                    >
                                      <X />
                                    </Button>
                                  </SidebarTooltip>
                                </div>
                              )}
                              {background.closed && (
                                <ClosedTerminalNotice
                                  key={background.closed.id}
                                  terminal={background.closed}
                                  workspace={workspace}
                                  onDismiss={background.dismissClosed}
                                />
                              )}
                              <RetiredChatsNotice workspace={workspace} />
                              <ManageTerminalsDialog
                                open={background.managing}
                                onOpenChange={background.setManaging}
                                workspace={workspace}
                              />
                              {addingProject && (
                                <ProjectSetupDialog
                                  // Connecting GitHub belongs to an account; without one, clone by URL.
                                  githubEnabled={!!account}
                                  machineId={selectedMachineId}
                                  mode={addingProject}
                                  onClose={cancelProjectDialog}
                                  onAdded={() => {
                                    setAddingProject(null);
                                    setView("projects");
                                  }}
                                />
                              )}
                              <FirstRunSetup
                                ready={connection.workspaceReady && !!workspace}
                                hasWorkspace={!!workspace?.projects.length}
                                organization={setupOrganization}
                                selectedHost={selectedHost}
                                onSelectMachine={selectMachine}
                                onSignIn={signIn}
                                onOpenFolder={() => openProjectDialog("open")}
                                onClone={() => openProjectDialog("clone")}
                                onNewWorkspace={startWorkspace}
                                newWorkspaceBusy={newWorkspace.busy}
                                onSelectProject={selectProject}
                                onNewChat={async (projectId) => {
                                  const project = workspace?.projects.find(
                                    (p) => p.id === projectId,
                                  );
                                  if (!project) return;
                                  const tabId = crypto.randomUUID();
                                  await execute({
                                    kind: "tab.create",
                                    projectId,
                                    expectedVersion: project.version,
                                    tabId,
                                    paneId: crypto.randomUUID(),
                                    name: nextWorkspaceTabName(project.tabs),
                                    profile: "chat",
                                  });
                                  selectTab(projectId, tabId);
                                }}
                                onShowChat={(projectId, tabId) => {
                                  if (projectId && tabId) selectTab(projectId, tabId);
                                }}
                              />
                              <WorkspaceSearch
                                key={`${hostScope}:${memoryKey}`}
                                activeProjectId={selection?.projectId}
                                canSelectProject={canEdit}
                                projects={workspace?.projects ?? []}
                                onSelectProject={selectProject}
                                onSelectPane={openPane}
                                open={searchOpen}
                                onOpenChange={setSearchOpen}
                                onNavigate={setView}
                                onOpenSupervisor={openSupervisor}
                                onManageMachines={manageMachines}
                                onReconnect={connection.reconnectNow}
                                canReconnect={
                                  connection.state.status === "disconnected" ||
                                  connection.state.status === "error"
                                }
                                onSetTheme={theme.setPreference}
                                onSignOut={signOut}
                                onOpenWatchLink={openWatchLink}
                              />
                            </TooltipProvider>
                          </ChannelsProvider>
                        </DirectMessagesProvider>
                      </NewBotProvider>
                    </TeamLinks>
                  </ShareContext>
                </AgentsProvider>
              </NotificationProvider>
            </FilesProvider>
          </TerminalProfilesContext>
        </BackgroundTerminalsContext>
      </TerminalConnectionContext>
    </ColorThemeProvider>
  );
}

/** A conversation's name in the header row, as Supervisor's page names itself. */
function ConversationTitle({ id }: { id: string | null }) {
  const conversation = useDmSnapshot().conversations.find((c) => c.id === id);
  return (
    <h1 className="min-w-0 truncate border border-transparent px-2 py-0.5 text-ui">
      {conversation?.name ?? "Direct messages"}
    </h1>
  );
}

function ConversationActions({ id }: { id: string | null }) {
  const conversation = useDmSnapshot().conversations.find((c) => c.id === id);
  return <ConversationHeader conversation={conversation} />;
}

/**
 * Where this window reaches teammates' machines from, and where a watch link opens: the same for
 * every chat, conversation and search in it.
 */
function TeamLinks({
  remoteChats,
  openWatchLink,
  children,
}: {
  remoteChats: RemoteChats | null;
  openWatchLink: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <RemoteChatsContext value={remoteChats}>
      <WatchLinkOpenerContext value={openWatchLink}>{children}</WatchLinkOpenerContext>
    </RemoteChatsContext>
  );
}

/**
 * A watch link opened outside a conversation: its chat on a page of the window, read only. Someone
 * who already sees that chat leaves for it instead, the way a chat card opens it, with their own
 * access.
 */
function WatchLinkView({
  id,
  organizationId,
  onClose,
  onOpenAsCard,
}: {
  id: string;
  organizationId: string | undefined;
  onClose: () => void;
  onOpenAsCard: (card: OpenDmCard) => void;
}) {
  const way = useWatchLinkWay(organizationId);
  return (
    <WatchLinkChat
      id={id}
      embedded
      instead={(access) => {
        const decided = way(access);
        if (decided === "wait") return { kind: "wait" };
        if (decided === "link") return null;
        return {
          kind: "show",
          node: <RunOnce run={() => onOpenAsCard(watchLinkCard(id, access))} />,
        };
      }}
      frame={({ chat, body }) => (
        <section
          aria-label={chat ? `${chat.name}, watching` : "Watch link"}
          className="flex h-full min-h-0 min-w-0 flex-col"
        >
          <WatchHeader chat={chat} onClose={onClose} />
          {body}
        </section>
      )}
    />
  );
}
