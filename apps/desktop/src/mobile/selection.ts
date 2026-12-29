import {
  UNTITLED_CHAT_NAME,
  type AgentInfo,
  type TerminalInfo,
  type WorkspaceProject,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import type { MobileTarget } from "@concors/client-core";
import { tabPanes, type PaneNode } from "@/workspace/tab-panes";
import { defaultPaneTitle, tabTitle } from "@/workspace/tab-title";
export { tabPanes, type PaneNode } from "@/workspace/tab-panes";
type Agents = readonly Pick<AgentInfo, "id" | "name">[];
type Terminals = readonly Pick<TerminalInfo, "id" | "status" | "foregroundCommand">[];

/**
 * What tells one pane of a split tab from the others, as desktop titles panes: its own name, its
 * chat's title, or the command its terminal runs. Null when it has none yet (a chat nobody wrote
 * in, an idle terminal), which a phone would only show as "Agent" or "Terminal".
 */
function distinctPaneTitle(pane: PaneNode, agents: Agents, terminals: Terminals) {
  if (pane.name) return pane.name;
  const title = defaultPaneTitle(pane, agents, terminals);
  const generic = pane.terminalProfile?.name ?? PROFILE_LABELS[pane.profile];
  return title === UNTITLED_CHAT_NAME || title === generic ? null : title;
}

/** One pane of a split tab: what tells it apart, else the tab's name and its position. */
function paneLabel(
  pane: PaneNode,
  index: number,
  tabName: string,
  agents: Agents,
  terminals: Terminals,
) {
  const title = distinctPaneTitle(pane, agents, terminals);
  // A chat titled like its tab tells it from the tab's other panes no better than nothing.
  return title && title !== tabName ? title : `${tabName} ${index + 1}`;
}

/**
 * Where choosing a project goes: back to the tab it was last left on. The project on screen is
 * only saved as it is left, so behind a page (Tasks, Pull requests) its place is what is on screen
 * now, not what was saved the last time it was left.
 */
export function projectTarget(
  projectId: string,
  onScreen: MobileTarget | null,
  remembered: MobileTarget | undefined,
): MobileTarget {
  return onScreen?.projectId === projectId ? onScreen : (remembered ?? { projectId });
}

/**
 * Mobile calls each leaf a tab, but keeps the original IDs and desktop split tree. A tab with one
 * pane is labelled as desktop's tab strip labels it. Each pane of a split tab is labelled as desktop
 * titles that pane, so four chats in one tab read as their four conversations rather than "Main 1"
 * to "Main 4"; a pane with nothing to tell it apart yet keeps the tab's name and its position.
 * Labels come only from shared names; the shared tab is never changed to flatten it.
 */
export function projectPanes(
  project: WorkspaceProject,
  agents: Agents = [],
  terminals: Terminals = [],
) {
  return project.tabs.flatMap((tab) => {
    const panes = tabPanes(tab);
    const name = tabTitle(tab, agents, terminals);
    return panes.map((pane, index) => ({
      tab,
      pane,
      label: panes.length === 1 ? name : paneLabel(pane, index, name, agents, terminals),
      profileLabel: pane.name ?? pane.terminalProfile?.name ?? PROFILE_LABELS[pane.profile],
    }));
  });
}
export type ProjectPane = ReturnType<typeof projectPanes>[number];

/**
 * A project's chats as desktop groups them: one entry per desktop tab, holding the panes that sit
 * side by side in it. The strip outlines a tab with more than one, and the Projects sheet names and
 * brackets it, so the phone shows which chats share a tab without ever changing the tab.
 */
export function projectTabs(
  project: WorkspaceProject,
  agents: Agents = [],
  terminals: Terminals = [],
) {
  const groups: { tab: ProjectPane["tab"]; name: string; panes: ProjectPane[] }[] = [];
  for (const entry of projectPanes(project, agents, terminals)) {
    const last = groups.at(-1);
    if (last?.tab.id === entry.tab.id) last.panes.push(entry);
    else
      groups.push({ tab: entry.tab, name: tabTitle(entry.tab, agents, terminals), panes: [entry] });
  }
  return groups;
}

/** A stored chat can move between projects. Never open a replacement in a reused pane. */
export function rememberedChat(workspace: WorkspaceSnapshot, target?: MobileTarget | null) {
  if (!target?.sessionId && !target?.paneId) return null;
  const selected = resolveMobileSelection(
    workspace,
    target.sessionId ? { sessionId: target.sessionId } : target,
  );
  if (selected?.pane?.profile !== "chat" || !selected.pane.sessionId) return null;
  if (!target.sessionId && selected.pane.id !== target.paneId) return null;
  return selected;
}

export function resolveMobileSelection(workspace: WorkspaceSnapshot, target: MobileTarget) {
  if (target.sessionId) {
    for (const project of workspace.projects) {
      if (target.projectId && project.id !== target.projectId) continue;
      for (const tab of project.tabs) {
        const pane = tabPanes(tab).find((node) => node.sessionId === target.sessionId);
        if (pane) return { project, tab, pane };
      }
    }
    return null;
  }
  // During a desktop move the old project can still exist, with a different first tab.
  if (target.paneId || target.tabId) {
    for (const project of workspace.projects) {
      for (const tab of project.tabs) {
        if (target.paneId) {
          const pane = tabPanes(tab).find((node) => node.id === target.paneId);
          if (pane) return { project, tab, pane };
        } else if (tab.id === target.tabId) {
          return { project, tab, pane: tabPanes(tab)[0] ?? null };
        }
      }
    }
  }
  const project =
    workspace.projects.find((item) => item.id === target.projectId) ??
    workspace.projects.find((item) => item.id === workspace.selection?.projectId) ??
    workspace.projects[0];
  if (!project) return null;
  const tab = project.tabs.find((item) => item.id === target.tabId) ?? project.tabs[0];
  if (!tab) return { project, tab: null, pane: null };
  const panes = tabPanes(tab);
  return {
    project,
    tab,
    pane: panes.find((item) => item.id === target.paneId) ?? panes[0] ?? null,
  };
}
export const PROFILE_LABELS = {
  chat: "Agent",
  shell: "Terminal",
  codex: "Codex",
  claude: "Claude Code",
  opencode: "OpenCode",
} as const;
