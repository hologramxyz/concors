import {
  Fragment,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  CHAT_MOVE_CAPABILITY,
  PANE_RENAME_CAPABILITY,
  PANE_TRANSFER_WORKSPACE_CAPABILITY,
  SCHEDULE_FOLLOWS_CHAT_CAPABILITY,
  PROJECT_CLOSE_CAPABILITY,
  type AgentInfo,
  type PaneProfile,
  type WorkspaceOperation,
  type WorkspaceProject,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { usePullRequests } from "@/pull-requests/use-pull-requests";
import { pullRequestKey } from "@/pull-requests/store";
import { TeamContext } from "@/team/state";
import { useAgents } from "@/agents/context";
import { Collapse } from "@/components/ui/collapse";
import { RevealItemContext, RevealItems } from "@/components/ui/reveal";
import { DeleteChatDialog, type ChatToDelete } from "@/agents/chat-limit";
import { ResumeChatDialog } from "@/agents/resume-chat";
import { chatName } from "@/agents/chat-actions";
import { useChatRowActions } from "@/agents/chat-row-actions";
import { useTerminalSessions } from "@/terminal/use-terminal-sessions";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { BackgroundTerminalsContext } from "@/terminal/background-terminals";
import { useClosedTerminalNames } from "@/terminal/closed-names";
import { useSchedules } from "@/schedules/use-schedules";
import { setWorkspaceExpanded, useCollapsedWorkspaces } from "./collapsed-workspaces";
import { WorkspaceSidebarItem } from "./sidebar-item";
import { clashingWorkspaceParents } from "./workspace-parents";
import { useProjectIcons } from "./use-project-icons";
import { projectIconKey } from "./project-icons";
import { projectChatBots } from "./project-chat-bots";
import { SidebarTabRow, UnavailableChats } from "./sidebar-tabs";
import {
  sidebarRows,
  showInSidebar,
  stableOrder,
  useMinuteClock,
  type OpenTabRow,
  type SidebarRow,
  workspaceRowFolds,
  type WorkspaceTap,
} from "./sidebar-rows";
import { mainPane } from "./tab-title";
import { renameOperation, renameTarget } from "./tab-rename";
import { paneTransfer } from "./pane-transfer";

export interface WorkspaceTreeProps {
  workspace: WorkspaceSnapshot | null;
  canEdit: boolean;
  /** The sidebar's rail: workspace icons only. */
  collapsed: boolean;
  /** The workspace and tab on screen; null while a page such as Schedules covers them. */
  selection: {
    projectId: string | null;
    tabId: string | null;
    /** The pane on screen, for a sidebar that lists a split tab's panes (`onSelectPane`). */
    paneId?: string | null;
  } | null;
  onSelectAgent: (id: string) => void;
  /** Switches to one tab of a workspace, as clicking it in that workspace's tab bar does. */
  onSelectTab: (projectId: string, tabId: string) => void;
  /**
   * Opens one pane of a tab. Given, a split tab's row lists every pane, a plain shell included: for
   * a sidebar that is the only way to a pane, as on an unfolded phone.
   */
  onSelectPane?: ((projectId: string, tabId: string, paneId: string) => void) | undefined;
  /**
   * More items for a pane's row menu on a phone: what its tab bar's menu holds, where the sidebar
   * stands in for a tab bar that is not shown.
   */
  paneMenu?: ((projectId: string, tabId: string, paneId: string) => ReactNode) | undefined;
  onSelectProject: (id: string) => void;
  onOpenPullRequests: (projectId?: string, repository?: string) => void;
  execute: (operation: WorkspaceOperation) => Promise<void>;
  /** Like `execute`, but a failure is shown to the user. */
  onCommand: (operation: WorkspaceOperation) => void;
  /**
   * What choosing a workspace row does. Desktop switches to it, or folds it when it is the one on
   * screen; "toggle" only folds it, for a phone, whose tabs open from their own rows and whose
   * header picks the project; "open" is desktop's on a touch screen whose header has no project
   * button, so the row keeps the fold chevron touch cannot hover for.
   */
  workspaceTap?: WorkspaceTap;
  /** Starts a tab in a workspace from its row's menu, which only a phone offers. */
  onNewTab?: ((projectId: string) => void) | undefined;
  /**
   * Creates a tab in a project and shows it, from the New tab options in its desktop menu. A phone
   * has its own sheet for that, `onNewTab`.
   */
  onCreateTab?:
    | ((project: WorkspaceProject, profile: PaneProfile, terminalProfileId?: string) => void)
    | undefined;
  /**
   * Chat row actions shared with the app's other menus, so one undo and one toast serve them all;
   * without them the tree keeps its own.
   */
  rowActions?: ReturnType<typeof useChatRowActions> | undefined;
}

/** The rows' order as `order` (JSON) gives it, keeping the same map when nothing moved. */
function followOrder(previous: ReadonlyMap<string, string[]>, order: string) {
  return JSON.stringify([...previous]) === order
    ? previous
    : new Map(JSON.parse(order) as [string, string[]][]);
}

/** The chat a row stands for, when it stands for one. */
const rowChat = (row: SidebarRow) =>
  row.kind === "tab" ? row.chat : row.kind === "closed" ? row.chat.agent : undefined;
const rowChatId = (row: SidebarRow) => rowChat(row)?.id;

/**
 * The workspaces and their tabs. Its state lives here, not in the sidebar, so hovering the list
 * (which freezes its order) repaints only the list and not the controls and tooltips around it.
 */
export function WorkspaceTree(props: WorkspaceTreeProps) {
  const icons = useProjectIcons(props.workspace);
  const pullRequests = usePullRequests(props.workspace);
  const parents = clashingWorkspaceParents(props.workspace?.projects ?? []);
  const connection = useContext(TerminalConnectionContext);
  const background = useContext(BackgroundTerminalsContext);
  // The chat stays set while its dialog closes, so it can ease out under the same name.
  const [deleting, setDeleting] = useState<{ chat: ChatToDelete; open: boolean } | null>(null);
  // Kept while its dialog closes, as `deleting` is.
  const [resuming, setResuming] = useState<{ projectId: string; open: boolean } | null>(null);
  const now = useMinuteClock();
  const chats = useAgents();
  const chatBots = projectChatBots(chats, useContext(TeamContext));
  const terminals = useTerminalSessions();
  const closedNames = useClosedTerminalNames();
  const ownRowActions = useChatRowActions({
    canEdit: props.canEdit,
    execute: props.execute,
    isSelected: (id) => {
      const selection = props.workspace?.selection;
      return !!props.workspace?.projects
        .find((project) => project.id === selection?.projectId)
        ?.tabs.find((tab) => tab.id === selection?.tabId)
        ?.nodes.some((node) => node.kind === "pane" && node.sessionId === id);
    },
    onReopenSelected: props.onSelectAgent,
  });
  const rowActions = props.rowActions ?? ownRowActions;
  const chatActions = rowActions.actions;
  const all = sidebarRows(props.workspace, chats, terminals, closedNames);
  // A chat waiting out its undo is gone from the list already.
  const rows = new Map(
    [...all.rows].map(([id, list]) => [
      id,
      list.filter((row) => showInSidebar(row) && !rowActions.hidden.has(rowChatId(row) ?? "")),
    ]),
  );
  const unavailable = all.unavailable.filter((chat) => !rowActions.hidden.has(chat.id));
  const currentProjectId = props.selection?.projectId ?? null;
  const selectedTabId = props.selection?.tabId ?? null;
  const collapsedWorkspaces = useCollapsedWorkspaces();
  const isExpanded = (id: string) => !collapsedWorkspaces.has(id);
  const selectWorkspace = (id: string) => {
    if (workspaceRowFolds(props.workspaceTap, id === currentProjectId)) {
      setWorkspaceExpanded(id, !isExpanded(id));
      return;
    }
    // Switching to a workspace expands it, even one collapsed earlier.
    setWorkspaceExpanded(id, true);
    props.onSelectProject(id);
  };

  // The order rows were last shown in. It follows every change except while the pointer is over
  // the list: rows then keep their places and new ones go after them. Hovering itself changes no
  // state, so it never repaints anything; only a change that arrives meanwhile is held back. The
  // list is asked whether it is hovered rather than told by enter and leave, which a row's menu
  // (outside the list, though its events pass through it) would leave stuck on "hovered".
  const list = useRef<HTMLUListElement>(null);
  const [shownOrder, setShownOrder] = useState<ReadonlyMap<string, string[]>>(new Map());
  const order = JSON.stringify([...rows].map(([id, list]) => [id, list.map((row) => row.key)]));
  const followRows = () => setShownOrder((previous) => followOrder(previous, order));
  useLayoutEffect(() => {
    if (!list.current?.matches(":hover")) followRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);
  const canRenamePanes =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PANE_RENAME_CAPABILITY);
  // Chats of a closed workspace come back with its folder, so they are not listed apart. Older
  // daemons remove workspaces instead, and their chats can only be listed as unavailable. Only a
  // daemon that has answered can be called older: one out of reach still has its closed workspaces.
  const removesWorkspaces =
    connection?.state.status === "ready" &&
    !connection.state.daemon.capabilities?.includes(PROJECT_CLOSE_CAPABILITY);
  /** Renames the row's tab, or its main pane when nobody named the tab (see `renameTarget`). */
  const rename = (project: WorkspaceProject, row: OpenTabRow) => {
    if (!props.canEdit) return undefined;
    const tab = project.tabs.find((item) => item.id === row.tabId);
    const target = (tab && renameTarget(tab, undefined, canRenamePanes)) ?? { kind: "tab" };
    return (value: string) => {
      const operation = renameOperation(
        project,
        { id: row.tabId },
        target,
        value,
        row.title,
        chats,
        terminals,
      );
      if (operation) props.onCommand(operation);
    };
  };
  const { schedules } = useSchedules();
  const scheduledChats = new Set(schedules?.filter((s) => s.enabled).map((s) => s.sessionId));
  // Every schedule, enabled or not: each is tied to its chat's workspace, so a chat with one stays.
  const hasSchedule = (id: string | undefined) => schedules?.some((s) => s.sessionId === id);
  const canMoveChats =
    props.canEdit &&
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(CHAT_MOVE_CAPABILITY);
  const acrossWorkspaces =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PANE_TRANSFER_WORKSPACE_CAPABILITY);
  // Newer daemons move a chat's schedules with it; older ones would leave them behind.
  const schedulesFollow =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SCHEDULE_FOLLOWS_CHAT_CAPABILITY);
  const staysForSchedule = (id: string | null | undefined) =>
    !schedulesFollow && !!hasSchedule(id ?? undefined);
  /** Sends a row's chat to another workspace: an open one with its tab, a closed one by itself. */
  const moveRow = (project: WorkspaceProject, row: SidebarRow) => {
    if (!canMoveChats) return undefined;
    if (row.kind === "closed") {
      const { agent } = row.chat;
      if (staysForSchedule(agent.id) || !chatActions) return undefined;
      return (projectId: string) => {
        setWorkspaceExpanded(projectId, true);
        void chatActions
          .move(agent, projectId)
          .catch((error: unknown) => console.error("Could not move the chat", error));
      };
    }
    if (row.kind !== "tab") return undefined;
    const tab = project.tabs.find((item) => item.id === row.tabId);
    if (!tab) return undefined;
    const panes = tab.nodes.filter((node) => node.kind === "pane");
    // A tab holding a terminal cannot leave its workspace, but the chat it is named after can,
    // into a tab of its own there; the terminal stays.
    if (panes.some((node) => node.profile !== "chat" || staysForSchedule(node.sessionId))) {
      const main = mainPane(tab);
      if (main?.profile !== "chat" || staysForSchedule(main.sessionId)) return undefined;
      return (projectId: string) => {
        const move = paneTransfer(
          { project, tab, pane: main },
          { projectId },
          {
            acrossWorkspaces,
            scheduled: false,
            ids: { splitId: crypto.randomUUID(), tabId: crypto.randomUUID() },
          },
        );
        if (!move) return;
        setWorkspaceExpanded(projectId, true);
        props.onCommand(move);
      };
    }
    return (projectId: string) => {
      setWorkspaceExpanded(projectId, true);
      props.onCommand({
        kind: "tab.transfer",
        projectId: project.id,
        expectedVersion: project.version,
        tabId: row.tabId,
        targetProjectId: projectId,
      });
    };
  };
  /**
   * Puts a row's chat into another tab, of its workspace or another, beside that tab's panes. Only
   * a tab holding one chat can: dropping a split on a tab would have to merge two layouts.
   */
  const joinRow = (project: WorkspaceProject, row: SidebarRow) => {
    if (!props.canEdit || row.kind !== "tab") return undefined;
    const tab = project.tabs.find((item) => item.id === row.tabId);
    const pane = tab?.nodes.length === 1 ? tab.nodes[0] : undefined;
    // Chats only: a terminal's row stays put, as it cannot leave its workspace either.
    if (!tab || pane?.kind !== "pane" || pane.profile !== "chat") return undefined;
    return (target: { projectId: string; tabId: string }) => {
      const move = paneTransfer({ project, tab, pane }, target, {
        acrossWorkspaces,
        scheduled: staysForSchedule(pane.sessionId),
        ids: { splitId: crypto.randomUUID(), tabId: crypto.randomUUID() },
      });
      if (!move) return false;
      setWorkspaceExpanded(target.projectId, true);
      props.onCommand(move);
      return true;
    };
  };
  // The row being dragged, and the workspace it would land in if dropped now.
  const moveTargets = (projectId: string) =>
    (props.workspace?.projects ?? [])
      .filter((project) => project.id !== projectId)
      .map(({ id, name }) => ({ id, name }));
  const [moving, setMoving] = useState<{
    projectId: string;
    tabId: string | undefined;
    move: ((projectId: string) => void) | undefined;
    join: ((target: { projectId: string; tabId: string }) => boolean) | undefined;
  } | null>(null);
  const [dropWorkspace, setDropWorkspace] = useState<string | null>(null);
  // A tab row the dragged row would join instead; highlighted directly, like the pane drag does.
  const dropTab = useRef<{ element: HTMLElement; projectId: string; tabId: string } | null>(null);
  const setDropTab = (next: typeof dropTab.current) => {
    if (next?.element === dropTab.current?.element) return;
    dropTab.current?.element.removeAttribute("data-drop-target");
    next?.element.setAttribute("data-drop-target", "");
    dropTab.current = next;
  };
  const endMove = () => {
    setMoving(null);
    setDropWorkspace(null);
    setDropTab(null);
  };
  const overWorkspace = (event: ReactDragEvent<HTMLUListElement>) => {
    if (!moving) return;
    const row = (event.target as Element).closest<HTMLElement>("[data-drop-tab]");
    const rowTab = row?.dataset["dropTab"];
    const rowProject = row?.closest<HTMLElement>("[data-drop-workspace]")?.dataset["dropWorkspace"];
    if (moving.join && row && rowTab && rowProject && rowTab !== moving.tabId) {
      setDropTab({ element: row, projectId: rowProject, tabId: rowTab });
      setDropWorkspace(null);
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      return;
    }
    setDropTab(null);
    if (!moving.move) return;
    const element = (event.target as Element).closest<HTMLElement>("[data-drop-workspace]");
    const id = element?.dataset["dropWorkspace"];
    const target = id && id !== moving.projectId ? id : null;
    setDropWorkspace(target);
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const { fork, pin } = rowActions;
  // Bound to the chat's ID and its name as shown now, never to where its row sits.
  const remove = (chat: AgentInfo | undefined) =>
    rowActions.canDelete && chat
      ? () => setDeleting({ chat: { id: chat.id, name: chatName(chat) }, open: true })
      : undefined;
  return (
    <>
      {!props.rowActions && rowActions.toast}
      <DeleteChatDialog
        key={deleting?.chat.id}
        chat={deleting?.chat ?? null}
        open={!!deleting?.open}
        canDelete={!!chatActions}
        onConfirm={(chat) => void rowActions.remove(chat)}
        onClose={(id) =>
          setDeleting((current) =>
            current?.chat.id === id ? { chat: current.chat, open: false } : current,
          )
        }
      />
      {props.onCreateTab && (
        <ResumeChatDialog
          open={!!resuming?.open && props.canEdit}
          onOpenChange={(open) => setResuming((now) => now && { ...now, open })}
          workspace={props.workspace}
          projectId={resuming?.projectId}
          execute={props.execute}
          onTabCreated={({ projectId, tabId }) => props.onSelectTab(projectId, tabId)}
        />
      )}
      {props.workspace?.projects.length ? (
        <ul
          ref={list}
          className="mt-0.5 space-y-0.5"
          onPointerLeave={followRows}
          // Both: the browser sends an "over" only once the pointer rests on one element.
          onDragEnter={overWorkspace}
          onDragOver={overWorkspace}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDropWorkspace(null);
              setDropTab(null);
            }
          }}
          onDrop={(event) => {
            const tab = dropTab.current;
            if (moving?.join && tab) {
              event.preventDefault();
              moving.join(tab);
            } else if (moving?.move && dropWorkspace) {
              event.preventDefault();
              moving.move(dropWorkspace);
            }
            endMove();
          }}
        >
          <RevealItems key={props.workspace.machineId}>
            {props.workspace.projects.map((project) => {
              const expanded = !props.collapsed && isExpanded(project.id);
              // Rendered while the workspace is folded too, so the list can ease open and shut.
              const listed = props.collapsed
                ? []
                : stableOrder(rows.get(project.id) ?? [], shownOrder.get(project.id));
              const selectedRow = listed.find(
                (row) => row.kind === "tab" && row.tabId === selectedTabId,
              );
              const current = currentProjectId === project.id;
              const renderRow = (row: SidebarRow) => {
                const move = moveRow(project, row);
                const join = joinRow(project, row);
                return (
                  <SidebarTabRow
                    key={row.key}
                    row={row}
                    chatBots={chatBots}
                    onSession={props.onSelectAgent}
                    onPane={
                      row.kind === "tab" && props.onSelectPane
                        ? (paneId) => props.onSelectPane?.(row.projectId, row.tabId, paneId)
                        : undefined
                    }
                    selectedPane={props.selection?.paneId}
                    paneMenu={
                      row.kind === "tab" && props.paneMenu
                        ? (paneId) => props.paneMenu?.(row.projectId, row.tabId, paneId)
                        : undefined
                    }
                    moveTargets={moveTargets(project.id)}
                    onMove={move}
                    draggable={!!move || !!join}
                    onMoveDragStart={
                      move || join
                        ? () =>
                            setMoving({
                              projectId: project.id,
                              tabId: row.kind === "tab" ? row.tabId : undefined,
                              move,
                              join,
                            })
                        : undefined
                    }
                    onMoveDragEnd={endMove}
                    now={now}
                    selected={row === selectedRow && current}
                    scheduled={scheduledChats.has(rowChatId(row) ?? "")}
                    onOpen={() => {
                      // A background terminal comes back into a new tab.
                      if (row.kind === "terminal") {
                        background?.reopen(row.terminal);
                        return;
                      }
                      // Opening a session focuses its pane, as the tab bar does;
                      // a pane that has not started yet just has its tab selected.
                      const session =
                        row.kind === "tab" ? (row.chat?.id ?? row.terminal?.id) : row.chat.agent.id;
                      if (session) props.onSelectAgent(session);
                      else if (row.kind === "tab") props.onSelectTab(row.projectId, row.tabId);
                    }}
                    onRename={row.kind === "tab" ? rename(project, row) : undefined}
                    onFork={
                      row.kind === "terminal"
                        ? undefined
                        : row.kind === "closed"
                          ? fork(row.chat.agent)
                          : // A tab of several chats would fork just the first; each pane forks its own.
                            row.chats === 1
                            ? fork(row.chat)
                            : undefined
                    }
                    onPin={pin(rowChat(row))}
                    onDelete={remove(rowChat(row))}
                  />
                );
              };
              return (
                <Fragment key={project.id}>
                  <WorkspaceSidebarItem
                    project={project}
                    parent={parents.get(project.id)}
                    compact={props.collapsed}
                    selected={current && !(expanded && selectedRow)}
                    current={current}
                    expanded={expanded}
                    canEdit={props.canEdit}
                    dropTarget={dropWorkspace === project.id}
                    icon={
                      props.workspace
                        ? icons.get(projectIconKey(props.workspace.epoch, project))
                        : undefined
                    }
                    pullRequests={
                      props.workspace
                        ? pullRequests.workspaces.get(
                            pullRequestKey(props.workspace.epoch, project),
                          )
                        : undefined
                    }
                    onSelect={selectWorkspace}
                    toggles={props.workspaceTap === "toggle" || props.workspaceTap === "open"}
                    onNewTab={props.onNewTab}
                    newTab={
                      props.onCreateTab && {
                        create: (profile, terminalProfileId) => {
                          setWorkspaceExpanded(project.id, true);
                          props.onCreateTab?.(project, profile, terminalProfileId);
                        },
                        resume: () => setResuming({ projectId: project.id, open: true }),
                        shortcuts: current,
                      }
                    }
                    onToggleExpanded={() => setWorkspaceExpanded(project.id, !expanded)}
                    onOpenPullRequests={props.onOpenPullRequests}
                    execute={props.execute}
                    onCommand={props.onCommand}
                  />
                  <WorkspaceTabs project={project} open={expanded}>
                    {listed.map(renderRow)}
                  </WorkspaceTabs>
                </Fragment>
              );
            })}
          </RevealItems>
          {!props.collapsed && removesWorkspaces && (
            <UnavailableChats chats={unavailable} now={now} />
          )}
        </ul>
      ) : null}
    </>
  );
}

/**
 * A workspace's rows, under it. They are there while it is folded too, so the list can open and shut;
 * a workspace that is closing takes its rows with it.
 */
function WorkspaceTabs({
  project,
  open,
  children,
}: {
  project: WorkspaceProject;
  open: boolean;
  children: ReactElement[];
}) {
  const workspace = useContext(RevealItemContext);
  const some = children.length > 0;
  const [there, setThere] = useState(some);
  const [arrives, setArrives] = useState(!some);
  if (some && !there) setThere(true);
  if (!there) return null;
  return (
    <Collapse
      as="li"
      keep
      data-drop-workspace={project.id}
      data-project-chats=""
      open={open && some && workspace?.open !== false}
      appear={arrives}
      onClosed={() => {
        if (some) return;
        setThere(false);
        setArrives(true);
      }}
    >
      <ul data-project-chat-list="" aria-label={`${project.name} tabs`} className="space-y-0.5">
        <RevealItems>{children}</RevealItems>
      </ul>
    </Collapse>
  );
}
