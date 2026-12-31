import type { TeamTask } from "@concors/api-client";
import type { AgentInfo, AgentResult } from "@concors/protocol";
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

/**
 * Ends the turn a task's chat is on. The turn can end, or a new one can start, while the press is on
 * its way, so this follows what the chat says now rather than what it said at the press.
 */
export async function interruptChat(
  now: () => Pick<AgentInfo, "turnId" | "status"> | undefined,
  interrupt: (turnId: string) => Promise<Pick<AgentResult, "outcome"> | undefined>,
  pause = () => new Promise<void>((resolve) => window.setTimeout(resolve, 300)),
) {
  let refused = "";
  for (let attempt = 0; attempt < 10; attempt++) {
    const chat = now();
    if (!chat?.turnId || !["starting", "working", "needs_input"].includes(chat.status)) return;
    // A turn that is still starting cannot be interrupted yet.
    if (!chat.turnId.startsWith("pending:")) {
      const result = await interrupt(chat.turnId);
      if (result?.outcome.status !== "error") return;
      refused = result.outcome.message;
    }
    await pause();
  }
  throw new Error(refused || "The coding chat is still starting. Try again in a moment.");
}
