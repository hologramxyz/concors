import {
  emptyReply,
  type AgentInfo,
  type SupervisorBrief,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { chatDot } from "@/agents/agent-status";
import { hasConversation } from "@/agents/provider-switch";
import { briefLine } from "./brief";

export const stages = ["Needs you", "Working", "Ready for review", "Done"] as const;
export type Stage = (typeof stages)[number];

export interface PersonalTask {
  agent: AgentInfo;
  title: string;
  project: string;
  stage: Stage;
}

/** A task is a view of a chat. Session activity and read receipts determine its state. */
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
  if (agent.status === "done") return chatDot(agent) === "done" ? "Ready for review" : "Done";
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

/** A reminder can leave the active list without resolving an unanswered permission. */
export function inactiveReminder(task: PersonalTask, now: number) {
  return (
    task.stage === "Needs you" && now - Date.parse(task.agent.updatedAt) >= 7 * 24 * 60 * 60 * 1000
  );
}

/** Keep the most recent work in view. A quiet day should still show the latest finishes. */
export function earlierCount(tasks: readonly PersonalTask[], now: number) {
  if (tasks[0]?.stage !== "Done") return 0;
  const firstOld = tasks.findIndex(
    ({ agent }) => now - Date.parse(agent.updatedAt) > 24 * 60 * 60 * 1000,
  );
  const visible = firstOld > 0 ? Math.min(5, firstOld) : 5;
  return Math.max(0, tasks.length - visible);
}

/** A finished turn may still have sub-agents running or messages waiting: one part each, which
 *  the card sets apart by spacing. */
export function taskProgress({ agent, stage }: PersonalTask): string[] {
  if (stage !== "Working") return [];
  const background = agent.backgroundAgents ?? 0;
  const queued = agent.queue?.length ?? 0;
  return [
    background ? `${background} background agent${background === 1 ? "" : "s"}` : "",
    queued ? `${queued} queued` : "",
  ].filter(Boolean);
}

/** Only show the current turn. A new instruction invalidates the previous turn's preview. */
export function currentBrief(agent: AgentInfo, brief?: SupervisorBrief) {
  return brief?.sessionId === agent.id && brief.turnId === agent.turnId ? brief : undefined;
}

/** A stopped turn may have only a prompt. Label it so it never reads like completed work. */
export function taskRecovery(
  agent: AgentInfo,
  brief: SupervisorBrief | undefined,
  canEdit: boolean,
) {
  const failed = agent.status === "failed";
  if (agent.pending.length || (!failed && agent.status !== "interrupted")) return null;
  if (!failed && agent.queuePaused && agent.queue?.length) return null;

  const turn = agent.turnId && currentBrief(agent, brief);
  const reason = failed ? briefLine(agent.error ?? "", 180) : "";
  const reply = turn && !emptyReply(turn.reply) ? briefLine(turn.reply, 200) : "";
  const prompt = turn ? briefLine(turn.prompt, 200) : "";
  const update = reply && reply !== reason ? reply : "";
  const next = !canEdit
    ? "Open the chat to review the last turn."
    : agent.queue?.length
      ? "Open the chat to review queued messages before continuing."
      : failed
        ? "Send a revised request below or open the chat to investigate."
        : "Tell the agent where to pick up in the message below.";
  return {
    label: update ? "Last update" : "Your request",
    summary: update || (prompt !== reason ? prompt : ""),
    reason,
    next,
  };
}

export function taskSummary(agent: AgentInfo, brief?: SupervisorBrief) {
  const pending = agent.pending[0];
  if (pending) {
    if (pending.kind === "approval") {
      if (pending.plan !== undefined || pending.approvalKind === "plan") return "Review the plan";
      if (pending.approvalKind === "mode") return "Change agent mode?";
      return pending.title === "Allow file changes?"
        ? "Wants to change files"
        : "Wants to run a command";
    }
    const question = pending.questions.find((q) => !q.isSecret);
    return question?.question || pending.title;
  }
  if (agent.status === "failed") return "The last turn failed.";
  if (agent.queuePaused && agent.queue?.length) return "Messages are paused.";
  if (agent.status === "interrupted") return "Work stopped.";
  const turn = currentBrief(agent, brief);
  if (!turn) return "";
  return briefLine(turn.reply, 112, 48) || briefLine(turn.prompt, 112, 48);
}

const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

export function taskCardSummary({ agent, stage, title }: PersonalTask, brief?: SupervisorBrief) {
  if (stage === "Needs you") return taskSummary(agent, brief);
  const current = currentBrief(agent, brief);
  if (stage === "Ready for review" || stage === "Done") {
    const recommended = current?.nextSteps?.find(({ id }) => id === current.recommendedStepId);
    if (recommended) return recommended.label;
  }
  const prompt = briefLine(current?.prompt ?? "", 600);
  const first = sentences.segment(prompt)[Symbol.iterator]().next().value?.segment.trim() ?? "";
  if (first && first !== title)
    return first.length > 112 ? first.slice(0, 111).trimEnd() + "…" : first;
  return stage === "Ready for review" ? "Review the result." : "";
}
