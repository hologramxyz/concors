import type { AgentInfo } from "./agents.ts";
import { finishedStage, type WorkStage } from "./work-stage.ts";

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

/**
 * What a card says, in Overview's words: "Needs you", "Working", or once finished "Ready for
 * review" while it has changed files not yet committed, else "Done".
 */
export function dmCardStage(card: { status: DmCardStatus; filesChanged: number }): WorkStage {
  return card.status === "working"
    ? "Working"
    : card.status === "needs_you"
      ? "Needs you"
      : finishedStage(card.filesChanged);
}
