import { useContext } from "react";
import { PERSONAL_BOTS_CAPABILITY, type AgentInfo } from "@concors/protocol";
import { useTeam } from "./state";
import { useAgents } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";

export type AgentBot = AgentInfo & { personalBot: NonNullable<AgentInfo["personalBot"]> };

/** The machine owns the profile and the session. Neither goes in a team roster. */
export function workspaceBots(agents: readonly AgentInfo[], workspaceId: string | undefined) {
  return agents.filter(
    (a): a is AgentBot =>
      !!a.personalBot && !a.supervisor && a.personalBot.workspaceId === workspaceId,
  );
}
export function useAgentBots() {
  const { activeTeam } = useTeam();
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const available =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PERSONAL_BOTS_CAPABILITY);
  const bots = workspaceBots(agents, activeTeam?.id);
  return { connection, available, bots };
}
