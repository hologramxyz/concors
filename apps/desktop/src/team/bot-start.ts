import type { AgentInfo } from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import type { Source } from "@/machines/fleet-context";

interface LocalBotChatSource<T> {
  machine: string;
  agents: AgentInfo[];
  connection: T | null;
}

export function connectedBotChatSource<
  T extends { state: Pick<DaemonConnection["state"], "status"> },
>(
  machine: string,
  local: LocalBotChatSource<T>,
  sources:
    | readonly (Pick<Source, "agents"> & {
        host: Pick<Source["host"], "machineId">;
        connection: { transport: T | null };
      })[]
    | undefined,
) {
  const source = sources?.find(({ host }) => host.machineId === machine);
  const candidate =
    machine === local.machine
      ? local
      : { agents: source?.agents ?? [], connection: source?.connection.transport };
  return candidate.connection?.state.status === "ready"
    ? { agents: candidate.agents, connection: candidate.connection }
    : undefined;
}

export function botStartFor(
  agent: AgentInfo | undefined,
  userId: string | null | undefined,
  teamId: string | undefined,
) {
  const start = agent?.botStart;
  return start && start.userId === userId && start.teamId === teamId ? start : undefined;
}
