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
