import { useEffect, useState } from "react";
import type { AgentInfo, TerminalInfo, WorkspaceSnapshot, WorkspaceTab } from "@concors/protocol";
import {
  chatAgentStatus,
  chatDot,
  isLiveTerminalAgent,
  paneAgentStatus,
  strongestDot,
  tabAgentStatuses,
  terminalAgentStatus,
  type AgentDot,
  type AgentStatus,
} from "@/agents/agent-status";
import { agentDisplayStatus } from "@/agents/context";
import { closedChats, type ClosedChat } from "@/agents/closed-chats";
import { backgroundTerminals, terminalActivity } from "@/terminal/background-terminals";
import { mainPane, paneTitle, tabTitle } from "./tab-title";
import { tabPanes, type PaneNode } from "./tab-panes";

/** An open tab, named and iconned after its main pane, so a split tab is one row. */
export interface OpenTabRow {
  readonly kind: "tab";
  readonly key: string;
  readonly projectId: string;
  readonly tabId: string;
  readonly title: string;
  /** The chat its main pane shows, once that chat has started. */
  readonly chat?: AgentInfo | undefined;
  /**
   * How many of its panes are chats. With more than one the row cannot say which a chat action
   * means, so actions for one chat (Fork) are left to each pane's own menu.
   */
  readonly chats: number;
  readonly sessions?: { name: string; status: AgentStatus }[];
  /**
   * Every pane it holds, in reading order, a plain shell included. `sessions` leaves a shell out,
   * so where the sidebar is the only way to a pane (an unfolded phone, whose header has no tabs
   * while the sidebar is open) the row lists these instead.
   */
  readonly panes?: {
    id: string;
    name: string;
    /** Whether it is a terminal, which has no agent's logo to stand for it. */
    terminal: boolean;
    status: AgentStatus | null;
  }[];
  /** The terminal its main pane runs, once it has started. */
  readonly terminal?: TerminalInfo | undefined;
  /** What runs in the main pane when it is a terminal: a coding agent's CLI, or a shell. */
  readonly tool: "chat" | "codex" | "claude" | "opencode" | "shell";
  /** The most urgent dot among its panes, as the tab bar marks each of them. */
  readonly dot: AgentDot | undefined;
  /**
   * Whether an agent in any of its panes is replying or has sub-agents at work. A split tab is one
   * row, so an agent working beside the main pane has to show there too.
   */
  readonly working?: boolean;
  readonly time: string;
}

/** A chat no pane shows any more; it comes back in a tab of its workspace. */
export interface ClosedChatRow {
  readonly kind: "closed";
  readonly key: string;
  readonly projectId: string;
  readonly chat: ClosedChat;
  readonly time: string;
}

/** A terminal whose tab closed while it kept running something; it comes back into a new tab. */
export interface BackgroundTerminalRow {
  readonly kind: "terminal";
  readonly key: string;
  readonly projectId: string;
  readonly terminal: TerminalInfo;
  /** What it runs: a coding agent's name, or the command. */
  readonly title: string;
  readonly time: string;
}

export type SidebarRow = OpenTabRow | ClosedChatRow | BackgroundTerminalRow;

function tabActivity(statuses: readonly AgentStatus[]) {
  return {
    dot: strongestDot(statuses.map((status) => status.dot)),
    working: statuses.some((status) => status.running || status.background > 0),
  };
}

/**
 * Every workspace's rows, in the order the sidebar lists them: its pinned chats, then its open tabs
 * in the tab bar's order, then what was closed and can come back, newest first: chats, and
 * terminals still running. Chats whose workspace was removed are returned apart.
 */
