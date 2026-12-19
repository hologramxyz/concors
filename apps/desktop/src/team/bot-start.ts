import type { AgentInfo } from "@concors/protocol";

export function botStartFor(
  agent: AgentInfo | undefined,
  userId: string | null | undefined,
  teamId: string | undefined,
) {
  const start = agent?.botStart;
  return start && start.userId === userId && start.teamId === teamId ? start : undefined;
}
