import type { AgentInfo, SupervisorDelivery } from "@concors/protocol";
import { needsYou } from "./overview-model";

/**
 * Each Supervisor's Needs you count, by its container's ID: the chats needing the person that one
 * of its conversations sent work to or follows. Chats the person started and no Supervisor touched
 * count for none of them; the Overview button's machine-wide count still includes those.
 */
export function supervisorNeedsYou(
  agents: readonly AgentInfo[],
  deliveries: readonly Pick<SupervisorDelivery, "supervisorId" | "sessionId">[],
  watches: readonly { supervisorId: string; sessionId: string }[],
): Map<string, number> {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const owned = new Map<string, Set<string>>();
  for (const { supervisorId, sessionId } of [...deliveries, ...watches]) {
    const supervisor = byId.get(supervisorId);
    const target = byId.get(sessionId);
    if (!supervisor?.supervisor || !target || !needsYou(target)) continue;
    const set = owned.get(supervisor.projectId) ?? new Set<string>();
    set.add(sessionId);
    owned.set(supervisor.projectId, set);
  }
  return new Map([...owned].map(([projectId, set]) => [projectId, set.size]));
}
