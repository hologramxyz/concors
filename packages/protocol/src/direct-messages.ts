import type { AgentInfo } from "./agents.ts";

/**
 * Direct messages live on the control plane (docs/direct-messages.md); the daemon only answers
 * bots' tags and reports on the chats session cards show. These are the parts both sides agree on.
 */

/** What a session card says about its chat. */
export type DmCardStatus = "working" | "needs_you" | "done";

/** A chat's card status: waiting for someone, still going, or finished for now. */
export function dmCardStatus(
  agent: Pick<AgentInfo, "status" | "pending" | "backgroundAgents">,
): DmCardStatus {
  if (agent.status === "needs_input" || agent.pending.length) return "needs_you";
  if (agent.status === "starting" || agent.status === "working" || agent.backgroundAgents)
    return "working";
  return "done";
}

/** "Working", "Needs you" or "Done", as cards and pickers say it. */
export function dmCardStatusLabel(status: DmCardStatus): string {
  return status === "working" ? "Working" : status === "needs_you" ? "Needs you" : "Done";
}
