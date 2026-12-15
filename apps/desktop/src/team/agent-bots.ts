import { useContext } from "react";
import { PERSONAL_BOTS_CAPABILITY, type AgentInfo } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";

export type AgentBot = AgentInfo & { personalBot: NonNullable<AgentInfo["personalBot"]> };

/** The machine owns the profile and the session. Neither goes in a team roster. */
export function useAgentBots() {
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const available =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PERSONAL_BOTS_CAPABILITY);
  const bots = agents.filter((a): a is AgentBot => !!a.personalBot && !a.supervisor);
  return { connection, available, bots };
}
