import type { BotJob } from "@concors/api-client";
import type { AgentInfo } from "@concors/protocol";
import { api } from "@/auth/api";

export function terminalJob(job: BotJob) {
  return job.status === "done" || job.status === "stopped" || job.status === "stuck";
}

// Wait for the server to suspend any future steering before a host takes over a chat.
// A host assignment can exist on a chat that predates the bot.
export async function takeOverJob(
  agent: AgentInfo,
  user: string | null | undefined,
  assigned?: BotJob,
) {
  if (
    assigned &&
    assigned.hostId === user &&
    assigned.projectId === agent.projectId &&
    assigned.sessions?.includes(agent.id) &&
    !terminalJob(assigned)
  ) {
    if (assigned.status !== "paused")
      await api.updateBotJob(assigned.teamId, assigned.id, { kind: "pause" });
    return;
  }
  const start = agent.botStart;
  if (!start?.jobId || start.userId !== user) return;
  const { jobs } = await api.botJobs(start.teamId);
  const job = jobs.find(
    (j) =>
      j.id === start.jobId &&
      j.teamId === start.teamId &&
      j.hostId === user &&
      j.actions.includes(start.actionId),
  );
  if (job && !terminalJob(job) && job.status !== "paused")
    await api.updateBotJob(start.teamId, job.id, { kind: "pause" });
}

export const jobLabels: Record<BotJob["status"], string> = {
  working: "Working",
  needs_input: "Needs you",
  waiting: "Waiting",
  paused: "Paused",
  done: "Done",
  stuck: "Stuck",
  stopped: "Stopped",
};
