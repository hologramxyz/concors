import { cn } from "cn";
import { FleetProvider } from "@/machines/fleet";
import { type Destination } from "@/machines/fleet-context";
import { channelKey } from "@/personal/channels";
import { TeamProvider } from "@/team/provider";
import { TeamActionRunner } from "@/team/runner";
import type { AddBotAction } from "@/team/bot-connect";
import { teamPage, workspaceBotDock } from "@/startup/desktop-chunks";
import { LoaderCircle, X } from "lucide-react";
import { webhookHostname } from "@/webhooks/helpers";
import { allPullRequests, type PullRequestsView } from "@/pull-requests/view";
import { StartupScreen } from "@/startup/startup-screen";

import { BandTitleContext, BotBarContext, WindowBandContext } from "@/window/band";
import { BandWindowControls } from "@/window/band-controls";
import { RevealInline } from "@/components/ui/reveal";
import { StandaloneWindowBar } from "@/window/controls";
import { useWindowChrome } from "@/window/context";
import { isTauri, pickFolder } from "@/tauri";
import { Button } from "@/components/ui/button";
import { ColorThemeProvider } from "@/theme/color-theme-provider";
import { useSupervisorAttention } from "@/team/supervisor-attention";
import { useColorThemePreference } from "@/theme/use-color-theme";
import { FilesSidebar } from "@/files/sidebar";
import { ResourceStatus } from "@/host/resource-status";
import { ResourcesView } from "@/host/resources-view";
import { FilesProvider } from "@/files/provider";
import { useCommand } from "@/shortcuts/context";
import { ShortcutProvider } from "@/shortcuts/provider";
import { findSessionPane, type PaneFocusRequest, type SessionPane } from "@/workspace/session-pane";
import { NotificationProvider } from "@/notifications/provider";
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
import {
  Activity,
  startTransition,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffectEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useMemo,
} from "react";

