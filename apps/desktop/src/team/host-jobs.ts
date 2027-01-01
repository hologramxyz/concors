import { createContext, useContext } from "react";
import type { BotJob } from "@concors/api-client";
import type { AgentInfo } from "@concors/protocol";
import { useFleet } from "@/machines/fleet-context";
import { TeamBindingContext, TeamContext } from "./state";
import { terminalJob } from "./job-control";

export const HostJobsContext = createContext<{
  requestedAt: number;
  data: BotJob[] | undefined | null;
  refresh: () => Promise<void>;
} | null>(null);

export function useAssignment(agent: AgentInfo, explicitMachine?: string) {
  const index = useContext(HostJobsContext);
  const user = useContext(TeamContext)?.user;
  const binding = useContext(TeamBindingContext);
  const fleet = useFleet();
  const machine = explicitMachine ?? binding?.machine ?? fleet?.focused;
  const matches = index?.data?.filter(
    (j) =>
      j.hostId === user &&
      j.machineId === machine &&
      j.projectId === agent.projectId &&
      j.sessions?.includes(agent.id),
  );
  const active = matches?.find((j) => !terminalJob(j));
  return { index, machine, active, latest: active ?? matches?.[0] };
}

/** What the phone loads for the signed-in person. Their bot jobs do not wait for chat sharing: a
 *  stuck bot is answered from its task card, in a team that shares no chats too. */
export function hostIndexes(
  flags: { sessionJobs?: boolean | undefined; chatShares?: boolean | undefined } | null | undefined,
  user: string | null | undefined,
) {
  return {
    jobs: (flags?.sessionJobs && user) || "",
    shares: (flags?.chatShares && user) || "",
  };
}
