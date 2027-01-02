import { setPageActions } from "@/window/band";
import { EmptyState } from "@/components/ui/empty-state";
import { MachineIcon } from "@/machines/machine-icon";
import { MobileFleet, IndexedProjects } from "./fleet";
import { SharedWithMe } from "@/team/shared-with-me";
import type { Destination } from "@/machines/fleet-context";
import type { Host } from "@/workspace/machines";
import { channelKey } from "@/personal/channels";
import { TeamProvider } from "@/team/provider";
import { TeamConversations, TeamNav, TeamTitle } from "@/team/sidebar";
import { TeamActionRunner } from "@/team/runner";
import { TeamPage, WorkspaceBotDock } from "@/team/page";
import { SchedulesPage } from "@/schedules/page";
import { WebhooksPage } from "@/webhooks/page";
import { PullRequestsNav } from "@/pull-requests/nav";
import { PullRequestsPage } from "@/pull-requests/page";
import { allPullRequests, type PullRequestsView } from "@/pull-requests/view";
import { ColorThemeProvider } from "@/theme/color-theme-provider";
import { useSupervisorAttention } from "@/team/supervisor-attention";
import { connectionRefusal, machineAvailability } from "@concors/client-core";
import { ConnectionLine } from "@/daemon/connection-line";
import { awayNotice, lastingRefusal, type Away } from "./away-notice";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { holdLookForSave, useSteadyLook } from "@/workspace/steady-save";
import {
  FolderOpen,
  LoaderCircle,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  CircleAlert,
} from "lucide-react";
import { DisconnectedError, type DaemonConnection } from "@concors/daemon-client";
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
import { ManageTerminalsDialog } from "@/terminal/session-list";
import { useBackgroundTerminals } from "@/terminal/use-background-terminals";
import { DEFAULT_TERMINAL_PROFILES } from "@concors/protocol";
import { AgentsProvider } from "@/agents/state";
import {
  CompactLayoutContext,
  PANE_TOUCH_EVENT,
  PaneAsideContext,
  SlimComposerContext,
  PaneVisibilityContext,
} from "@/components/compact-layout";
import { NotificationProvider } from "@/notifications/provider";
import { setNotificationPreferences } from "@/notifications/preferences";
import { MobileWorkspaceTree } from "./workspace-tree";
import { PaneMenuItems, WorkspaceActions, type TabStep } from "./workspace-actions";
import { ChatMenuProvider } from "./chat-menu";
import { ChatPane } from "@/agents/chat";
import { AgentDraftScopeContext } from "@/agents/draft";
import { MachineReachableContext } from "@/agents/context";
import { TerminalPane } from "@/terminal/terminal-pane";
import { ProjectSetupDialog } from "@/workspace/project-setup-dialog";
import { NewWorkspaceMenu } from "@/workspace/new-workspace-menu";
import { recentlyClosed } from "@/workspace/closed-workspaces";
import { useNewWorkspace } from "@/workspace/use-new-workspace";
import { SidebarSection } from "@/components/sidebar-section";
import { NewTabMenu } from "@/workspace/new-tab-menu";
import { ResumeChatDialog } from "@/agents/resume-chat";
import { nextWorkspaceTabName } from "@concors/protocol";
import { WorkspaceSearch } from "@/search/workspace-search";
import { MobileAccountMenu } from "@/components/account-menu";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import { embeddedConnection, getHostState, hostAction, subscribeHost } from "./bridge";
import { LINK_FAILED_EVENT } from "./external";
import { rememberedChat, resolveMobileSelection, projectPanes, projectTarget } from "./selection";
import {
  headerSharesStatusBar,
  placePane,
  shownPanes,
  sideNames,
  useDockedSidebarWidth,
  usePaneColumns,
  sideClock,
  useHeaderTabs,
  useClockStrip,
  useUnfoldedPhone,
  type PaneRow,
} from "./docked";
import { useSidebarGesture } from "./sidebar-gesture";
import { SettingsDrawer } from "./settings-drawer";
import { MobileTabStrip } from "./tab-strip";
import { ChatMore, Places } from "./places";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { MobileFiles, MobileFilesProvider } from "./files";
import { fileScope, useFiles } from "@/files/context";
import { ProjectFileLinks } from "@/files/provider";
import { preloadCodeEditor } from "@/files/editor-loader";
import { TabVisibility } from "@/workspace/tab-visibility";
import { MobileWorkspacePicker } from "./workspace-picker";
import { MobileOrganizationPicker } from "./organization-picker";
import type { SettingsPage } from "@/settings/navigation";
import { NativeSurfaces } from "./native-surfaces";
import { NativeHeaderButton } from "./native-header-button";
import { useHostCollapsedWorkspaces } from "./collapsed-workspaces";
import { FollowUpPreferencesContext } from "@/agents/follow-ups";
import { ResourceStatus } from "@/host/resource-status";
import { ResourcesView } from "@/host/resources-view";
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
    const corner = () =>
      document.documentElement.toggleAttribute(
        "data-status-corner",
        headerSharesStatusBar(window.innerWidth, host?.safeArea?.top ?? 0),
      );
    corner();
    window.addEventListener("resize", corner);
    return () => window.removeEventListener("resize", corner);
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
      Opening your project…
    </p>
  );
}
function MobileWorkspace({ host }: { host: MobileState }) {
  // One replica per machine, made when the machine first connects and kept while it reconnects:
  // a new one starts with no agents or messages, which blanked the chat until they loaded again.
  const [held, setHeld] = useState<{
    machineId: string | null;
    speakThrough: (connectionId: string | null) => void;
    connection: DaemonConnection;
  } | null>(null);
  if (held ? held.machineId !== host.machineId : !!host.connectionId) {
    let current = host.connectionId;
    setHeld(
      host.connectionId
        ? {
            machineId: host.machineId,
            speakThrough: (connectionId) => {
              current = connectionId;
            },
            connection: embeddedConnection(() => current),
          }
        : null,
    );
  }
  const connection = held?.machineId === host.machineId ? held.connection : null;
  const speakThrough = connection ? held?.speakThrough : undefined;
  return (
    <TerminalConnectionContext value={connection}>
      <MachineReachableContext value={!host.verifying}>
        <MobileFilesProvider direct={host.direct}>
          <MobileWorkspaceContent host={host} connection={connection} speakThrough={speakThrough} />
        </MobileFilesProvider>
      </MachineReachableContext>
    </TerminalConnectionContext>
  );
}
/** How many projects keep their sides; the preferences are sent whole on every change. */
const MAX_SAVED_SIDES = 50;

