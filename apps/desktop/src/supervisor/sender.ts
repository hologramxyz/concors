import { useContext } from "react";
import type { AgentItem } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { botOf } from "./pane";

/**
 * The name of the Supervisor that sent a message: the bot its sending chat belongs to, or
 * "Supervisor" for the original, and for a sender this window no longer knows.
 */
export function useSenderName(origin: AgentItem["origin"]): string {
  const agents = useAgents();
  const workspace = useContext(TerminalConnectionContext)?.workspace;
  const sender = origin ? agents.find((agent) => agent.id === origin.supervisorId) : undefined;
  return (sender && botOf(workspace, sender.projectId)?.name) || "Supervisor";
}

/**
 * A bot's name now, by its conversation's session ID: notices keep the name a bot had when they
 * were written, so a renamed bot is read by its ID instead. `written` stands in for a conversation
 * this window does not know.
 */
export function useBotNameNow(): (sessionId: string, written: string) => string {
  const agents = useAgents();
  const workspace = useContext(TerminalConnectionContext)?.workspace;
  return (sessionId, written) => {
    const agent = agents.find((value) => value.id === sessionId);
    if (!agent?.supervisor) return written;
    if (agent.projectId === workspace?.supervisor?.id) return "Supervisor";
    return botOf(workspace, agent.projectId)?.name ?? written;
  };
}
