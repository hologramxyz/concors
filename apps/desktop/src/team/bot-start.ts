import type { TeamAction } from "@concors/api-client";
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

/** A queue receipt only acknowledges delivery. A later chat turn must never rewrite a
 * recorded outcome for the original request. Older servers may have neither. */
export function sessionState(
  kind: string,
  receipt: "done" | "failed" | "running" | "stale" | "away",
  completion: "done" | "failed" | "interrupted" | null | undefined,
  live?: AgentInfo["status"],
) {
  if (kind !== "start_session" && kind !== "follow_up" && kind !== "review_pr") return receipt;
  if (completion) return completion;
  if (receipt !== "done") return receipt;
  if (kind === "follow_up") return "sent";
  if (live === "done" || live === "failed" || live === "interrupted") return live;
  if (live === "needs_input") return "needs_input";
  return live === "working" ? "running" : "started";
}

/** Action receipts are returned only to the requester. Resolve them against this machine's
 * current project, never by chat name or by a deep link supplied in model text. */
export function receiptChat(
  action: TeamAction,
  agent: AgentInfo,
  user: string | null | undefined,
  team: string | undefined,
) {
  if (!user || !team || agent.projectId !== action.project || agent.supervisor || agent.personalBot)
    return false;
  const op = action.operation;
  if (agent.botStart && !botStartFor(agent, user, team)) return false;
  if (op.kind === "start_session" && agent.botStart)
    return (
      agent.botStart.actionId === action.id && (!action.sessionId || action.sessionId === agent.id)
    );
  if (action.completionStatus !== "failed") return false;
  if (op.kind === "follow_up")
    return op.sessionId === agent.id && (!action.sessionId || action.sessionId === agent.id);
  return (op.kind === "review_pr" || op.kind === "start_session") && action.sessionId === agent.id;
}
