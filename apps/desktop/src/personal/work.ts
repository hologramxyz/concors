import type { AgentInfo, SupervisorBrief, WorkspaceSnapshot } from "@concors/protocol";
import { hasConversation } from "@/agents/provider-switch";
import { briefLine } from "./brief";

export const stages = ["Needs you", "Working", "Done"] as const;
export type Stage = (typeof stages)[number];

export interface PersonalTask {
  agent: AgentInfo;
  title: string;
  project: string;
  stage: Stage;
}

/** A task is a view of a chat. Only the agent can change its state. */
export function stageFor(agent: AgentInfo): Stage | null {
  if (
    agent.pending.length ||
    agent.status === "needs_input" ||
    agent.status === "failed" ||
    agent.status === "interrupted" ||
    (agent.queuePaused && agent.queue?.length)
  )
    return "Needs you";
  if (agent.status === "working" || agent.backgroundAgents || agent.queue?.length) return "Working";
  if (agent.status === "done") return "Done";
  if (!hasConversation(agent)) return null;
  return agent.status === "starting" ? "Working" : "Done";
}

export function personalTasks(agents: readonly AgentInfo[], workspace: WorkspaceSnapshot | null) {
  if (!workspace) return [];
  const projects = new Map(
    [...workspace.projects, ...(workspace.closedProjects ?? [])].map((p) => [p.id, p.name]),
  );
  return agents
    .flatMap<PersonalTask>((agent) => {
      const project = projects.get(agent.projectId);
      const stage = stageFor(agent);
      if (agent.supervisor || !project || !stage) return [];
      return [{ agent, stage, project, title: agent.paneName || agent.tabName || agent.name }];
    })
    .sort((a, b) => b.agent.updatedAt.localeCompare(a.agent.updatedAt));
}

/** A finished turn may still have sub-agents running or messages waiting. */
export function taskProgress({ agent, stage }: PersonalTask) {
  if (stage !== "Working") return "";
  const background = agent.backgroundAgents ?? 0;
  const queued = agent.queue?.length ?? 0;
  return [
    background && `${background} background agent${background === 1 ? "" : "s"}`,
    queued && `${queued} queued`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function taskSummary(agent: AgentInfo, brief?: SupervisorBrief) {
  const pending = agent.pending[0];
  if (pending)
    return pending.questions.find((q) => !q.isSecret)?.question || pending.summary || pending.title;
  if (agent.status === "failed")
    return agent.error || "The last turn failed. Check the chat before retrying.";
  if (agent.queuePaused && agent.queue?.length)
    return "Messages are paused. Review the queue to continue.";
  if (agent.status === "interrupted")
    return "Work stopped. Open the chat to give your next instruction.";
  if (brief?.sessionId !== agent.id || brief.turnId !== agent.turnId) return "";
  return briefLine(brief.reply) || briefLine(brief.prompt);
}