export function sidebarRows(
  workspace: Pick<WorkspaceSnapshot, "projects"> | null,
  chats: readonly AgentInfo[],
  terminals: readonly TerminalInfo[],
  /** What background terminals' tabs were called when they closed. */
  closedNames: ReadonlyMap<string, string> = new Map(),
) {
  const rows = new Map<string, SidebarRow[]>();
  for (const project of workspace?.projects ?? []) {
    const open: SidebarRow[] = project.tabs.map((tab) => {
      const pane = mainPane(tab);
      const chat =
        pane?.profile === "chat" ? chats.find((item) => item.id === pane.sessionId) : undefined;
      const terminalOf = (node: PaneNode | undefined) =>
        node && node.profile !== "chat"
          ? terminals.find((item) => item.id === node.sessionId)
          : undefined;
      const main = terminalOf(pane);
      // Named after the main pane, but a live agent elsewhere in the split speaks for the row
      // when the main pane's has stopped, as the tab's own status icons do.
      const terminal =
        pane?.profile === "chat" || (main && isLiveTerminalAgent(main))
          ? main
          : (tabPanes(tab)
              .map(terminalOf)
              .find((item) => item && isLiveTerminalAgent(item)) ?? main);
      const tool =
        pane?.profile === "chat"
          ? "chat"
          : terminal && isLiveTerminalAgent(terminal)
            ? (terminal.detectedAgent ?? terminal.profile)
            : (pane?.profile ?? "shell");
      return {
        kind: "tab",
        key: `tab:${tab.id}`,
        projectId: project.id,
        tabId: tab.id,
        title: tabTitle(tab, chats, terminals),
        chat,
        sessions: tabPanes(tab).flatMap((node) => {
          const status = paneAgentStatus(node, chats, terminals);
          return status ? [{ name: paneTitle(node, chats, terminals), status }] : [];
        }),
        panes: tabPanes(tab).map((node) => ({
          id: node.id,
          name: paneTitle(node, chats, terminals),
          terminal: node.profile !== "chat",
          status: paneAgentStatus(node, chats, terminals),
        })),
        chats: tabPanes(tab).filter((node) => node.profile === "chat").length,
        terminal,
        tool,
        ...tabActivity(tabAgentStatuses(tab, chats, terminals)),
        time: latestActivity(tab, chats, terminals) ?? firstSeen(tab.id),
      };
    });
    rows.set(project.id, open);
  }
  const closed: SidebarRow[] = [
    ...closedChats(workspace, chats).map((chat) => ({
      kind: "closed" as const,
      key: `closed:${chat.agent.id}`,
      projectId: chat.agent.projectId,
      chat,
      time: chat.agent.updatedAt,
    })),
    ...backgroundTerminals(workspace, terminals).map((terminal) => ({
      kind: "terminal" as const,
      key: `terminal:${terminal.id}`,
      projectId: terminal.projectId,
      terminal,
      title: closedNames.get(terminal.id) ?? terminalActivity(terminal) ?? "Terminal",
      time: terminal.startedAt,
    })),
  ];
  for (const row of closed.sort((a, b) => b.time.localeCompare(a.time)))
    rows.get(row.projectId)?.push(row);
  for (const [id, list] of rows)
    rows.set(id, [...list.filter(rowPinned), ...list.filter((row) => !rowPinned(row))]);
  return { rows, unavailable: unavailableChats(workspace, chats) };
}

/** Whether the row's chat is pinned to the top of its workspace. */
export function rowPinned(row: SidebarRow): boolean {
  return row.kind === "tab"
    ? !!row.chat?.pinned
    : row.kind === "closed"
      ? !!row.chat.agent.pinned
      : false;
}

/**
 * When anything in a tab last happened: the newest of its panes' chats, and of when its terminals
 * started. Not only the main pane's: a prompt in the second pane of a split is news for the tab.
 */
function latestActivity(
  tab: WorkspaceTab,
  chats: readonly AgentInfo[],
  terminals: readonly TerminalInfo[],
): string | undefined {
  let latest: string | undefined;
  for (const pane of tabPanes(tab)) {
    const time =
      pane.profile === "chat"
        ? chats.find((item) => item.id === pane.sessionId)?.updatedAt
        : terminals.find((item) => item.id === pane.sessionId)?.startedAt;
    if (time && (!latest || Date.parse(time) > Date.parse(latest))) latest = time;
  }
  return latest;
}

// A tab that has not started its session yet has no time of its own, so it is timed from when this
// window first listed it.
const seen = new Map<string, string>();
function firstSeen(tabId: string) {
  let time = seen.get(tabId);
  if (!time) seen.set(tabId, (time = new Date().toISOString()));
  return time;
}

/** The agent a row speaks for, chat or CLI, while there is one. */
export function rowAgentStatus(row: SidebarRow): AgentStatus | undefined {
  if (row.kind === "closed") return chatAgentStatus(row.chat.agent);
  if (row.kind === "tab" && row.chat) return chatAgentStatus(row.chat);
  return row.terminal && isLiveTerminalAgent(row.terminal)
    ? terminalAgentStatus(row.terminal)
    : undefined;
}

/**
 * What the row shows before its name: its dot (see `AgentDot`), open or closed, then "working" while
 * an agent replies, sub-agents included, even with its tab closed. A shell running a command, and
 * any terminal still running with its tab closed, is "running". A CLI agent in the background keeps
 * its dot too.
 */
export function rowState(row: SidebarRow): "working" | "running" | AgentDot | undefined {
  // Grey while it runs with its pane closed, idle or not, unless its agent has a dot of its own.
  if (row.kind === "terminal")
    return (
      (isLiveTerminalAgent(row.terminal) && terminalAgentStatus(row.terminal).dot) || "running"
    );
  const chat = row.kind === "closed" ? row.chat.agent : row.chat;
  const dot = row.kind === "tab" ? row.dot : chat && chatDot(chat);
  // A question waits on the user and a failure has stopped, so both outrank work going on; a finish
  // not yet seen does not.
  if (dot === "attention" || dot === "failed") return dot;
  if (row.kind === "tab" && row.working) return "working";
  if (dot) return dot;
  if (chat) {
    const status = agentDisplayStatus(chat);
    if (status !== "starting" && status !== "working" && !chat.backgroundAgents) return undefined;
    return "working";
  }
  if (row.kind === "closed" || !row.terminal) return undefined;
  if (!isLiveTerminalAgent(row.terminal))
    return row.terminal.status === "running" && row.terminal.foregroundCommand
      ? "running"
      : undefined;
  return terminalAgentStatus(row.terminal).running ? "working" : undefined;
}

