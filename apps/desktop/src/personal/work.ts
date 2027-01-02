import {
  emptyReply,
  hasChosenChatName,
  type AgentInfo,
  type SupervisorBrief,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { hasConversation } from "@/agents/provider-switch";
import { briefLine } from "./brief";
import { taskAction, webhookTitle } from "./task-action";

export const taskGroups = ["Needs you", "In progress", "Done"] as const;
export type TaskGroup = (typeof taskGroups)[number];

// Only live requests enter the decision queue. A finished turn waits beside them until the person
// replies, picks a next step or marks it done.
export const groupForStage = {
  "Needs you": "Needs you",
  "Ready for review": "Needs you",
  Working: "In progress",
  Done: "Done",
} as const satisfies Record<string, TaskGroup>;
export type Stage = keyof typeof groupForStage;

export interface PersonalTask {
  agent: AgentInfo;
  title: string;
  project: string;
  stage: Stage;
}

export function unreadResult(agent: AgentInfo) {
  return (
    agent.status === "done" &&
    !!agent.turnId &&
    agent.attention?.kind === "done" &&
    !agent.attention.seen
  );
}

/**
 * A task is a view of a chat. A finished turn is the person's to close: it never becomes Done by
 * itself here. `personalTasks` applies Done, which the person (or a quiet check-in) marked.
 */
export function stageFor(agent: AgentInfo): Exclude<Stage, "Done"> | null {
  if (
    agent.pending.length ||
    agent.status === "needs_input" ||
    agent.status === "failed" ||
    agent.status === "interrupted" ||
    (agent.queuePaused && agent.queue?.length)
  )
    return "Needs you";
  if (agent.status === "working" || agent.backgroundAgents || agent.queue?.length) return "Working";
  if (agent.status === "done") return "Ready for review";
  if (!hasConversation(agent)) return null;
  return agent.status === "starting" ? "Working" : "Ready for review";
}

export function personalTasks(
  agents: readonly AgentInfo[],
  workspace: WorkspaceSnapshot | null,
  /** Whether the task was marked done. Machines that do not keep it on the chat pass their own. */
  done: (task: PersonalTask) => boolean = ({ agent }) => !!agent.done,
) {
  if (!workspace) return [];
  const projects = new Map(
    [...workspace.projects, ...(workspace.closedProjects ?? [])].map((p) => [p.id, p.name]),
  );
  return agents
    .flatMap<PersonalTask>((agent) => {
      const project = projects.get(agent.projectId);
      const stage = stageFor(agent);
      if (agent.supervisor || !project || !stage) return [];
      const title = agent.paneName || agent.tabName || agent.name;
      const task = { agent, stage, project, title: webhookTitle(title) ?? title };
      // Work in progress is never done. A request the person has dealt with can be: the machine
      // clears the mark when a new failure or question arrives, which brings the task back.
      return [stage !== "Working" && done(task) ? { ...task, stage: "Done" as const } : task];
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
        : "Tell the agent where to pick up.";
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

export function taskTitle({ agent, title, stage }: PersonalTask, brief?: SupervisorBrief) {
  if (stage === "Needs you" || stage === "Working" || hasChosenChatName(agent)) return title;
  return currentBrief(agent, brief)?.task?.title ?? title;
}

export function taskCardSummary(
  { agent, stage, title }: PersonalTask,
  brief?: SupervisorBrief,
  canEdit = true,
) {
  if (stage === "Needs you") return taskAction(agent, canEdit);
  const current = currentBrief(agent, brief);
  if (stage === "Working") {
    const prompt = current?.prompt ?? "";
    return webhookTitle(prompt) ?? briefLine(prompt, 112, 48);
  }

  if (current?.task) return current.task.oneLiner;
  const steps = stage === "Ready for review" ? current?.nextSteps : undefined;
  const recommended = steps?.find(({ id }) => id === current?.recommendedStepId);
  if (recommended && canEdit) return recommended.label;
  if (steps?.[0] && canEdit) {
    if (steps.length === 1) return steps[0].label;
    return `Choose from ${steps.length} next steps, including “${steps[0].label}”`;
  }

  // Older turns have no proposed actions. Show what came back, never replay the original ask.
  const reply = current?.reply ?? "";
  const result = emptyReply(reply) ? "" : briefLine(reply, 96, 48);
  const outcome =
    result && result !== title && result !== current?.prompt && !webhookTitle(result) ? result : "";
  const files = current?.files;
  const changed = files ? `${files} file${files === 1 ? "" : "s"}` : "";
  return outcome || (changed ? `${changed} changed` : "");
}
