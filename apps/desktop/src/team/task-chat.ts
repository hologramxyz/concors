import type { TeamTask } from "@concors/api-client";
import type { Fleet } from "@/machines/fleet-context";

/** The host's own chat behind a task, when this app is connected to its machine. */
export function taskChat(task: TeamTask, user: string | null, fleet: Fleet | null) {
  if (!user || task.hostId !== user) return undefined;
  const source = fleet?.sources.find((s) => s.host.machineId === task.machineId && !s.indexed);
  const id = task.sessions?.at(-1);
  const agent =
    id && source?.connection.state.status === "ready"
      ? source.agents.find((a) => a.id === id && a.projectId === task.projectId)
      : undefined;
  return { source, agent };
}
