import { isPersonalBotChat, watchText, type AgentInfo } from "@concors/protocol";
import { chatName } from "@/agents/chat-actions";
import type { Source } from "@/machines/fleet-context";
import { pullRequestKey, pullRequestStore } from "@/pull-requests/store";
import type { ShareChoice } from "./share-types";
import { canWatch } from "./watch-publisher";
import { sharesBotStarts } from "./watch-state";

export function projectsFor(source: Source) {
  const c = source.connection.transport;
  if (source.indexed || !source.canEdit || !canWatch(c) || !c.workspace) return [];
  const { epoch, projects } = c.workspace;
  const listings = pullRequestStore(c).getSnapshot().workspaces;
  return projects.map((p) => {
    const repos = listings.get(pullRequestKey(epoch, p))?.repositories;
    const slug = repos?.length === 1 ? repos[0]?.name : undefined;
    const repository = slug && /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(slug) ? slug : undefined;
    return { id: p.id, name: p.name, repository };
  });
}

export function shareChoice(
  source: Source,
  agent: AgentInfo,
  teamId: string,
  user: string,
  projects = projectsFor(source),
): ShareChoice | undefined {
  const project = projects.find((p) => p.id === agent.projectId);
  const start = agent.botStart;
  if (!project || agent.supervisor || isPersonalBotChat(agent) || (start && start.userId !== user))
    return;
  // Its own channel lists it under the message that asked for it.
  const origin = start?.teamId === teamId && start.roomId ? start : undefined;
  // A chat a bot started belongs to the person it works for, who shares it like any other.
  // A machine not yet updated still keeps it to that channel.
  const roomOnly = !!start && !sharesBotStarts(source.connection.transport);
  if (roomOnly && !origin) return;
  return {
    machineId: source.host.machineId,
    projectId: agent.projectId,
    sessionId: agent.id,
    title: watchText(chatName(agent)).trim().slice(0, 180) || "Coding chat",
    projectName: watchText(project.name).trim().slice(0, 128) || "Project",
    provider: agent.provider,
    status: agent.status,
    repository: project.repository,
    ...(origin ? { actionId: origin.actionId, roomId: origin.roomId } : {}),
    ...(start ? { startedBy: start.botId } : {}),
    ...(roomOnly ? { roomOnly } : {}),
  };
}
