import type { AgentInfo } from "@concors/protocol";
import { needsYou } from "./overview-model";

/**
 * The chats each Supervisor answers for, by its container's ID. Each chat is in exactly one: its
 * owner's (the Supervisor that started it or first sent it work), or the original Supervisor's when
 * it has no owner, or one that is gone.
 */
export function supervisorChats(
  agents: readonly AgentInfo[],
  owners: readonly { sessionId: string; projectId: string }[],
  /** Every Supervisor's container ID, the original's included. */
  supervisorIds: readonly string[],
  /** The original Supervisor's container, which takes the chats nobody owns. */
  originalId?: string | undefined,
): Map<string, Set<string>> {
  const known = new Set(supervisorIds);
  const ownerOf = new Map(
    owners
      .filter(({ projectId }) => known.has(projectId))
      .map(({ sessionId, projectId }) => [sessionId, projectId]),
  );
  const chats = new Map<string, Set<string>>();
  for (const agent of agents) {
    if (agent.supervisor) continue;
    const home = ownerOf.get(agent.id) ?? originalId;
    if (!home) continue;
    const set = chats.get(home) ?? new Set<string>();
    set.add(agent.id);
    chats.set(home, set);
  }
  return chats;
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
