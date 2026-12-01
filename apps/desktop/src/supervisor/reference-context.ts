import { createContext } from "react";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";

import { referenceLabel, type SupervisorReference } from "./reference-text";
export type { SupervisorReference } from "./reference-text";

export const SupervisorReferences = createContext<readonly SupervisorReference[]>([]);
/** The mentionable chats no open pane shows, which the mention list folds under Closed. */
export const SupervisorClosedReferences = createContext<ReadonlySet<string>>(new Set());

export function supervisorAgentName(agent: AgentInfo) {
  return agent.paneName || agent.tabName || agent.name;
}

/**
 * What `@` can mention: the agents in the machine's workspaces, the most recently active first,
 * since the session just run is the one most likely meant, then the workspaces themselves.
 */
export function supervisorReferences(
  workspace:
    | (Pick<WorkspaceSnapshot, "projects" | "closedProjects"> & {
        supervisor?: { id: string } | undefined;
        bots?: readonly { id: string }[] | undefined;
      })
    | null,
  agents: readonly AgentInfo[],
): SupervisorReference[] {
  const projects = [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])];
  const workspaces = new Map(projects.map((project) => [project.id, project.name]));
  // A bot is named as a bot, never as a chat: no conversation in a Supervisor's container is one.
  const bots = new Set([
    workspace?.supervisor?.id,
    ...(workspace?.bots ?? []).map((bot) => bot.id),
  ]);
  return [
    ...agents
      .filter(
        (agent) =>
          !agent.supervisor && !bots.has(agent.projectId) && workspaces.has(agent.projectId),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((agent) => ({
        id: agent.id,
        kind: "Agent" as const,
        label: referenceLabel(supervisorAgentName(agent)),
        workspace: workspaces.get(agent.projectId) ?? "",
      })),
    ...projects.map((project) => ({
      id: project.id,
      kind: "Workspace" as const,
      label: referenceLabel(project.name),
    })),
  ];
}

/**
 * The bots an `@` can name from a bot's chat: every Supervisor but the one whose chat it is, the
 * original first, each with its role.
 */
export function botReferences(
  supervisorId: string | undefined,
  bots: readonly { id: string; name: string; role?: string | undefined }[],
  currentId: string | null | undefined,
): SupervisorReference[] {
  const all = [...(supervisorId ? [{ id: supervisorId, name: "Supervisor" }] : []), ...bots];
  return all
    .filter((bot) => bot.id !== currentId)
    .map((bot) => ({
      id: bot.id,
      kind: "Bot" as const,
      label: referenceLabel(bot.name),
      ...("role" in bot && bot.role ? { role: bot.role } : {}),
    }));
}
