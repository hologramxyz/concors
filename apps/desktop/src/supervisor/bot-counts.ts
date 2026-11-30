import type { AgentInfo, SupervisorDelivery } from "@concors/protocol";
import { needsYou } from "./overview-model";

/**
 * The chats each Supervisor answers for, by its container's ID: those one of its conversations
 * sent work to or follows. The original Supervisor also answers for every chat no Supervisor has
 * touched, so each chat on the machine is in at least one Overview.
 */
export function supervisorChats(
  agents: readonly AgentInfo[],
  deliveries: readonly Pick<SupervisorDelivery, "supervisorId" | "sessionId">[],
  watches: readonly { supervisorId: string; sessionId: string }[],
  /** The original Supervisor's container, which takes the chats nobody touched. */
  originalId?: string | undefined,
): Map<string, Set<string>> {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const owned = new Map<string, Set<string>>();
  const touched = new Set<string>();
  for (const { supervisorId, sessionId } of [...deliveries, ...watches]) {
    const supervisor = byId.get(supervisorId);
    if (!supervisor?.supervisor || !byId.has(sessionId)) continue;
    touched.add(sessionId);
    const set = owned.get(supervisor.projectId) ?? new Set<string>();
    set.add(sessionId);
    owned.set(supervisor.projectId, set);
  }
  if (originalId) {
    const set = owned.get(originalId) ?? new Set<string>();
    for (const agent of agents) if (!agent.supervisor && !touched.has(agent.id)) set.add(agent.id);
    owned.set(originalId, set);
  }
  return owned;
}

/** Each Supervisor's Needs you count: how many of its chats (see `supervisorChats`) need you. */
export function supervisorNeedsYou(
  agents: readonly AgentInfo[],
  chats: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, number> {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  return new Map(
    [...chats].map(([projectId, set]) => [
      projectId,
      [...set].filter((id) => {
        const agent = byId.get(id);
        return !!agent && needsYou(agent);
      }).length,
    ]),
  );
}
