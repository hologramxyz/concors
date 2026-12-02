import type { SharedMachine } from "@concors/api-client";
import { machineHost, type Host } from "@concors/client-core";
import type {
  AgentInfo,
  LayoutNode,
  RemoteChat,
  WorkspaceProject,
  WorkspaceSnapshot,
  WorkspaceTab,
} from "@concors/protocol";

/*
 * "Shared with you": what teammates shared from their own machines, and how a chat of theirs
 * becomes a pane on this person's desk. The control plane says which machines and grants
 * (`GET /shares`), with the names kept when each was shared; while a machine is reachable the
 * names come from the machine itself, which shows only what the grants allow. Pure, so the
 * decisions are tested without a network.
 */

/** "Dashk's machine": how a teammate's machine is named to the people it is shared with. */
export function machineOf(owner: string): string {
  return `${owner}'s machine`;
}

/** How to reach a shared machine, or null when it has no address yet. */
export function sharedHost(entry: SharedMachine): Host | null {
  if (!entry.machine.hostname) return null;
  try {
    return machineHost(entry.machine);
  } catch {
    return null;
  }
}

export interface SharedWorkspace {
  readonly project: Pick<WorkspaceProject, "id" | "name">;
  readonly chats: readonly AgentInfo[];
}

/**
 * The workspaces and chats a shared machine shows this person, in its own order. A chat counts
 * when it is open in one of the workspace's tabs, or was shared on its own (a session grant), so
 * a whole shared workspace lists what its owner has open rather than every chat it ever had.
 * Supervisor and bots never are (the machine does not send them; this is belt and braces).
 */
export function sharedWorkspaces(
  workspace: Pick<WorkspaceSnapshot, "projects"> | null,
  agents: readonly AgentInfo[],
  grants: SharedMachine["grants"],
): SharedWorkspace[] {
  if (!workspace) return [];
  return workspace.projects.map((project) => {
    const open = project.tabs.flatMap((tab) =>
      tab.nodes.flatMap((node) =>
        node.kind === "pane" && node.profile === "chat" && node.sessionId ? [node.sessionId] : [],
      ),
    );
    const single = new Set(
      grants.flatMap((grant) => (grant.p === project.id && grant.s ? [grant.s] : [])),
    );
    const shown = (agent: AgentInfo) =>
      agent.projectId === project.id && !agent.supervisor && !agent.botId;
    const chats = [
      ...open.flatMap((id) => agents.filter((agent) => agent.id === id && shown(agent))),
      ...agents.filter((agent) => shown(agent) && single.has(agent.id) && !open.includes(agent.id)),
    ];
    return { project: { id: project.id, name: project.name }, chats };
  });
}

export interface KeptSharedWorkspace {
  readonly projectId: string;
  readonly name: string;
  /** Chats shared on their own here, by the names kept with their shares. */
  readonly chats: readonly { readonly id: string; readonly name: string }[];
}

/**
 * What was shared on a machine, by the names kept with the shares (`GET /shares`): for while the
 * machine is off or still connecting, and for the phone, which lists it without connecting.
 * Workspaces come in the order of the grants, each once, with the chats shared on their own in
 * it. Anything shared before names were kept has no name and is left out, so a machine with only
 * such shares lists nothing here (the caller shows the machine itself instead).
 */
export function keptShares(entry: Pick<SharedMachine, "grants" | "names">): KeptSharedWorkspace[] {
  const names = new Map(entry.names.workspaces.map((item) => [item.projectId, item.name]));
  const chatNames = new Map(entry.names.chats.map((item) => [item.sessionId, item]));
  const result: KeptSharedWorkspace[] = [];
  for (const projectId of new Set(entry.grants.map((grant) => grant.p))) {
    const chats = [
      ...new Set(
        entry.grants.flatMap((grant) => (grant.p === projectId && grant.s ? [grant.s] : [])),
      ),
    ].flatMap((id) => {
      const kept = chatNames.get(id);
      return kept && kept.projectId === projectId ? [{ id, name: kept.name }] : [];
    });
    const name = names.get(projectId);
    if (name) result.push({ projectId, name, chats });
  }
  return result;
}

/** The pane on this desk that already shows that chat, if one does. */
export function remotePaneOf(
  workspace: Pick<WorkspaceSnapshot, "projects"> | null,
  machineId: string,
  sessionId: string,
): { projectId: string; tabId: string; paneId: string } | null {
  for (const project of workspace?.projects ?? [])
    for (const tab of project.tabs)
      for (const node of tab.nodes)
        if (
          node.kind === "pane" &&
          node.remote?.machineId === machineId &&
          node.remote.sessionId === sessionId
        )
          return { projectId: project.id, tabId: tab.id, paneId: node.id };
  return null;
}

/**
 * Where a shared chat goes on this desk: beside the pane in view (to its right) when a tab is
 * open, else a tab of its own in the workspace in view, else nowhere (the caller opens the
 * teammate's machine instead).
 */
export function remotePanePlacement(
  workspace: WorkspaceSnapshot | null,
  focusedPaneId: string | null,
): { project: WorkspaceProject; tab: WorkspaceTab | null; paneId: string | null } | null {
  const selection = workspace?.selection;
  const project = workspace?.projects.find((item) => item.id === selection?.projectId);
  if (!project) return null;
  const tab = project.tabs.find((item) => item.id === selection?.tabId) ?? null;
  if (!tab || tab.nodes.length >= 63) return { project, tab: null, paneId: null };
  const panes = tab.nodes.filter(
    (node): node is Extract<LayoutNode, { kind: "pane" }> => node.kind === "pane",
  );
  const pane = panes.find((node) => node.id === focusedPaneId) ?? panes.at(-1);
  return { project, tab, paneId: pane?.id ?? null };
}

export function remoteChat(
  entry: Pick<SharedMachine, "machine" | "owner">,
  projectId: string,
  agent: Pick<AgentInfo, "id" | "name">,
): RemoteChat {
  return {
    machineId: entry.machine.id,
    projectId,
    sessionId: agent.id,
    owner: entry.owner.name.trim().slice(0, 120) || "Teammate",
    title: agent.name.trim().slice(0, 120) || "Chat",
  };
}