/**
 * What one pane's row shows, decided as `rowState` decides it for a tab: the phone lists each pane
 * of a split tab as a tab of its own.
 */
export function paneState(
  pane: PaneNode,
  chats: readonly AgentInfo[],
  terminals: readonly TerminalInfo[],
) {
  const chat =
    pane.profile === "chat" ? chats.find((item) => item.id === pane.sessionId) : undefined;
  const terminal =
    pane.profile === "chat" ? undefined : terminals.find((item) => item.id === pane.sessionId);
  return rowState({
    kind: "tab",
    key: pane.id,
    projectId: "",
    tabId: "",
    title: "",
    chat,
    chats: pane.profile === "chat" ? 1 : 0,
    terminal,
    tool: pane.profile,
    dot: paneAgentStatus(pane, chats, terminals)?.dot,
    time: "",
  });
}

/**
 * What a chat with a row of its own shows, decided as `rowState` decides it for a tab showing only
 * that chat: the Supervisor's chat is listed apart from every workspace.
 */
export function chatState(chat: AgentInfo) {
  return rowState({
    kind: "tab",
    key: chat.id,
    projectId: "",
    tabId: "",
    title: "",
    chat,
    chats: 1,
    tool: "chat",
    dot: chatDot(chat),
    time: "",
  });
}

/**
 * History lives in Search and Resume a chat. Keep pins and agents with work or a notification
 * in sight. A background shell only has a row while it runs a command.
 */
export function showInSidebar(row: SidebarRow): boolean {
  if (row.kind === "tab") return true;
  if (row.kind === "closed") return rowPinned(row) || rowState(row) !== undefined;
  if (!isLiveTerminalAgent(row.terminal)) return true;
  const status = terminalAgentStatus(row.terminal);
  return status.running || !!status.dot;
}

/**
 * The status line a row's tooltip shows, only while something is happening: an open chat sitting
 * idle, or finished (its dot says so), needs no label.
 */
export function rowStatusLabel(row: SidebarRow): string | undefined {
  const state = rowState(row);
  if (row.kind === "closed") {
    if (state === "failed") return "Failed";
    if (state === "attention") return "Needs your reply";
    return state === "working" ? "Working" : "Closed";
  }
  // Its pane is closed but it still runs, which a grey dot alone does not say.
  if (row.kind === "terminal") {
    if (state === "attention") return "Closed, needs your reply";
    return isLiveTerminalAgent(row.terminal) && terminalAgentStatus(row.terminal).running
      ? "Closed, working"
      : "Closed and still running";
  }
  if (state === "failed") return "Failed";
  if (state === "attention") return "Needs your reply";
  return state === "working" || state === "running" ? "Working" : undefined;
}

/** Saved chats whose workspace no longer exists, newest first, once per pane they were shown in. */
function unavailableChats(
  workspace: Pick<WorkspaceSnapshot, "projects"> | null,
  chats: readonly AgentInfo[],
): AgentInfo[] {
  if (!workspace) return [];
  const projects = new Set(workspace.projects.map((project) => project.id));
  const latest = new Map<string, AgentInfo>();
  for (const chat of chats) {
    if (
      chat.supervisor ||
      projects.has(chat.projectId) ||
      (chat.turnId === null && !chat.nativeImport)
    )
      continue;
    const key = chat.providerGroupId ?? chat.id;
    const seen = latest.get(key);
    if (!seen || chat.updatedAt > seen.updatedAt) latest.set(key, chat);
  }
  return [...latest.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Keeps rows where they were while the pointer is over the list, so the row under it never moves.
 * Rows that are new since then follow, in their own order.
 */
export function stableOrder<T extends { key: string }>(
  rows: readonly T[],
  previous: readonly string[] | undefined,
): T[] {
  if (!previous) return [...rows];
  const index = new Map(previous.map((key, position) => [key, position]));
  return rows
    .map((row, position) => ({ row, rank: index.get(row.key) ?? previous.length + position }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ row }) => row);
}

/** Ages move on by themselves, so the list repaints once a minute. */
export function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export type WorkspaceTap = "select" | "toggle" | "open";

/**
 * Whether choosing a workspace's row folds it rather than switching to it. The one on screen always
 * folds; another does only where the row is not how a project is picked ("toggle").
 */
export function workspaceRowFolds(tap: WorkspaceTap | undefined, current: boolean): boolean {
  return tap === "toggle" || current;
}