function MobileWorkspaceContent({
  host,
  connection,
  speakThrough,
}: {
  host: MobileState;
  connection: DaemonConnection | null;
  /** Names which of the native host's sockets the replica speaks through; it changes on a reconnect. */
  speakThrough: ((connectionId: string | null) => void) | undefined;
}) {
  const files = useFiles();
  // Docked, the sidebar stays beside the chat and is never opened over it. Collapsed, it leaves
  // the chat the whole screen until its toggle brings it back: it does not open as a drawer.
  const dockedWidth = useDockedSidebarWidth();
  const [collapsed, setCollapsed] = useState(false);
  const docked = dockedWidth !== null && !collapsed;
  const [sidebarRequested, setSidebarOpen] = useState(false);
  // The drawer is a phone's: where the sidebar can dock it never opens, collapsed or not.
  const sidebarOpen = sidebarRequested && dockedWidth === null;
  // A request made on one side of the fold must not open the sidebar on the other.
  const [wasDockable, setWasDockable] = useState(dockedWidth !== null);
  if (wasDockable !== (dockedWidth !== null)) {
    setWasDockable(dockedWidth !== null);
    setSidebarOpen(false);
  }
  const showSidebar = () => (dockedWidth === null ? setSidebarOpen(true) : setCollapsed(false));
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** A full-height page over the workspace; Pull requests may show one workspace. */
  const [route, setPage] = useState<
    | { kind: "teams" }
    | { kind: "schedules" }
    | { kind: "webhooks" }
    | { kind: "pull-requests"; view: PullRequestsView }
    | null
    | undefined
  >(() =>
    host.target.view === "workspaces" ||
    host.target.projectId ||
    host.target.tabId ||
    host.target.paneId ||
    host.target.sessionId ||
    host.direct
      ? null
      : undefined,
  );
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("account");
  const [searchOpen, setSearchOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [addingProject, setAddingProject] = useState<"open" | "clone" | null>(null);
  // The sidebar's "+" sheet, which the header's workspace switcher also opens.
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A link the host would not open says why, over whatever is showing: a file's preview has links
  // too. Its own toast, since the notice's Retry reconnects the machine and would not open a link.
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkErrorShown, setLinkErrorShown] = useState(false);
  useEffect(() => {
    const failed = (event: Event) => {
      setLinkError((event as CustomEvent<string>).detail);
      setLinkErrorShown(true);
    };
    window.addEventListener(LINK_FAILED_EVENT, failed);
    return () => window.removeEventListener(LINK_FAILED_EVENT, failed);
  }, []);
  useEffect(() => {
    if (!linkErrorShown) return;
    const timer = setTimeout(() => setLinkErrorShown(false), 6000);
    return () => clearTimeout(timer);
  }, [linkErrorShown, linkError]);
  const [pending, setPending] = useState(false);
  // Only the look waits: what `pending` disables is disabled at once, as it always was.
  const busyLook = useSteadyLook(pending);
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
  const [drawerWidth, setWidth] = useState(() => Math.min(320, window.innerWidth * 0.84));
  const width = dockedWidth ?? drawerWidth;
  const sidebar = useRef<HTMLElement>(null);
  const pullRequestsScroll = useRef<HTMLDivElement>(null);
  const workspace = replica?.machineId === host.machineId ? replica.workspace : null;
  // A socket still being checked after a return to the app stays ready here: only the chat holds
  // Send for it, through MachineReachableContext. Treating it as a disconnect would close open
  // editors, and their unsaved changes, every time the app comes back.
  const ready = host.phase === "ready" && connection?.state.status === "ready" && !!workspace;
  const canEdit = !!ready && !pending;
  // As on desktop, a reconnect that settles within two seconds never flashes a notice, and a
  // machine away for a minute is out of reach.
  const [away, setAway] = useState<Away>("briefly");
  const reconnecting = !!workspace && !ready;
  const connectionFailed =
    host.phase === "error" || host.phase === "paused" || (reconnecting && away !== "briefly");
  // Whether the machine could not be reached and no project has arrived since. Retries pass
  // through "connecting", so this holds across them instead of flashing a spinner between failures.
  const [unreachable, setUnreachable] = useState(false);
  if (workspace ? unreachable : !unreachable && (host.phase === "error" || host.phase === "paused"))
    setUnreachable(!workspace);
  useEffect(() => {
    if (!reconnecting) return;
    const timers = [
      setTimeout(() => setAway("reconnecting"), 2_000),
      setTimeout(() => setAway("unreachable"), 60_000),
    ];
    return () => {
      timers.forEach(clearTimeout);
      setAway("briefly");
    };
  }, [reconnecting]);
  // Something was asked of a machine that is away: the line says so at once, with no error of its own.
  const [asked, setAsked] = useState(false);
  if (asked && !reconnecting) setAsked(false);
  const fail = useCallback((cause: unknown, fallback: string) => {
    if (cause instanceof DisconnectedError) setAsked(true);
    else setError(cause instanceof Error ? cause.message : fallback);
  }, []);
  // Each retry passes through "reconnecting", so what stopped the connection holds until it ends.
  const [refusal, setRefusal] = useState<string | null>(null);
  const retryingHost = host.phase === "connecting" || host.phase === "reconnecting";
  if (!retryingHost && refusal !== lastingRefusal(host)) setRefusal(lastingRefusal(host));
  const draftScope = useMemo(() => ({ machineId: host.machineId }), [host.machineId]);
  const openPullRequests = (projectId?: string, repository?: string, number?: number) => {
    setPage({
      kind: "pull-requests",
      view: projectId
        ? {
            projectId,
            repository: repository ?? null,
            state: "open",
            pullRequest:
              repository && number
                ? { projectId, repository, number, machine: host.machineId ?? undefined }
                : null,
          }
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
  // Only decide the default route once a live layout can verify the bookmark.
  // Explicit navigation (including a notification or a tap on Tasks) always wins.
  const resume =
    route === undefined && workspace && !picked
      ? rememberedChat(workspace, host.lastChatTarget ?? host.lastTarget)
      : null;
  const page =
    route === undefined
      ? resume || !host.me?.user.teamPilot
        ? null
        : { kind: "teams" as const }
      : route;
  // A page opened over the resumed chat (Tasks, say) ends the default route, but nothing was picked
  // yet: going back to the project returns to that chat, not to the tab the machine last had open.
  const [resumed, setResumed] = useState<{ machineId: string; target: MobileTarget } | null>(null);
  if (
    resume?.tab &&
    resume.pane &&
    host.machineId &&
    (resumed?.machineId !== host.machineId || resumed.target.paneId !== resume.pane.id)
  )
    setResumed({
      machineId: host.machineId,
      target: { projectId: resume.project.id, tabId: resume.tab.id, paneId: resume.pane.id },
    });
  // An error that has stopped retrying, such as revoked access, keeps its own words.
  const refused = !!connectionRefusal(host);
  const blank = !workspace && !!host.machineId && !page;
  const offline = unreachable && !refused && blank;
  // Nothing will change by itself, so no spinner and no Retry: only what stopped it.
  const stopped = refused && blank;
  // A Retry that fails again looks like a dead tap unless the button says it is trying.
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying) return;
    const timer = setTimeout(() => setRetrying(false), 1_500);
    return () => clearTimeout(timer);
  }, [retrying]);
  const machine = host.machines.find((item) => item.id === host.machineId);
  // A blank screen says it itself, in place of a line over nothing.
  const notice =
    blank || !(reconnecting || unreachable || refusal)
      ? null
      : awayNotice(machine?.name ?? "your machine", {
          phase: host.phase,
          refusal,
          away: unreachable ? "unreachable" : away,
          asked,
        });
  // Over a machine in use, or one that is away, a list that failed to load is asked for again quietly.
  const listFailure = workspace || notice || offline || stopped ? null : host.message;
  const selected =
    resume ??
    (workspace
      ? resolveMobileSelection(
          workspace,
          picked
            ? local.target
            : resumed?.machineId === host.machineId
              ? resumed.target
              : (host.lastTarget ?? {}),
        )
      : null);
  const { project, tab, pane } = selected ?? { project: null, tab: null, pane: null };
  // Unfolded, the project's panes sit side by side instead of one at a time behind their tabs.
  const columns = usePaneColumns(dockedWidth);
  // An unfolded phone picks its project in the docked sidebar: the header keeps only the tabs.
  const unfolded = useUnfoldedPhone();
  // The chat's own layout follows it too (mobile.css).
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-unfolded-phone", unfolded);
    return () => document.documentElement.removeAttribute("data-unfolded-phone");
  }, [unfolded]);
  // A folded phone held upright with the clock down its side: one header row above the clock, the
  // project's buttons under it (mobile.css), and the project picked in the sidebar.
  const strip = useClockStrip(host?.safeArea?.right ?? 0);
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-clock-strip", strip);
    return () => document.documentElement.removeAttribute("data-clock-strip");
  }, [strip]);
  // With the clock down the side, the buttons stand under it and there is no bar over the chat:
  // the tabs and New tab are the sidebar's.
  const clockAside = sideClock(host?.safeArea?.right ?? 0);
  // A phone has no column beside its clock: its buttons keep their one row under the status bar and
  // the chat scrolls under them. The project and its tabs are the sidebar's there too.
  const floating = dockedWidth === null && !clockAside;
  const bare = clockAside || floating;
  // A closed Duo keeps files, changes, messages and Share behind "…" either way up: on its side the
  // screen is too short for anything to stand over the chat's top.
  const more = strip || (clockAside && !unfolded);
  const besideSidebar = docked && !files.sidebar.open ? dockedWidth : 0;
  const headerTabs = useHeaderTabs(unfolded, besideSidebar, host?.safeArea?.top ?? 0);
  const paneEntries = project ? projectPanes(project) : [];
  const [row, setRow] = useState<PaneRow & { projectId?: string | undefined }>({ shown: [] });
  // The sides are kept with the phone's preferences, a project at a time, so they come back after
  // another project, a fold or a restart. A row that is narrower than the screen now (folded, or
  // another project's) says nothing about them.
  const savedSides = project ? host.preferences.paneSides?.[project.id] : undefined;
  const ownRow = row.projectId === project?.id;
  const previousRow: PaneRow =
    ownRow && row.shown.length >= Math.min(columns, paneEntries.length)
      ? row
      : {
          shown: savedSides?.shown ?? [],
          placed: savedSides?.placed,
          selected: ownRow ? row.selected : undefined,
        };
  const shownIds = shownPanes(
    paneEntries.map((item) => ({ id: item.pane.id, chat: item.pane.profile === "chat" })),
    pane?.id,
    previousRow,
    columns,
  );
  const placedIds = (previousRow.placed ?? []).filter((id) => shownIds.includes(id));
  if (
    shownIds.join() !== row.shown.join() ||
    pane?.id !== row.selected ||
    project?.id !== row.projectId
  )
    setRow({ shown: shownIds, selected: pane?.id, placed: placedIds, projectId: project?.id });
  const sidesProject = shownIds.length > 1 ? project?.id : undefined;
  const sidesKey = `${shownIds.join()}|${placedIds.join()}`;
  useEffect(() => {
    const preferences = getHostState()?.preferences;
    if (!sidesProject || !preferences) return;
    const [shown = "", placed = ""] = sidesKey.split("|");
    const saved = preferences.paneSides?.[sidesProject];
    if (saved && saved.shown.join() === shown && saved.placed.join() === placed) return;
    // The project just used goes last, and the ones used longest ago make room.
    const { [sidesProject]: _, ...others } = preferences.paneSides ?? {};
    const kept = Object.entries(others).slice(-(MAX_SAVED_SIDES - 1));
    hostAction({
      kind: "preferences",
      preferences: {
        ...preferences,
        paneSides: {
          ...Object.fromEntries(kept),
          [sidesProject]: { shown: shown.split(","), placed: placed ? placed.split(",") : [] },
        },
      },
    });
  }, [sidesProject, sidesKey]);
  const shown = shownIds.flatMap((id) => paneEntries.find((item) => item.pane.id === id) ?? []);
  const remembered = useRef<string | null>(null);
  useEffect(() => {
    if (!picked || local.target.sessionId || !host.machineId || !project || !tab || !pane) return;
    const sessionId = pane.profile === "chat" ? (pane.sessionId ?? undefined) : undefined;
    const key = `${host.machineId}:${project.id}:${tab.id}:${pane.id}:${sessionId ?? ""}`;
    if (remembered.current === key) return;
    remembered.current = key;
    void hostAction({
      kind: "remember-target",
      target: {
        machineId: host.machineId,
        projectId: project.id,
        tabId: tab.id,
        paneId: pane.id,
        sessionId,
      },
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
  const openFiles = () => {
    preloadCodeEditor();
    files.select(scope, null);
    files.sidebar.setOpen(true);
  };
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  // Where the sidebar docks, the same swipe collapses and expands it instead of opening a drawer.
  const gesture = useSidebarGesture(
    dockedWidth === null ? sidebarOpen : docked,
    dockedWidth === null ? setSidebarOpen : (open) => setCollapsed(!open),
    width,
    { direction: 1, enabled: !files.sidebar.open, beside: dockedWidth !== null },
  );
  // The panels are one strip, sidebar then chat then Files: a swipe left closes the sidebar first.
  const filesGesture = useSidebarGesture(files.sidebar.open, files.sidebar.setOpen, viewportWidth, {
    direction: -1,
    enabled: !sidebarOpen && (files.sidebar.open || !docked),
    protectInputs: true,
  });
  // Under the finger, and until it has settled, the chat slides over the sidebar at the width
  // it had, and changes width only once let go: a swipe taken back never reflows it.
  const sliding = !docked || gesture.dragging || gesture.settle !== undefined;
  useEffect(() => {
    const swipe = (event: Event) => {
      const right = (event as CustomEvent<string>).detail === "right";
      if (files.sidebar.open) {
        if (right) files.sidebar.setOpen(false);
      } else if (sidebarOpen) {
        if (!right) setSidebarOpen(false);
      } else if (right) {
        if (dockedWidth === null) setSidebarOpen(true);
        else setCollapsed(false);
      } else if (docked) setCollapsed(true);
      else files.sidebar.setOpen(true);
    };
    document.addEventListener("concors-native-swipe", swipe);
    return () => document.removeEventListener("concors-native-swipe", swipe);
  }, [files.sidebar, sidebarOpen, dockedWidth, docked]);
  useEffect(() => {
    const resize = () => {
      setWidth(Math.min(320, window.innerWidth * 0.84));
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useSupervisorAttention();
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
    return () => {
      current = false;
      offWorkspace();
      offState();
      connection.disconnect();
    };
  }, [connection, host.machineId]);
  useEffect(() => {
    if (!connection || !speakThrough || !host.connectionId) return;
    let current = true;
    speakThrough(host.connectionId);
    void connection.connect().catch((cause: unknown) => {
      if (current) fail(cause, "Could not open project");
    });
    return () => {
      current = false;
      speakThrough(null);
      // The next socket picks up what is still waiting, as on desktop.
      connection.disconnect({ reconnecting: true });
    };
  }, [connection, speakThrough, host.connectionId, fail]);
  const targetKey = JSON.stringify(host.target);
  const handledTarget = useRef<string | null>(null);
  useEffect(() => {
    if (handledTarget.current === targetKey) return;
    const target = JSON.parse(targetKey) as MobileTarget;
    if (!target.machineId) return;
    if (host.direct ? !host.machineId : !host.machines.length) return;
    if (
      host.direct
        ? host.machineId !== target.machineId
        : !host.machines.some((machine) => machine.id === target.machineId)
    ) {
      // An external native notification/deep link is an imperative navigation event.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError(
        host.direct
          ? "This link belongs to a different desktop daemon."
          : "This session's machine is not available in your current organization.",
      );
      return;
    }
    handledTarget.current = targetKey;
    // A linked machine that is off is not an error to dismiss: with no machine open the screen
    // says so itself, and opens it once it is back.
    const linked = host.machines.find((machine) => machine.id === target.machineId);
    const waits =
      !host.direct && !host.machineId && !!linked && machineAvailability(linked) !== "connectable";
    if (host.machineId !== target.machineId && !waits)
      void hostAction({ kind: "select-machine", machineId: target.machineId }).catch(
        (cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Could not open session"),
      );
    setLocal({ machineId: target.machineId, target });
    if (
      target.view === "workspaces" ||
      target.projectId ||
      target.tabId ||
      target.paneId ||
      target.sessionId
    )
      setPage(null);
  }, [targetKey, host.machines, host.machineId, host.direct]);
  // An initial project editor needs one foreground relay. Others stay indexed.
  // With no machine picked yet, the first one that can be reached is opened. Until it is, the
  // screen is loading, not empty: its projects are still to come.
  // A link names its machine, so only that one is opened for it: at once by the effect above, or
  // here when it was off at the time and has since come back.
  const firstMachine =
    !host.machineId && host.capabilities.remoteAccess
      ? (host.machines.find(
          (m) =>
            (!host.target.machineId || m.id === host.target.machineId) &&
            machineAvailability(m) === "connectable",
        ) ?? null)
      : null;
  // The machine whose projects are still to come, for the screens that would otherwise read as
  // empty while it is reached.
  const connectingTo =
    host.capabilities.remoteAccess && (host.machineId || firstMachine) && !workspace
      ? ((firstMachine ?? host.machines.find((machine) => machine.id === host.machineId))?.name ??
        "your machine")
      : undefined;
  const firstMachineId = firstMachine?.id;
  // Machines are listed and none can be opened. That is not an empty phone either: its projects
  // are on a machine that is off, so say which, not "Open a project". The list is read again every
  // few seconds, and a machine that is back is opened by the effect below without a tap.
  // A link to a machine that is off says so too, even with another machine online: that one is
  // offered, never opened in the link's place.
  const online = host.machines.find((machine) => machineAvailability(machine) === "connectable");
  // A remembered machine can already be selected when a link reopens. Give it the same
  // recovery controls as a fresh link, without changing machines or retrying revoked access.
  const waitingFor = host.waitingForMachine ? host.machineId : null;
  const linked = host.machines.find(
    (machine) => machine.id === (waitingFor ?? host.target.machineId),
  );
  const linkedDown = linked && linked !== online && machineAvailability(linked) !== "connectable";
  const downMachine = linkedDown
    ? linked
    : host.machines.length === 1
      ? host.machines[0]
      : undefined;
  const starting = !!downMachine && machineAvailability(downMachine) === "provisioning";
  const unavailable =
    !host.direct &&
    (!host.machineId || (waitingFor && linkedDown)) &&
    host.capabilities.remoteAccess &&
    host.machines.length > 0 &&
    (linkedDown || !online) &&
    !workspace
      ? downMachine
        ? `${downMachine.name} is ${starting ? "starting up" : "offline"}`
        : "No machine is online"
      : null;
  // One other machine online is opened by name; with several, the person picks in Settings.
  const others = linkedDown
    ? host.machines.filter((machine) => machineAvailability(machine) === "connectable")
    : [];
  const otherMachine = others.length === 1 ? others[0] : undefined;
  useEffect(() => {
    if (firstMachineId)
      void hostAction({ kind: "select-machine", machineId: firstMachineId }).catch(() => undefined);
  }, [firstMachineId]);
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
  // The selected pane is the one being typed in. A touch selects it below; these cover what a touch
  // on the web page does not: the native composer, which takes its taps itself and only marks its
  // form expanded or reports a control pressed, and a shortcut that selects a shown pane while the keyboard is in another.
  const [panesElement, setPanesElement] = useState<HTMLElement | null>(null);
  const projectId = project?.id;
  const selectedPaneId = pane?.id;
  const selectPane = useEffectEvent((paneId: string) => {
    const item = paneEntries.find((entry) => entry.pane.id === paneId);
    if (projectId && item && paneId !== selectedPaneId)
      select({ projectId, tabId: item.tab.id, paneId });
  });
  useEffect(() => {
    const root = panesElement;
    if (!root) return;
    const typedIn = (target: Node | null) => {
      const column =
        target instanceof Element ? target.closest<HTMLElement>(".mobile-pane-column") : null;
      if (column?.dataset.paneId) selectPane(column.dataset.paneId);
    };
    const observer = new MutationObserver((records) => {
      for (const record of records)
        if ((record.target as Element).getAttribute("data-expanded") === "true")
          typedIn(record.target);
    });
    observer.observe(root, { subtree: true, attributeFilter: ["data-expanded"] });
    const touched = (event: Event) => typedIn(event.target as Node | null);
    root.addEventListener(PANE_TOUCH_EVENT, touched);
    return () => {
      observer.disconnect();
      root.removeEventListener(PANE_TOUCH_EVENT, touched);
    };
  }, [panesElement]);
  // Which pane the keyboard was last in. Picking a tab moves focus to the tab's button, so the
  // pane it left is remembered until focus goes somewhere that is neither a pane nor the tabs.
  const typingIn = useRef<string | null>(null);
  useEffect(() => {
    const focus = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const column = target?.closest<HTMLElement>(".mobile-pane-column");
      if (column) typingIn.current = column.dataset.paneId ?? null;
      else if (!target?.closest(".mobile-tab-strip")) typingIn.current = null;
    };
    document.addEventListener("focusin", focus);
    return () => document.removeEventListener("focusin", focus);
  }, []);
  const sideBySide = shown.length > 1;
  useEffect(() => {
    const from = typingIn.current;
    if (!panesElement || !sideBySide || !selectedPaneId || !from || from === selectedPaneId) return;
    const column = panesElement.querySelector<HTMLElement>(
      `.mobile-pane-column[data-pane-id="${CSS.escape(selectedPaneId)}"]`,
    );
    // A chat's composer rather than an agent question's field; a terminal's own input.
    (
      column?.querySelector<HTMLElement>("[data-composer-surface] textarea") ??
      column?.querySelector<HTMLElement>(".xterm-helper-textarea")
    )?.focus({ preventScroll: true });
  }, [panesElement, sideBySide, selectedPaneId]);
  /** Puts a tab on a side the person chose, by dragging it there or from its menu. */
  const placeTab = (target: MobileTarget, side: number) => {
    if (!projectId || !target.paneId) return;
    const next = placePane(
      { shown: shownIds, selected: selectedPaneId, placed: placedIds },
      target.paneId,
      side,
    );
    if (next) setRow({ ...next, projectId });
    select(target);
  };
  // With no bar there is no tab strip, whose menu changes a tab's type, puts it on a side and
  // closes it: the sidebar's row menus hold those, and the name of one pane of a split tab. Closing
  // asks first and renaming asks the name, each in a dialog of its own.
  const [closingPane, setClosingPane] = useState<{
    target: MobileTarget;
    count: number;
    step: TabStep;
  } | null>(null);
  // Resolving falls back to a pane that is still there; one closed elsewhere meanwhile has nothing
  // left to confirm.
  const resolved =
    workspace && closingPane ? resolveMobileSelection(workspace, closingPane.target) : null;
  const closing = resolved?.pane?.id === closingPane?.target.paneId ? resolved : null;
  const paneMenu = (projectId: string, tabId: string, paneId: string) => {
    const found = workspace && resolveMobileSelection(workspace, { projectId, tabId, paneId });
    if (!found?.pane || found.pane.id !== paneId) return null;
    const names = found.project.id === project?.id && !page ? sideNames(shownIds.length) : [];
    return (
      <PaneMenuItems
        project={found.project}
        tab={found.tab}
        pane={found.pane}
        canEdit={canEdit}
        command={command}
        sides={
          names.length
            ? names.map((name, side) => ({
                name,
                disabled: shownIds[side] === paneId,
                onSelect: (target: MobileTarget) => placeTab(target, side),
              }))
            : undefined
        }
        onRename={() =>
          setClosingPane((current) => ({
            target: { projectId, tabId, paneId },
            count: (current?.count ?? 0) + 1,
            step: "rename",
          }))
        }
        onDelete={() =>
          setClosingPane((current) => ({
            target: { projectId, tabId, paneId },
            count: (current?.count ?? 0) + 1,
            step: "delete",
          }))
        }
        onClose={() =>
          setClosingPane((current) => ({
            target: { projectId, tabId, paneId },
            count: (current?.count ?? 0) + 1,
            step: "close",
          }))
        }
      />
    );
  };
  const selectProject = (projectId: string) => {
    const target = projectTarget(
      projectId,
      project && tab && pane ? { projectId: project.id, tabId: tab.id, paneId: pane.id } : null,
      memories.current.get(`${host.machineId}:${projectId}`) ??
        host.lastWorkspaceTargets?.[projectId],
    );
    select(
      workspace && resolveMobileSelection(workspace, target)?.project.id === projectId
        ? target
        : { projectId },
    );
  };
  const openAgent = useCallback(
    (sessionId: string) => {
      // Supervisor's own chat has no place in the app any more.
      if (connection?.agents.some((a) => a.id === sessionId && a.supervisor)) return;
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
            .catch((cause: unknown) => fail(cause, "Could not open agent"));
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
    [host.machineId, connection, fail],
  );
  const execute = async (operation: WorkspaceOperation) => {
    // A selection shows at once and is not version-checked, so it never holds up the next action.
    const selecting = operation.kind === "selection.set";
    if (!connection?.workspace || !ready)
      throw new DisconnectedError("Wait for the project to be ready");
    if (mutating.current && !selecting) throw new Error("Wait for the project to be ready");
    if (!selecting) {
      mutating.current = true;
      // The controls this save disables keep their look while it is quick (see `steady-save.ts`).
      holdLookForSave(busyLook);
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
    {
      onReopen: () => undefined,
      onError: fail,
    },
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
    void execute(operation).catch((cause: unknown) => fail(cause, "Could not update project"));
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
      .catch((cause: unknown) => fail(cause, "Could not create tab"));
  };
  const runHost = (action: Parameters<typeof hostAction>[0]) => {
    setError(null);
    void hostAction(action).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : "Request failed"),
    );
  };
  const checkAgain = (variant: "default" | "ghost") => (
    <Button
      size="xl"
      variant={variant}
      disabled={retrying}
      onClick={() => {
        setRetrying(true);
        runHost({ kind: "refresh" });
      }}
    >
      {retrying ? "Checking…" : "Check again"}
    </Button>
  );
  const openSettings = (page: SettingsPage = host.direct ? "appearance" : "account") => {
    setSidebarOpen(false);
    // Schedules and Webhooks are listed in Settings but open as pages of their own.
    if (page === "schedules" || page === "webhooks") {
      setSettingsOpen(false);
      setPage({ kind: page });
      return;
    }
    setSettingsPage(page);
    setSettingsOpen(true);
  };
  // Whether something lies over the content. A page is the content, not a cover: a bot's chat is
  // one, and its account and plan prompts and its model list only show while this holds.
  const unobscured =
    !sidebarOpen &&
    !files.sidebar.open &&
    !settingsOpen &&
    !resourcesOpen &&
    !searchOpen &&
    !addingProject;
  const cycleTab = (delta: number) => {
    if (!project || !tab || !pane) return;
    const entries = projectPanes(project);
    const index = entries.findIndex((item) => item.tab.id === tab.id && item.pane.id === pane.id);
    const next = entries[(index + delta + entries.length) % entries.length];
    if (next) select({ projectId: project.id, tabId: next.tab.id, paneId: next.pane.id });
  };
  // Side by side, left and right mean the pane on that side; past the edge they turn to the tabs.
  const focusSide = (delta: number) => {
    const next = shown[shown.findIndex((item) => item.pane.id === pane?.id) + delta];
    if (project && shown.length > 1 && next)
      select({ projectId: project.id, tabId: next.tab.id, paneId: next.pane.id });
    else cycleTab(delta);
  };
  const commandsAvailable = (unobscured && !page) || searchOpen;
  useCommand("search", commandsAvailable, () => setSearchOpen((open) => !open));
  useCommand("settings", commandsAvailable, () => openSettings());
  useCommand("shortcuts", commandsAvailable, () => openSettings("shortcuts"));
  const [pendingVisit, queueVisit] = useState<{ machine: string; target: Destination } | null>(
    null,
  );
  function arrive(target: Destination) {
    switch (target.kind) {
      case "teams":
        return target.then();
      case "project":
        return target.tab
          ? select({ projectId: target.id, tabId: target.tab })
          : selectProject(target.id);
      case "agent":
        return openAgent(target.id);
      case "pane":
        return select(target.pane);
      case "open":
      case "clone":
        return setAddingProject(target.kind);
      case "new":
        return newWorkspace.start();
      case "pull-requests":
        return openPullRequests(target.projectId, target.repository, target.number);
      case "resources":
        return setResourcesOpen(true);
    }
  }
  const finishVisit = useEffectEvent((target: Destination) => {
    queueVisit(null);
    arrive(target);
  });
  useEffect(() => {
    if (!pendingVisit || pendingVisit.machine !== host.machineId || !ready) return;
    // Let the new machine mount its providers before opening a pane or dialog.
    const frame = requestAnimationFrame(() => finishVisit(pendingVisit.target));
    return () => cancelAnimationFrame(frame);
  }, [pendingVisit, host.machineId, ready]);
  function visit({ machineId }: Host, target: Destination) {
    if (machineId === host.machineId) return arrive(target);
    queueVisit({ machine: machineId, target });
    void hostAction({ kind: "select-machine", machineId }).catch((reason: unknown) => {
      queueVisit(null);
      setError(reason instanceof Error ? reason.message : "Could not open project");
    });
  }
  useCommand("new-project", commandsAvailable && canEdit, newWorkspace.start);
  useCommand("resume-chat", commandsAvailable && canEdit && !!project, () => setResumeOpen(true));
  useCommand("previous-tab", commandsAvailable && !!tab, () => cycleTab(-1));
  useCommand("next-tab", commandsAvailable && !!tab, () => cycleTab(1));
  useCommand("focus-left", commandsAvailable && !!pane, () => focusSide(-1));
  useCommand("focus-up", commandsAvailable && !!pane, () => cycleTab(-1));
  useCommand("focus-right", commandsAvailable && !!pane, () => focusSide(1));
  useCommand("focus-down", commandsAvailable && !!pane, () => cycleTab(1));
  return (
    <TeamProvider
      personalKey={workspace ? channelKey(host.me?.user.id ?? null, workspace.machineId) : null}
      user={!host.direct && host.me?.user.teamPilot ? host.me.user.id : null}
      onOpen={() => {
        setPage({ kind: "teams" });
        setSidebarOpen(false);
      }}
      onOpenSettings={(page) => {
        setSidebarOpen(false);
        openSettings(page);
      }}
    >
      <TeamActionRunner machine={host.machineId ?? ""} workspace={workspace} />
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
                <MobileFleet
                  host={host}
                  workspace={workspace}
                  canEdit={canEdit}
                  execute={execute}
                  visit={visit}
                  report={(reason) =>
                    setError(reason instanceof Error ? reason.message : "Could not open project")
                  }
                >
                  <ChatMenuProvider
                    canEdit={canEdit}
                    execute={execute}
                    isSelected={(id) => pane?.sessionId === id}
                    onReopenSelected={openAgent}
                  >
                    <div className="mobile-link-toast">
                      <Toast
                        open={linkErrorShown}
                        onExited={() => setLinkError(null)}
                        title="Link not opened"
                        description={linkError}
                        action={
                          <Button
                            size="md"
                            variant="ghost"
                            aria-label="Dismiss"
                            onClick={() => setLinkErrorShown(false)}
                          >
                            ×
                          </Button>
                        }
                      />
                    </div>
                    <div
                      className="mobile-shell"
                      data-sidebar-open={sidebarOpen}
                      data-sidebar-docked={docked}
                      data-files-open={files.sidebar.open}
                      onPointerDownCapture={(event) => {
                        gesture.handlers.onPointerDown(event);
                        // Touch hit testing can target the chat for a press just inside the
                        // sidebar. Respect the physical edge too, unless Files is already open.
                        if (docked && !files.sidebar.open && sidebar.current) {
                          const panel = sidebar.current;
                          if (
                            panel.contains(event.target as Node) ||
                            event.clientX < panel.getBoundingClientRect().right
                          )
                            return;
                        }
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
                        aria-hidden={!(sidebarOpen || (docked && !files.sidebar.open))}
                        inert={!(sidebarOpen || (docked && !files.sidebar.open))}
                        className="mobile-sidebar"
                        style={{ width }}
                      >
                        <div className="mobile-sidebar-head">
                          <div className="mobile-sidebar-machine">
                            <MobileWorkspacePicker
                              onManageMachines={() => openSettings("machines")}
                              onOpenResources={() => {
                                setSidebarOpen(false);
                                setResourcesOpen(true);
                              }}
                            />
                          </div>
                          <NativeHeaderButton
                            icon="search"
                            className="mobile-icon mobile-glass"
                            aria-label="Search project"
                            onClick={() => setSearchOpen(true)}
                          >
                            <Search />
                          </NativeHeaderButton>
                        </div>
                        <nav aria-label="Primary" className="mobile-sidebar-content">
                          <div className="space-y-0.5">
                            <TeamNav section="tasks" active={page?.kind === "teams"} />
                            <PullRequestsNav
                              workspace={workspace}
                              selected={page?.kind === "pull-requests"}
                              onClick={() => openPullRequests()}
                            />
                            <TeamNav section="artifacts" active={page?.kind === "teams"} />
                          </div>
                          <TeamConversations active={page?.kind === "teams"} />
                          <SidebarSection
                            title="Projects"
                            action={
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
                            }
                          >
                            <BackgroundTerminalsContext value={backgroundActions}>
                              {!host.direct && host.machineId && (
                                <p
                                  data-machine-label=""
                                  className="flex items-center gap-ds-2 truncate px-ds-2 py-ds-1 text-xs text-fg-secondary"
                                >
                                  <MachineIcon
                                    icon={host.machines.find((m) => m.id === host.machineId)?.icon}
                                  />
                                  {host.machines.find((m) => m.id === host.machineId)?.name}
                                </p>
                              )}
                              <MobileWorkspaceTree
                                workspace={workspace}
                                canEdit={canEdit}
                                collapsed={false}
                                workspaceTap={unfolded || bare ? "open" : "toggle"}
                                selection={
                                  page || !project
                                    ? null
                                    : {
                                        projectId: project.id,
                                        tabId: tab?.id ?? null,
                                        paneId: pane?.id ?? null,
                                      }
                                }
                                onSelectAgent={openAgent}
                                onSelectTab={(projectId, tabId) => select({ projectId, tabId })}
                                onSelectPane={
                                  unfolded || bare
                                    ? (projectId, tabId, paneId) =>
                                        select({ projectId, tabId, paneId })
                                    : undefined
                                }
                                onSelectProject={selectProject}
                                onOpenPullRequests={openPullRequests}
                                onNewTab={(projectId) => {
                                  selectProject(projectId);
                                  newTabIn.current = projectId;
                                }}
                                paneMenu={bare ? paneMenu : undefined}
                                execute={execute}
                                onCommand={command}
                              />
                              {closingPane && closing?.pane && (
                                <WorkspaceActions
                                  key={closingPane.count}
                                  label={
                                    { rename: "Rename", close: "Close tab", delete: "Delete" }[
                                      closingPane.step
                                    ]
                                  }
                                  title={closing.tab.name}
                                  project={closing.project}
                                  tab={closing.tab}
                                  pane={closing.pane}
                                  canEdit={canEdit}
                                  execute={execute}
                                  command={command}
                                  onSelect={select}
                                  selected={closing.pane.id === pane?.id}
                                  showTrigger={false}
                                  step={closingPane.step}
                                />
                              )}
                              <IndexedProjects />
                              <SharedWithMe />
                              <ManageTerminalsDialog
                                open={background.managing}
                                onOpenChange={background.setManaging}
                                workspace={workspace}
                              />
                            </BackgroundTerminalsContext>
                            {workspace && !workspace.projects.length && (
                              <EmptyState compact title="No projects yet" />
                            )}
                          </SidebarSection>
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
                            "--mobile-settle": gesture.settle,
                            "--mobile-workspace-reveal": Math.min(1, gesture.offset / 32),
                            left: sliding ? undefined : width,
                            width: sliding && docked ? `calc(100% - ${width}px)` : undefined,
                            transform: sliding ? `translateX(${gesture.offset}px)` : undefined,
                            transition: gesture.dragging || !sliding ? "none" : undefined,
                          } as CSSProperties
                        }
                      >
                        <div
                          className="mobile-main"
                          data-content-panel=""
                          inert={sidebarOpen || files.sidebar.open}
                          aria-hidden={sidebarOpen || files.sidebar.open || undefined}
                        >
                          <header
                            className="mobile-header"
                            data-tabs-in-row={
                              (headerTabs.inHeader || headerTabs.inSidebar || bare) &&
                              !page &&
                              project
                                ? ""
                                : undefined
                            }
                            data-no-top-bar={clockAside && !page && project ? "" : undefined}
                            // Upright, the strip has the sidebar's button and "…" under the clock
                            // and the places at its foot, on a page as over the chat.
                            data-places={strip ? "" : undefined}
                            data-strip-more={more && !page && project ? "" : undefined}
                            data-floating-buttons={floating && !page && project ? "" : undefined}
                            data-tabs-in-sidebar={
                              headerTabs.inSidebar && !page && project ? "" : undefined
                            }
                          >
                            <div className="mobile-header-row">
                              <NativeHeaderButton
                                icon="menu"
                                id="mobile-sidebar-toggle"
                                className="mobile-icon mobile-glass"
                                aria-label={
                                  dockedWidth === null
                                    ? "Open sidebar"
                                    : docked
                                      ? "Collapse sidebar"
                                      : "Expand sidebar"
                                }
                                aria-controls="mobile-sidebar"
                                aria-expanded={sidebarOpen || docked}
                                onClick={() => (docked ? setCollapsed(true) : showSidebar())}
                              >
                                {dockedWidth === null ? (
                                  <Menu />
                                ) : docked ? (
                                  <PanelLeftClose />
                                ) : (
                                  <PanelLeftOpen />
                                )}
                              </NativeHeaderButton>
                              {page ? (
                                <h1 className="min-w-0 flex-1 truncate text-base font-medium">
                                  {page.kind === "teams" ? (
                                    <TeamTitle />
                                  ) : page.kind === "schedules" ? (
                                    "Schedules"
                                  ) : page.kind === "webhooks" ? (
                                    "Webhooks"
                                  ) : (
                                    "Pull requests"
                                  )}
                                </h1>
                              ) : project && workspace && (unfolded || bare) ? (
                                <span className="mobile-header-space" />
                              ) : project && workspace ? (
                                <WorkspaceSwitcher
                                  workspace={workspace}
                                  project={project}
                                  paneId={pane?.id}
                                  onSelect={select}
                                  onOpenWorkspace={() => setWorkspaceMenuOpen(true)}
                                  canOpenWorkspace={canEdit && !newWorkspace.busy}
                                />
                              ) : (
                                <h1 className="min-w-0 flex-1 truncate text-base font-medium">
                                  Project
                                </h1>
                              )}
                              {/* Upright, a page's title has its row to itself, so the page's
                                  controls stand at the end of it. */}
                              {strip && page && (
                                <div ref={setPageActions} className="mobile-page-actions" />
                              )}
                              <WorkspaceBotDock
                                machine={host.machineId ?? ""}
                                workspace={workspace}
                                canEdit={canEdit}
                                onStartChat={() =>
                                  project ? createTab("chat") : setAddingProject("open")
                                }
                                single={bare}
                                places={
                                  strip
                                    ? (bot, over) => (
                                        <Places
                                          page={page?.kind}
                                          bot={bot}
                                          over={over}
                                          onHome={() => setPage(null)}
                                          onSidebar={showSidebar}
                                        />
                                      )
                                    : undefined
                                }
                              />
                              {(more || floating) && !page && project && (
                                <ChatMore
                                  share={more}
                                  session={
                                    pane?.profile === "chat"
                                      ? (pane.sessionId ?? undefined)
                                      : undefined
                                  }
                                  onFiles={() => {
                                    preloadCodeEditor();
                                    files.select(scope, null);
                                    files.sidebar.setOpen(true);
                                  }}
                                />
                              )}
                              <NativeHeaderButton
                                icon="files"
                                id="mobile-files-toggle"
                                className="mobile-icon mobile-glass"
                                // Where the sidebar lists the tabs, Files is in the tab row's "…".
                                hidden={!!page || (headerTabs.inSidebar && !!project)}
                                aria-label="Project files"
                                aria-controls="mobile-project-files"
                                aria-expanded={files.sidebar.open}
                                onPointerEnter={preloadCodeEditor}
                                onFocus={preloadCodeEditor}
                                onClick={openFiles}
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
                                renderTrigger={(open) => {
                                  openNewTab.current = open;
                                  return (
                                    <MobileTabStrip
                                      project={project}
                                      shareElsewhere={more}
                                      tab={tab}
                                      pane={pane}
                                      shown={shownIds}
                                      canEdit={canEdit}
                                      keyboard={commandsAvailable}
                                      execute={execute}
                                      command={command}
                                      onSelect={select}
                                      sides={page ? [] : sideNames(shown.length)}
                                      onPlace={placeTab}
                                      onNewTab={open}
                                      newTabAlone={headerTabs.inSidebar}
                                      changesAside={bare}
                                      titled={headerTabs.inSidebar && !besideSidebar}
                                      onFiles={headerTabs.inSidebar ? openFiles : undefined}
                                    />
                                  );
                                }}
                              />
                            )}
                          </header>
                          {(error || listFailure) && (
                            <div role="alert" className="mobile-notice">
                              <span>{error ?? listFailure}</span>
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
                          <ConnectionLine
                            className="mobile-notice mobile-connection-line"
                            notice={notice}
                            host={
                              machine
                                ? {
                                    machineId: machine.id,
                                    label: machine.name,
                                    connections: [],
                                    preferredConnectionId: null,
                                  }
                                : null
                            }
                            organizationId={machine?.organizationId}
                            trying={retryingHost}
                            onRetry={() => {
                              for (const kind of ["retry", "refresh"] as const)
                                void hostAction({ kind }).catch((cause: unknown) =>
                                  fail(cause, "Request failed"),
                                );
                            }}
                          />
                          <TabVisibility value={!files.sidebar.open}>
                            <PaneVisibilityContext value={unobscured}>
                              <main
                                className="mobile-pane"
                                ref={setPanesElement}
                                data-pane-id={page ? undefined : pane?.id}
                                data-pane-columns={
                                  !page && shown.length > 1 ? shown.length : undefined
                                }
                                // A page shows instead of the pane, so it must not get a chat's layout.
                                data-pane-profile={page ? undefined : pane?.profile}
                              >
                                {page?.kind === "teams" ? (
                                  <div className="h-full overflow-y-auto">
                                    <TeamPage
                                      machine={host.machineId ?? ""}
                                      machineName={
                                        host.machines.find((m) => m.id === host.machineId)?.name
                                      }
                                      workspace={workspace}
                                      connectingTo={
                                        unreachable || refused || unavailable
                                          ? undefined
                                          : connectingTo
                                      }
                                      canEdit={canEdit}
                                      onStartChat={() =>
                                        project ? createTab("chat") : setAddingProject("open")
                                      }
                                    />
                                  </div>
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
                                  <div ref={pullRequestsScroll} className="h-full overflow-y-auto">
                                    <PullRequestsPage
                                      key={host.machineId}
                                      workspace={workspace}
                                      connected={!!ready}
                                      connectionFailed={connectionFailed}
                                      canOpenFolder={canEdit}
                                      onOpenFolder={setAddingProject}
                                      view={page.view}
                                      scrollContainer={pullRequestsScroll}
                                      onNavigate={(view) =>
                                        setPage({ kind: "pull-requests", view })
                                      }
                                      onOpenChat={openAgent}
                                    />
                                  </div>
                                ) : project && tab && pane ? (
                                  shown.map((item) => (
                                    <section
                                      key={item.pane.id}
                                      className="mobile-pane-column"
                                      data-pane-id={item.pane.id}
                                      data-pane-profile={item.pane.profile}
                                      data-focused-terminal={
                                        item.pane.profile === "shell" && item.pane.id === pane.id
                                          ? ""
                                          : undefined
                                      }
                                      // Touching a pane makes it the one the tabs and shortcuts act on.
                                      onPointerDownCapture={() => {
                                        // A touch while typing puts the keyboard where it lands;
                                        // moving it first shifts the composer from under the finger.
                                        if (typingIn.current) typingIn.current = item.pane.id;
                                        if (item.pane.id !== pane.id)
                                          select({
                                            projectId: project.id,
                                            tabId: item.tab.id,
                                            paneId: item.pane.id,
                                          });
                                      }}
                                    >
                                      <PaneAsideContext value={item.pane.id !== pane.id}>
                                        <SlimComposerContext value={strip}>
                                          <ProjectFileLinks
                                            // A chat stays where it started; the workspace may follow a terminal.
                                            project={
                                              item.pane.profile === "chat" && item.pane.directory
                                                ? { ...project, directory: item.pane.directory }
                                                : project
                                            }
                                          >
                                            {item.pane.profile === "chat" ? (
                                              <ChatPane
                                                key={`${host.machineId}:${item.pane.id}`}
                                                project={project}
                                                tab={item.tab}
                                                node={item.pane}
                                                canEdit={canEdit}
                                              />
                                            ) : (
                                              <TerminalPane
                                                key={`${host.machineId}:${item.pane.id}:${item.pane.profile}:${item.pane.terminalProfile?.id}:${item.pane.terminalProfile?.version}`}
                                                project={project}
                                                tab={item.tab}
                                                node={item.pane}
                                                canEdit={canEdit}
                                              />
                                            )}
                                          </ProjectFileLinks>
                                        </SlimComposerContext>
                                      </PaneAsideContext>
                                    </section>
                                  ))
                                ) : offline ? (
                                  // One message and one Retry, in place of a spinner under a notice.
                                  <EmptyState
                                    titleAs="h1"
                                    icon={<CircleAlert />}
                                    role="alert"
                                    title="Can't reach your machine"
                                    description="Check your connection."
                                    action={
                                      <Button
                                        size="xl"
                                        disabled={retrying}
                                        onClick={() => {
                                          setRetrying(true);
                                          runHost({ kind: "retry" });
                                          runHost({ kind: "refresh" });
                                        }}
                                      >
                                        {retrying ? "Retrying…" : "Retry"}
                                      </Button>
                                    }
                                  />
                                ) : unavailable ? (
                                  <EmptyState
                                    titleAs="h1"
                                    icon={<CircleAlert />}
                                    role="alert"
                                    title={unavailable}
                                    description={
                                      starting
                                        ? "It opens here once it is ready."
                                        : `Turn ${downMachine ? "it" : "one"} on and check its connection. It opens here once it is back.`
                                    }
                                    action={
                                      otherMachine ? (
                                        <Button
                                          size="xl"
                                          className="max-w-full"
                                          onClick={() =>
                                            runHost({
                                              kind: "select-machine",
                                              machineId: otherMachine.id,
                                            })
                                          }
                                        >
                                          <span className="truncate">Open {otherMachine.name}</span>
                                        </Button>
                                      ) : others.length ? (
                                        <Button size="xl" onClick={() => openSettings("machines")}>
                                          Choose a machine
                                        </Button>
                                      ) : (
                                        checkAgain("default")
                                      )
                                    }
                                    secondary={
                                      others.length ? (
                                        checkAgain("ghost")
                                      ) : (
                                        <Button
                                          size="xl"
                                          variant="ghost"
                                          onClick={() => openSettings("machines")}
                                        >
                                          Manage machines
                                        </Button>
                                      )
                                    }
                                  />
                                ) : stopped ? (
                                  <EmptyState
                                    titleAs="h1"
                                    icon={<CircleAlert />}
                                    role="alert"
                                    title="Can't open this machine"
                                    description={host.message}
                                    action={
                                      <Button size="xl" onClick={() => openSettings("machines")}>
                                        Manage machines
                                      </Button>
                                    }
                                  />
                                ) : connectingTo ? (
                                  // Loading, not empty: no folder, no call to action, until the projects arrive.
                                  <div className="mobile-connecting" role="status">
                                    <LoaderCircle className="size-ds-icon-lg animate-spin text-fg-secondary" />
                                    <p>Connecting to {connectingTo}…</p>
                                  </div>
                                ) : (
                                  <EmptyState
                                    titleAs="h1"
                                    icon={<FolderOpen />}
                                    title={
                                      local.target.sessionId && workspace
                                        ? "Session unavailable"
                                        : project
                                          ? "Start a conversation"
                                          : !host.direct && !host.machines.length
                                            ? "Connect a machine to get started"
                                            : "Open a project"
                                    }
                                    description={
                                      !host.capabilities.remoteAccess &&
                                      "This Concors server has no remote access yet."
                                    }
                                    action={
                                      project ? (
                                        <NewTabMenu
                                          empty
                                          disabled={!canEdit}
                                          onCreate={createTab}
                                          onResume={() => setResumeOpen(true)}
                                        />
                                      ) : ready ? (
                                        <Button size="xl" onClick={() => setAddingProject("open")}>
                                          Open folder
                                        </Button>
                                      ) : !host.direct && !host.machines.length ? (
                                        <Button size="xl" onClick={() => openSettings("machines")}>
                                          Manage machines
                                        </Button>
                                      ) : (
                                        !docked && (
                                          <Button size="xl" onClick={showSidebar}>
                                            Open project sidebar
                                          </Button>
                                        )
                                      )
                                    }
                                    secondary={
                                      !project &&
                                      ready &&
                                      !(docked && (host.direct || host.machines.length > 0)) && (
                                        <Button
                                          size="xl"
                                          variant="ghost"
                                          onClick={() =>
                                            !host.direct && !host.machines.length
                                              ? openSettings("machines")
                                              : showSidebar()
                                          }
                                        >
                                          {!host.direct && !host.machines.length
                                            ? "Manage machines"
                                            : "Open project sidebar"}
                                        </Button>
                                      )
                                    }
                                  />
                                )}
                              </main>
                            </PaneVisibilityContext>
                          </TabVisibility>
                        </div>
                        {sidebarOpen && (
                          <button
                            className="mobile-scrim"
                            aria-label="Return to project"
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
                        settle={filesGesture.settle}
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
                        {resourcesOpen && (
                          <ResourceStatus
                            compact
                            connection={connection}
                            state={connection?.state ?? { status: "disconnected" }}
                            machine={
                              host.machines.find((m) => m.id === host.machineId)?.name ??
                              "Desktop daemon"
                            }
                          />
                        )}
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
                      onPageChange={openSettings}
                    />
                    {addingProject && (
                      <ProjectSetupDialog
                        key={host.machineId}
                        machineId={host.direct ? "local" : (host.machineId ?? "local")}
                        machineName={
                          !host.direct &&
                          host.machines.filter((machine) => machine.status !== "deleted").length > 1
                            ? host.machines.find((machine) => machine.id === host.machineId)?.name
                            : undefined
                        }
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
                      onNavigate={(view) => {
                        if (view === "settings") openSettings();
                        else if (view === "schedules") {
                          setPage({ kind: "schedules" });
                          setSidebarOpen(false);
                        } else if (view === "webhooks") {
                          setPage({ kind: "webhooks" });
                          setSidebarOpen(false);
                        } else if (view === "pull-requests") openPullRequests();
                        else if (view === "resources") {
                          setSidebarOpen(false);
                          setResourcesOpen(true);
                        } else if (docked)
                          // Projects is already on screen: go to it instead of opening it.
                          sidebar.current
                            ?.querySelector<HTMLElement>("button")
                            ?.focus({ preventScroll: true });
                        else showSidebar();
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
                </MobileFleet>
              </AgentsProvider>
            </NotificationProvider>
          </AgentDraftScopeContext>
        </TerminalProfilesContext>
      </ColorThemeProvider>
    </TeamProvider>
  );
}