import { api } from "@/auth/api";
import type { PhoneReport } from "@/notifications/phone";
import { AuthScreen } from "@/auth/auth-screen";
import { activeOrganization, describeAuthError } from "@/auth/auth-state";
import { GUEST_PROFILE_USER } from "@concors/protocol";
import { UnreachableHelpButton } from "@/daemon/unreachable-dialog";
import { useAuth } from "@/auth/use-auth";
import { useSignInOptions } from "@/auth/sign-in";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { SearchButton } from "@/components/search-button";
import { WorkspaceSearch } from "@/search/workspace-search";
import { TooltipProvider } from "@/components/ui/tooltip";
import { resolveStartupEndpoint, resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { env } from "@/config/env";
import { useDaemonConnection } from "@/daemon/use-daemon-connection";
import { navItemFor, type View } from "@/navigation";
import type { CloudSetup } from "@/machines/guest-machines";
import { settingsNavItemFor, type SettingsPage } from "@/settings/navigation";
import { SettingsSidebar } from "@/settings/settings-sidebar";
import { useBillingStatus } from "@/billing/use-billing";
import { useTheme } from "@/theme/use-theme";
import { useCornerStyle } from "@/theme/use-corner-style";
import {
  fileTab,
  fileTabLabel,
  preloadDesktopChunks,
  preloadReloadedTerminal,
  preloadRoute,
  pullRequests,
  rememberSelectedTerminal,
  schedules,
  selectedTabHasTerminal,
  settings,
  tabHasTerminal,
  terminalPane,
  webhooks,
} from "@/startup/desktop-chunks";
import { WelcomePromptContext } from "@/agents/context";
import type { WelcomeStart } from "@/setup/welcome-composer";
import { useWelcomePrompt } from "@/setup/use-welcome-prompt";
import { useNewWorkspace } from "@/workspace/use-new-workspace";
import { ProjectSetupDialog } from "@/workspace/project-setup-dialog";
import {
  openFolder,
  sameFolder,
  systemWindowStart,
  type InAppStart,
} from "@/workspace/open-folder";
import { projectSetupDone, SETUP_LIMIT_MS, startProject } from "@/workspace/start-project";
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
import { finishProjectWelcome, hasFinishedOrBypassedSetup, useSetupRecord } from "@/setup/store";
import { APP_VERSION } from "@/version";
import { dismissWhatsNew, useWhatsNew } from "@/whats-new/store";
import { UpdatedToast, Walkthrough } from "@/whats-new/walkthrough";
import { machineListResource, SETTLING_POLL_MS, useMachineList } from "@/machines/use-machines";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { holdLookForSave, useSteadyLook } from "@/workspace/steady-save";

const subscribeToNothing = () => () => undefined;
const noPendingChunk = () => true;
const reportOwnAttention = (report: PhoneReport) => api.reportOwnAttention(report);

function initialView(): View {
  if (window.location.pathname === "/settings/billing") return "settings";
  const view = new URLSearchParams(window.location.search).get("view");
  // Pilot users land on personal tasks. Old Supervisor links go to the usual front page.
  return view === "workspaces" ? "projects" : "teams";
}

export function App() {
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
      <Suspense
        fallback={
          <>
            <StandaloneWindowBar />
            <StartupScreen />
          </>
        }
      >
        <AppContent />
      </Suspense>
    </ShortcutProvider>
  );
}
function AppContent() {
  const windowChrome = useWindowChrome();
  const [band, setBand] = useState<HTMLElement | null>(null);
  const [botBar, setBotBar] = useState<HTMLElement | null>(null);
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
  const [view, setActiveView] = useState(initialView);
  // The page the bot dock belongs to. Settings hides the dock rather than replacing it, so its
  // launcher and any floating chats come back as they were.
  const [dockView, setDockView] = useState(view);
  if (view !== "settings" && view !== dockView) setDockView(view);
  useEffect(() => {
    const route = initialView();
    preloadRoute(route);
    if (route === "projects") preloadReloadedTerminal();
  }, []);
  const setView = useCallback((destination: View) => {
    if (preloadRoute(destination)) setActiveView(destination);
    else startTransition(() => setActiveView(destination));
  }, []);
  const [pullRequestsView, setPullRequestsView] = useState<PullRequestsView>(allPullRequests);
  const mainScroll = useRef<HTMLElement>(null);
  const [focusedCloudMachineId, setFocusedCloudMachineId] = useState<string | null>(null);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>(() =>
    window.location.pathname === "/settings/billing" ? "billing" : "account",
  );
  const settingsReturnView = useRef<Exclude<View, "settings">>("projects");
  // A direct Teams link also falls back to Workspaces without a pilot account.
  const [teamsByDefault, setTeamsByDefault] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [startedEndpoint, setLocalEndpoint] = useState<{
    readonly user: string;
    readonly endpoint: DaemonEndpoint;
  } | null>(null);
  const [selectionHost, setSelectionHost] = useState<{ scope: string; host: Host } | null>(null);
  const [addingProject, setAddingProject] = useState<"open" | "clone" | null>(null);
  const [folderDraft, setFolderDraft] = useState("");
  const projectDialogTrigger = useRef<HTMLElement | null>(null);
  const cancelProjectDialog = () => {
    setAddingProject(null);
    setFolderDraft("");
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
  // Only the look waits: what `pending` disables is disabled at once, as it always was.
  const busyLook = useSteadyLook(pending);
  const theme = useTheme();
  useSupervisorAttention();
  const colorTheme = useColorThemePreference();
  const corners = useCornerStyle();
  const auth = useAuth(api);
  const {
    unavailable: signInUnavailable,
    apple: appleSignInAvailable,
    configured: signInConfigured,
  } = useSignInOptions(api);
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
  // Bot credits belong to the user. Machine billing belongs to the active organization.
  const billingStatus = useBillingStatus(organizationId ?? "", !!organizationId).data;
  const pilotUser =
    auth.state.status === "signed-in" && auth.state.user.teamPilot ? auth.state.user.id : null;
  const machineBilling =
    !!organizationId && !billingStatus?.waived && billingStatus?.configured !== false;
  const hiddenSettings = useMemo(() => {
    const hidden = new Set<SettingsPage>();
    if (!pilotUser && !machineBilling) hidden.add("billing");
    if (guest) hidden.add("ssh-keys");
    if (!pilotUser) hidden.add("team");
    return hidden;
  }, [guest, pilotUser, machineBilling]);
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
  // The same list the machine switcher reads, from its cache: whether there is more than one machine.
  const machineList = useMachineList(organizationId, !!organizationId);
  useEffect(() => {
    if (!organizationId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void machineList.resource.load(SETTLING_POLL_MS);
    };
    const timer = setInterval(refresh, SETTLING_POLL_MS);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [organizationId, machineList.resource]);
  const otherMachines = !!machineList.data?.some((machine) => machine.status !== "deleted");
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
  const liveWorkspace = connection.workspace;
  const coldTerminal = view === "projects" && !terminalPane.ready();
  const deferredWorkspace = useDeferredValue(coldTerminal ? liveWorkspace : null);
  const hasSelectedTerminal = selectedTabHasTerminal(liveWorkspace);
  // A remote layout edit arrives outside a transition. Keep the same workspace visible
  // until its newly selected terminal can mount, without deferring ordinary chat updates.
  const workspace =
    coldTerminal &&
    liveWorkspace?.epoch === deferredWorkspace?.epoch &&
    liveWorkspace?.machineId === deferredWorkspace?.machineId &&
    hasSelectedTerminal
      ? deferredWorkspace
      : liveWorkspace;
  useEffect(() => {
    if (
      !terminalPane.ready() &&
      liveWorkspace?.projects.some((project) => project.tabs.some(tabHasTerminal))
    ) {
      terminalPane.preload();
    }
  }, [liveWorkspace]);
  const workspaceReady = liveWorkspace !== null && connection.workspaceReady;
  useEffect(() => {
    if (workspaceReady) rememberSelectedTerminal(hasSelectedTerminal);
  }, [workspaceReady, hasSelectedTerminal]);
  const background = useBackgroundTerminals(connection, {
    onReopen: () => {
      terminalPane.preload();
      setView("projects");
    },
    onError: setError,
  });
  const canEdit = connection.state.status === "ready" && connection.workspaceReady && !pending;
  const selection = workspace?.selection;
  const memoryKey = `${selectedMachineId}:${workspace?.epoch}`;
  useEffect(() => {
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
      if (organizationId && machineId && machineId !== "local") {
        try {
          // Through the shared cache, so the machine switcher starts with this list.
          const list = machineListResource(organizationId);
          await list.load(SETTLING_POLL_MS);
          const { data, fetchedAt } = list.getSnapshot();
          const machine = data?.find((m) => m.id === machineId);
          if (machine && machineAvailability(machine, fetchedAt ?? Date.now()) === "connectable")
            host = machineHost(
              machine,
              loadHosts(hostScope).find((h) => h.machineId === machineId),
            );
        } catch {
          /* Fall back to this computer when the saved machine cannot be restored. */
        }
      }
      if (!cancelled) setSelectionHost({ scope: hostScope, host });
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, [hostScope, organizationId, selectionHost]);

  const transport = connection.transport;
  const newWorkspace = useNewWorkspace(transport, finishProjectWelcome);
  const { welcomePrompt, completeProject } = useWelcomePrompt(transport, workspace);
  // Where the in-app Open folder dialog starts, when a folder from the system window failed to open.
  const localSelected = useRef(selectedHost.machineId === "local");
  const openDialog = useRef(addingProject);
  useEffect(() => {
    localSelected.current = selectedHost.machineId === "local";
    openDialog.current = addingProject;
  });
  const [folderStart, setFolderStart] = useState<InAppStart | null>(null);
  // Folders picked in the system window that are still being set up, newest last.
  const opening = useRef<string[]>([]);
  const [openingFolder, setOpeningFolder] = useState(false);
  const openProjectDialog = (mode: "open" | "clone", trigger?: HTMLElement | null, draft = "") => {
    projectDialogTrigger.current = trigger ?? null;
    if (mode === "clone") {
      setFolderDraft(draft);
      return setAddingProject(mode);
    }
    // On this computer in the desktop app, the system's own folder window; elsewhere, the in-app one.
    void openFolder({
      desktop: isTauri(),
      local: selectedHost.machineId === "local",
      start: systemWindowStart(transport?.workspace),
      pick: pickFolder,
      // The same request the in-app dialog's Open button sends, and done when its setup is.
      openPicked: async (directory) => {
        const current = transport?.workspace;
        if (!transport || !current) throw new Error("Could not start project setup");
        const id = crypto.randomUUID();
        // The limit runs from the moment the system window closed, the request included.
        const deadline = Date.now() + SETUP_LIMIT_MS;
        opening.current.push(sameFolder(directory));
        setOpeningFolder(true);
        try {
          await startProject(transport, {
            epoch: current.epoch,
            id,
            mode: "open",
            directory,
            repository: "",
          });
          const projectId = await projectSetupDone(
            transport,
            id,
            Math.max(0, deadline - Date.now()),
          );
          if (localSelected.current) {
            setView("projects");
            completeProject(projectId, draft);
          }
        } finally {
          opening.current = opening.current.filter((folder) => folder !== sameFolder(directory));
          setOpeningFolder(opening.current.length > 0);
        }
      },
      isOpening: (directory) => opening.current.includes(sameFolder(directory)),
      showInApp: (at) => {
        // A failure that comes back later does not take over a dialog opened meanwhile, nor open
        // on another machine chosen meanwhile.
        if (at && (!localSelected.current || openDialog.current)) return;
        setFolderDraft(draft);
        setFolderStart(at ?? null);
        setAddingProject("open");
      },
    });
  };
  const startFromPrompt: WelcomeStart = (action, message, trigger) => {
    if (action === "open" || action === "clone") return openProjectDialog(action, trigger, message);
    setView("projects");
    newWorkspace.startWith((id) => completeProject(id, message, action === "send"));
  };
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
    [transport, memoryKey, setView],
  );
  const openAgent = useCallback(
    (id: string) => {
      // Supervisor's own chat has no place in the app any more.
      if (transport?.agents.some((a) => a.id === id && a.supervisor)) return;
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
    [transport, openPane],
  );
  const openSearch = useCallback(() => setSearchOpen(true), []);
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
  if ((guest || signedIn) && !pilotUser && teamsByDefault) {
    setTeamsByDefault(false);
    if (view === "teams") setActiveView("projects");
  }
  // Schedules and Webhooks are Settings pages, drawn full width beside the settings list.
  const mainView =
    view === "settings" && (settingsPage === "schedules" || settingsPage === "webhooks")
      ? settingsPage
      : view;
  const navigate = (destination: View) =>
    destination === "schedules" || destination === "webhooks"
      ? openSettings(destination)
      : setView(destination);
  const usable = signedIn || guest;
  const [cloudSetup, setCloudSetup] = useState<CloudSetup | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  if (signingIn && signedIn) setSigningIn(false);
  const [openedScope, setOpenedScope] = useState<string | null>(null);
  if (!usable && openedScope !== null) setOpenedScope(null);
  else if (workspace && connection.workspaceReady && openedScope !== hostScope)
    setOpenedScope(hostScope);
  const [shellShown, setShellShown] = useState(false);
  const startupChunk =
    view === "settings"
      ? settings
      : view === "projects" && hasSelectedTerminal
        ? terminalPane
        : undefined;
  const startupChunkSettled = useSyncExternalStore(
    startupChunk?.subscribe ?? subscribeToNothing,
    startupChunk?.settled ?? noPendingChunk,
  );
  // Team rooms and the board live on the control plane. Only machine views need a workspace.
  const needsWorkspace = view !== "settings" && !(signedIn && view === "teams");
  const starting =
    auth.state.status === "restoring" ||
    (!shellShown && !startupChunkSettled) ||
    (usable && !signingIn && needsWorkspace && openedScope !== hostScope && !workspace);
  const [addBot, setAddBot] = useState<AddBotAction | null>(null);
  const [dockReady, setDockReady] = useState(false);
  if (!shellShown && !starting && usable && !signingIn) setShellShown(true);
  useEffect(() => {
    if (starting || !usable || signingIn) return;
    let idle: number | undefined;
    let afterPaint: number | undefined;
    const frame = window.requestAnimationFrame(() => {
      afterPaint = window.requestAnimationFrame(() => {
        // The dock shares the teams bundle. Let a cold chat take input before fetching it.
        const preload = () => {
          setDockReady(true);
          preloadDesktopChunks();
        };
        if (window.requestIdleCallback) {
          idle = window.requestIdleCallback(preload, { timeout: 1000 });
        } else {
          preload();
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (afterPaint !== undefined) window.cancelAnimationFrame(afterPaint);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [starting, usable, signingIn]);
  const setupRecord = useSetupRecord();
  const desktopReady =
    (isTauri() || import.meta.env.DEV) &&
    usable &&
    !starting &&
    !signingIn &&
    connection.workspaceReady &&
    !!workspace;
  const establishedDevice = hasFinishedOrBypassedSetup(setupRecord, !!workspace?.projects.length);
  // Seed the launch before fresh setup can finish, but keep the announcement out of setup.
  const whatsNew = useWhatsNew(desktopReady, establishedDevice);
  const whatsNewReady = desktopReady && establishedDevice;
  const hasWhatsNew = whatsNew.cards.length > 0;
  const [replayingWhatsNew, setReplayingWhatsNew] = useState(false);
  const whatsNewTrigger = useRef<HTMLElement | null>(null);
  const openWhatsNew = (trigger: HTMLElement | null) => {
    whatsNewTrigger.current = trigger;
    setReplayingWhatsNew(true);
  };
  const connectionSettings = () => {
    setOpenedScope(hostScope);
    openSettings("machines");
  };
  useCommand("search", usable && !starting, () => setSearchOpen((open) => !open));
  useCommand("new-project", usable && canEdit && !newWorkspace.busy, startWorkspace);
  useCommand("settings", usable && !starting, () => openSettings(guest ? "appearance" : "account"));
  useCommand("shortcuts", usable && !starting, () => openSettings("shortcuts"));

  // The same splash remains mounted through auth, machine restoration, and the first snapshot.
  // All hooks run above this line, so the connection can finish while the shell stays hidden.
  const [destination, queue] = useState<{
    scope: string;
    machine: string;
    target: Destination;
  } | null>(null);
  const arrive = useEffectEvent(() => {
    queue(null);
    if (destination?.scope === hostScope && destination.machine === selectedMachineId)
      visitHere(destination.target);
  });
  useEffect(() => {
    if (!destination || starting || !usable || signingIn) return;
    // Let the new machine mount its providers before opening a pane or dialog.
    const frame = requestAnimationFrame(() => arrive());
    return () => cancelAnimationFrame(frame);
  }, [destination, hostScope, selectedMachineId, usable, signingIn, starting]);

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
          <StartupScreen
            error={localStartupError}
            {...(signedIn ? { onOpenSettings: connectionSettings } : {})}
            {...(guest ? { onSignIn: () => setSigningIn(true) } : {})}
            {...(pilotUser && needsWorkspace ? { onOpenTeams: () => setView("teams") } : {})}
          />
        ) : auth.state.status !== "signed-in" ? (
          <AuthScreen
            state={auth.state}
            onSignIn={auth.signIn}
            signInUnavailable={signInUnavailable}
            appleAvailable={appleSignInAvailable}
            hasLocalProjects={liveWorkspace?.projects.length !== 0}
            onRetry={() => void auth.refresh()}
            {...(guest
              ? {
                  onBack: () => {
                    setCloudSetup(null);
                    setSigningIn(false);
                  },
                }
              : {})}
          />
        ) : null}
      </ColorThemeProvider>
    );
  }
  const account = auth.state.status === "signed-in" ? auth.state : null;
  const accountOrganization = account ? activeOrganization(account) : undefined;
  const setupOrganization = accountOrganization
    ? { id: accountOrganization.id, name: accountOrganization.name }
    : null;
  const signIn = () => setSigningIn(true);
  const projectSignIn = guest && signInConfigured ? signIn : undefined;
  const execute = async (operation: WorkspaceOperation) => {
    if (
      (operation.kind === "tab.create" ||
        operation.kind === "pane.split" ||
        operation.kind === "pane.configure") &&
      operation.profile !== "chat"
    ) {
      terminalPane.preload();
    }
    // A selection shows at once and is not version-checked, so it never holds up the next action.
    if (operation.kind === "selection.set") return connection.execute(operation);
    const closing = background.closing(operation);
    // The controls this save disables keep their look while it is quick (see `steady-save.ts`).
    holdLookForSave(busyLook);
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
      setError(cause instanceof Error ? cause.message : "Could not update project"),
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
  const selectTab = (projectId: string, tabId: string) => {
    setView("projects");
    command({ kind: "selection.set", projectId, tabId });
  };
  const newChat = async (projectId: string) => {
    const project = workspace?.projects.find((p) => p.id === projectId);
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
  function visitHere(target: Destination) {
    switch (target.kind) {
      case "agent":
        return openAgent(target.id);
      case "pane":
        return openPane(target.pane);
      case "project":
        return target.tab ? selectTab(target.id, target.tab) : selectProject(target.id);
      case "new":
        return startWorkspace();
      case "open":
      case "clone":
        return openProjectDialog(target.kind);
      case "teams":
        return target.then();
      case "resources":
        return setView("resources");
      case "pull-requests":
        setPullRequestsView({
          projectId: target.projectId ?? null,
          repository: target.repository ?? null,
          state: "open",
          pullRequest: null,
        });
        return setView("pull-requests");
    }
  }
  const visit = async (host: Host, target: Destination) => {
    if (host.machineId === selectedMachineId) return visitHere(target);
    if ((await beforeLeaveFiles.current?.()) === false) return;
    saveHost(hostScope, host);
    saveSelectedMachineId(hostScope, host.machineId);
    setSelectionHost({ scope: hostScope, host });
    setAddingProject(null);
    setError(null);
    queue({ scope: hostScope, machine: host.machineId, target });
  };
  const activeProject = workspace?.projects.find(
    (project) => project.id === workspace.selection?.projectId,
  );

  // Collapsed, the sidebar is gone and its toggle and search stay where the open sidebar has
  // them: pinned beside the traffic lights over the window's band, which leaves them room.
  // Without a native title bar they simply lead the band.
  const collapsedToggle = view !== "settings" && sidebarCollapsed && (
    <div className="window-buttons flex shrink-0 items-center gap-0.5">
      <SidebarToggle collapsed onToggle={() => toggleSidebar(false)} className="p-1.5" />
      <SearchButton onOpenSearch={openSearch} />
    </div>
  );
  const teamProps = {
    machine: selectedMachineId,
    machineName: selectedHost.label,
    workspace,
    canEdit: canEdit && !newWorkspace.busy,
    onStartChat: () => {
      const project = activeProject ?? workspace?.projects[0];
      if (!project) return startWorkspace();
      void newChat(project.id).catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not start chat"),
      );
    },
  };
  const titleBarToggle = windowChrome.inset ? null : collapsedToggle || null;
  return (
    <ColorThemeProvider
      connection={connection.transport}
      mode={theme.resolved}
      selection={colorTheme.selection}
      onSelect={colorTheme.select}
    >
      <TerminalConnectionContext value={connection.transport}>
        <TeamProvider
          personalKey={workspace ? channelKey(account?.user.id ?? null, workspace.machineId) : null}
          user={pilotUser}
          onOpen={() => setView("teams")}
          onOpenSettings={(page) => openSettings(page === "usage" ? "billing" : page)}
        >
          <TeamActionRunner machine={selectedMachineId} workspace={workspace} />
          <BackgroundTerminalsContext value={background.actions}>
            <TerminalProfilesContext
              value={{
                profiles: workspace?.terminalProfiles ?? DEFAULT_TERMINAL_PROFILES,
                supported:
                  connection.state.status === "ready" &&
                  !!connection.state.daemon.capabilities?.includes("terminal-profiles"),
              }}
            >
              <FilesProvider
                beforeLeaveRef={beforeLeaveFiles}
                commitOpen={(open) => {
                  if (fileTab.ready() && fileTabLabel.ready()) open();
                  else startTransition(open);
                }}
              >
                <NotificationProvider
                  connection={connection.transport}
                  onOpen={openAgent}
                  reportToPhone={
                    // Chats on this computer have no machine to tell the phone about them.
                    isTauri() && account && selectedHost.machineId === "local"
                      ? reportOwnAttention
                      : undefined
                  }
                >
                  <AgentsProvider connection={connection.transport} onStarted={openAgent}>
                    <FleetProvider
                      key={hostScope}
                      scope={hostScope}
                      account={account?.user.id ?? null}
                      current={selectedHost}
                      local={localEndpoint}
                      machines={machineList.data}
                      fetchedAt={machineList.fetchedAt}
                      connection={connection}
                      canEdit={canEdit && !newWorkspace.busy}
                      visit={visit}
                      report={(reason) =>
                        setError(
                          reason instanceof Error ? reason.message : "Could not update project",
                        )
                      }
                    >
                      <TooltipProvider>
                        <WindowBandContext value={band}>
                          <BotBarContext value={botBar}>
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
                                  hostScope={hostScope}
                                  canEdit={canEdit && !newWorkspace.busy}
                                  onAddProject={startWorkspace}
                                  collapsed={sidebarCollapsed}
                                  onCollapse={() => toggleSidebar(!sidebarCollapsed)}
                                  execute={execute}
                                  onCommand={command}
                                  view={view}
                                  onOpenSettings={() =>
                                    openSettings(guest ? "appearance" : "account")
                                  }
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
                                  onOpenFolder={openProjectDialog}
                                  addBot={addBot}
                                  onViewCloud={manageMachines}
                                  auth={account}
                                  guest={guest}
                                  signInDisabled={signInConfigured === false}
                                  canSetup={connection.workspaceReady && !!workspace}
                                  whatsNew={
                                    whatsNewReady && hasWhatsNew
                                      ? { unread: whatsNew.unread, open: openWhatsNew }
                                      : undefined
                                  }
                                  onSignOut={signOut}
                                  onSignIn={signIn}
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
                              <div className="content-column flex min-w-0 flex-1 flex-col">
                                <header
                                  data-window-band
                                  data-tauri-drag-region={
                                    windowChrome.enabled || windowChrome.inset ? "true" : undefined
                                  }
                                  className="window-band mr-2 box-content flex h-11 shrink-0 items-center gap-2 pt-2 select-none"
                                >
                                  <RevealInline show={!!titleBarToggle} length="slow">
                                    {titleBarToggle}
                                  </RevealInline>
                                  {!(view === "projects" && activeProject) &&
                                    !(view === "teams" && (signedIn || guest)) &&
                                    view !== "pull-requests" && (
                                      <h1
                                        // A Settings page's title; the other pages here draw theirs, and
                                        // what goes with it, themselves.
                                        className={
                                          mainView === "settings"
                                            ? "min-w-0 shrink-0 truncate ds-page-title text-fg-primary"
                                            : "sr-only"
                                        }
                                      >
                                        {view === "settings"
                                          ? settingsNavItemFor(settingsPage).label
                                          : navItemFor(view).label}
                                      </h1>
                                    )}
                                  <div
                                    ref={setBand}
                                    data-tauri-drag-region={
                                      windowChrome.enabled || windowChrome.inset
                                        ? "true"
                                        : undefined
                                    }
                                    className="flex h-full min-w-0 flex-1 items-center"
                                  />
                                  {/* The bots, placed top right (Appearance): never in Settings. */}
                                  <div
                                    ref={setBotBar}
                                    className={cn("contents", view === "settings" && "hidden")}
                                  />
                                  <BandWindowControls
                                    filesShown={view === "projects" && !!activeProject}
                                  />
                                </header>
                                <div
                                  data-content-panel=""
                                  className={cn(
                                    "workspace-surface relative mr-2 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-background shadow-xs last:mb-2",
                                    // Only Resources has the machine status under it, so the others are
                                    // that much taller: the status's one line of 11px text, its
                                    // padding being the margin here (empty-position.ts).
                                    view !== "resources" && "scroll-pb-[calc(11px*1.5)]",
                                  )}
                                >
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
                                  <main ref={mainScroll} className="min-h-0 flex-1 overflow-auto">
                                    {mainView === "settings" ? (
                                      <BandTitleContext
                                        value={settingsNavItemFor(settingsPage).label}
                                      >
                                        <settings.Component
                                          key={workspace?.machineId ?? endpoint?.url}
                                          page={settingsPage}
                                          machineBilling={machineBilling}
                                          onOpenLocalFolder={() => openProjectDialog("open")}
                                          onCloudSignIn={(choice) => {
                                            setCloudSetup(choice);
                                            signIn();
                                          }}
                                          machines={{
                                            initialSetup: cloudSetup,
                                            onSetupOpened: () => setCloudSetup(null),
                                            onSelectLocal: () => selectMachine(LOCAL_HOST),
                                            onOpenResources: () => setView("resources"),
                                            canOpen: (machine) =>
                                              machineAvailability(
                                                machine,
                                                machineList.fetchedAt ?? Date.now(),
                                              ) === "connectable",
                                            onOpen: async (machine) =>
                                              selectMachine(machineHost(machine)),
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
                                      </BandTitleContext>
                                    ) : view === "teams" && (signedIn || guest) ? (
                                      <teamPage.Component
                                        key={
                                          auth.state.status === "signed-in"
                                            ? auth.state.user.id
                                            : "guest"
                                        }
                                        {...teamProps}
                                      />
                                    ) : mainView === "schedules" ? (
                                      <schedules.Component
                                        key={workspace?.machineId ?? endpoint?.url}
                                        workspace={workspace}
                                        connected={
                                          connection.workspaceReady &&
                                          connection.state.status === "ready"
                                        }
                                        connectionFailed={connection.failed}
                                        onOpenFolder={() => openProjectDialog("open")}
                                        onOpenAgent={openAgent}
                                      />
                                    ) : mainView === "webhooks" ? (
                                      <webhooks.Component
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
                                      <pullRequests.Component
                                        key={workspace?.machineId ?? endpoint?.url}
                                        workspace={workspace}
                                        connected={
                                          connection.workspaceReady &&
                                          connection.state.status === "ready"
                                        }
                                        connectionFailed={connection.failed}
                                        canOpenFolder={canEdit && !newWorkspace.busy}
                                        onOpenFolder={openProjectDialog}
                                        view={pullRequestsView}
                                        scrollContainer={mainScroll}
                                        onNavigate={setPullRequestsView}
                                        onOpenChat={openAgent}
                                      />
                                    ) : view === "projects" ? (
                                      workspace ? (
                                        <WelcomePromptContext value={welcomePrompt}>
                                          <ProjectWorkspace
                                            onSignIn={projectSignIn}
                                            onPaneFocus={(paneId) => {
                                              if (selection?.tabId)
                                                lastPanes.current.set(
                                                  `${memoryKey}:${selection.tabId}`,
                                                  paneId,
                                                );
                                            }}
                                            focusRequest={paneFocus}
                                            workspace={workspace}
                                            connected={
                                              connection.state.status === "ready" &&
                                              connection.workspaceReady
                                            }
                                            canEdit={
                                              canEdit && !newWorkspace.busy && !openingFolder
                                            }
                                            onCommand={command}
                                            execute={execute}
                                            onWelcomeStart={startFromPrompt}
                                          />
                                        </WelcomePromptContext>
                                      ) : (
                                        <StartupScreen
                                          embedded
                                          error={localStartupError}
                                          {...(guest
                                            ? { onSignIn: signIn }
                                            : { onOpenSettings: connectionSettings })}
                                        />
                                      )
                                    ) : (
                                      <ResourcesView />
                                    )}
                                  </main>
                                  {(signedIn || guest) && (dockReady || dockView === "teams") && (
                                    <Activity mode={view === "settings" ? "hidden" : "visible"}>
                                      <Suspense fallback={null}>
                                        <workspaceBotDock.Component
                                          key={dockView}
                                          onAddBotChange={setAddBot}
                                          {...teamProps}
                                          // A full bot chat opens on Teams; its way back to this page.
                                          returnHere={
                                            dockView === "teams"
                                              ? undefined
                                              : () => setView(dockView)
                                          }
                                          onTeams={dockView === "teams"}
                                          // Each keeps its own floating chats: a project chat is one
                                          // page, and Teams knows its own (Tasks, each channel).
                                          page={
                                            dockView === "projects"
                                              ? `chat:${selection?.tabId ?? selection?.projectId ?? ""}`
                                              : dockView
                                          }
                                        />
                                      </Suspense>
                                    </Activity>
                                  )}
                                </div>
                                {view === "resources" && (
                                  <ResourceStatus
                                    connection={connection.transport}
                                    state={connection.state}
                                    reconnecting={connection.link === "reconnecting"}
                                    machine={selectedHost.label}
                                  />
                                )}
                              </div>
                              <FilesSidebar
                                project={view === "projects" ? activeProject : undefined}
                              />
                            </div>
                            {openingFolder && selectedHost.machineId === "local" && (
                              // The in-app dialog's own words while a project sets up, in the notice a new
                              // workspace's error uses, from the system window closing to the workspace.
                              <div
                                role="status"
                                className="fixed top-14 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-md ds-glass p-3 text-ui duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
                              >
                                <LoaderCircle
                                  aria-hidden="true"
                                  className="size-ds-icon-sm animate-spin motion-reduce:animate-none"
                                />
                                <span>Setting up your project…</span>
                              </div>
                            )}
                            {newWorkspace.error && (
                              <div
                                role="alert"
                                className="fixed top-14 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-md ds-glass p-3 text-ui duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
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
                                // Named only when there are other machines it could be confused with.
                                machineName={
                                  otherMachines
                                    ? selectedHost.machineId === "local"
                                      ? // Inside the title's sentence: "Open folder on this computer".
                                        "this computer"
                                      : selectedHost.label
                                    : undefined
                                }
                                mode={addingProject}
                                start={addingProject === "open" ? folderStart : null}
                                onClose={cancelProjectDialog}
                                onAdded={(projectId) => {
                                  completeProject(projectId, folderDraft);
                                  setFolderDraft("");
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
                              onWelcomeSignIn={projectSignIn}
                              onWelcomeStart={startFromPrompt}
                              onOpenFolder={() => openProjectDialog("open")}
                              onClone={() => openProjectDialog("clone")}
                              onNewWorkspace={startWorkspace}
                              newWorkspaceBusy={newWorkspace.busy}
                              openingFolder={openingFolder}
                              newWorkspaceError={newWorkspace.error}
                              onSelectProject={selectProject}
                              onNewChat={newChat}
                              onShowChat={(projectId, tabId) => {
                                if (projectId && tabId) selectTab(projectId, tabId);
                              }}
                            />
                            {whatsNewReady &&
                              (hasWhatsNew &&
                              (replayingWhatsNew || whatsNew.mode === "walkthrough") ? (
                                <Walkthrough
                                  version={APP_VERSION}
                                  cards={whatsNew.cards}
                                  onClose={() => {
                                    dismissWhatsNew(true);
                                    setReplayingWhatsNew(false);
                                  }}
                                  returnFocus={() =>
                                    whatsNewTrigger.current ??
                                    document.querySelector<HTMLElement>("[data-whats-new-account]")
                                  }
                                />
                              ) : whatsNew.mode === "toast" ? (
                                <UpdatedToast
                                  version={APP_VERSION}
                                  onDismiss={() => dismissWhatsNew(false)}
                                />
                              ) : null)}
                            <WorkspaceSearch
                              key={`${hostScope}:${memoryKey}`}
                              activeProjectId={selection?.projectId}
                              canSelectProject={canEdit}
                              projects={workspace?.projects ?? []}
                              onSelectProject={selectProject}
                              onSelectPane={openPane}
                              open={searchOpen}
                              onOpenChange={setSearchOpen}
                              onNavigate={navigate}
                              onManageMachines={manageMachines}
                              onReconnect={connection.reconnectNow}
                              canReconnect={
                                connection.state.status === "disconnected" ||
                                connection.state.status === "error"
                              }
                              onSetTheme={theme.setPreference}
                              onSignOut={signOut}
                            />
                          </BotBarContext>
                        </WindowBandContext>
                      </TooltipProvider>
                    </FleetProvider>
                  </AgentsProvider>
                </NotificationProvider>
              </FilesProvider>
            </TerminalProfilesContext>
          </BackgroundTerminalsContext>
        </TeamProvider>
      </TerminalConnectionContext>
    </ColorThemeProvider>
  );
}
