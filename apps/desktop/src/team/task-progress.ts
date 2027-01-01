import type { TASK_ACTIVITIES } from "@concors/api-client";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import { stepKind } from "@/agents/step-groups";
import { activeTurnPlan, currentTool } from "@/agents/turn-status";
import { workingFace } from "./working-face";

export interface TaskProgress {
  state: "working" | "needs_input";
  waiting?: "question" | "approval";
  activity?: (typeof TASK_ACTIVITIES)[number];
  step?: { now: number; total: number };
}

/**
 * What a channel may know of a coding chat while it runs: a word for what it is doing and how far
 * through its checklist it is. Never a file, a command, a question or a checklist's own text.
 */
export function taskProgress(
  agent: Pick<AgentInfo, "status" | "turnId" | "pending">,
  items: AgentItem[],
): TaskProgress | undefined {
  const pending = agent.pending[0];
  if (pending || agent.status === "needs_input")
    return {
      state: "needs_input",
      waiting: pending && pending.kind !== "approval" ? "question" : "approval",
    };
  if (agent.status !== "working" && agent.status !== "starting") return undefined;
  const steps = activeTurnPlan(items, agent.turnId)?.presentation?.steps;
  const done = steps?.filter((step) => step.status === "completed").length ?? 0;
  const { state } = workingFace(items, agent.turnId);
  const tool = currentTool(items, agent.turnId);
  const kind = tool && stepKind(tool);
  const activity =
    agent.status === "starting"
      ? "starting"
      : state === "planning" || state === "reading" || state === "searching"
        ? state
        : kind === "edit" || kind === "create"
          ? "editing"
          : kind === "command"
            ? "running"
            : tool
              ? "working"
              : "thinking";
  return {
    state: "working",
    activity,
    ...(steps?.length
      ? { step: { now: Math.min(done + 1, steps.length), total: steps.length } }
      : {}),
  };
}
