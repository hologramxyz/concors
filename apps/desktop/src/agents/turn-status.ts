import type { AgentItem } from "@concors/protocol";
import { mergeItem, mergeItems } from "@concors/client-core";
import { stepKind, stepTarget } from "./step-groups";
import {
  controlOperation,
  controlStep,
  isConcorsControl,
  toolDisplayName,
  type NameOf,
} from "./tool-label";

export const LIVE_VERBS = {
  tool: "Using",
  command: "Running",
  read: "Reading",
  create: "Creating",
  edit: "Editing",
  search: "Searching for",
  web: "Searching the web for",
  thinking: "Thinking",
};

const isChecklist = (item: AgentItem) =>
  item.kind === "plan" && item.presentation?.steps !== undefined;
const isTool = (item: AgentItem) =>
  item.kind === "tool" && !["thinking", "sub_agent"].includes(item.presentation?.type ?? "");

/** Only the recent turn's status rows, not its entire transcript. */
export function mergeTurnStatus(current: AgentItem[], incoming: AgentItem[]): AgentItem[] {
  const updates = incoming.filter((item) => isChecklist(item) || isTool(item));
  if (!updates.length) return current;
  const [update] = updates;
  const items =
    updates.length === 1 && update ? mergeItem(current, update) : mergeItems(current, updates);
  const turns = [...new Set(items.map((item) => item.turnId).reverse())].slice(0, 2);
  const kept = new Set<AgentItem>();
  for (const turn of turns) {
    const rows = items.filter((item) => item.turnId === turn);
    const plan = rows.findLast(isChecklist);
    if (plan) kept.add(plan);
    for (const tool of rows.filter(isTool).slice(-16)) kept.add(tool);
  }
  return items.filter((item) => kept.has(item));
}

export function activeTurnPlan(items: AgentItem[], turnId: string | null | undefined) {
  const latest = items.findLast((item) => item.turnId === turnId && isChecklist(item));
  return latest?.presentation?.steps?.length ? latest : undefined;
}

export function currentToolLabel(items: AgentItem[], turnId: string | null | undefined) {
  const tool = items.findLast(
    (item) => item.turnId === turnId && item.status === "running" && isTool(item),
  );
  if (!tool) return undefined;
  const kind = stepKind(tool);
  if (!kind) return toolDisplayName(tool.title);
  const target = stepTarget(tool, kind);
  return target ? `${LIVE_VERBS[kind]} ${target}` : LIVE_VERBS[kind];
}

/**
 * What the Supervisor is doing now, in plain words, for the live line under its last message:
 * "Waiting on you" while it asks the person, "Checking Game QA" as it reads a chat, "Reading the
 * Overview" as it looks at what waits and runs, its other steps as their own lines say them while
 * they run ("Sending instructions to Game QA"), and "Thinking" between steps. Never a tool's or a
 * model's name: a step that is not its own tool is "Working".
 */
export function supervisorLiveLine(
  step: AgentItem | undefined,
  nameOf: NameOf,
  waiting: boolean,
): string {
  if (waiting) return "Waiting on you";
  if (!step) return "Thinking";
  if (!isConcorsControl(step) || step.presentation?.type !== "mcp") return "Working";
  const op = controlOperation(step.presentation.input);
  if (!op) return "Thinking";
  if (op.kind === "read") {
    const name = typeof op.sessionId === "string" ? nameOf(op.sessionId)?.trim() : undefined;
    return `Checking ${name || "a chat"}`;
  }
  if (op.kind === "status" || op.kind === "workspaces" || op.kind === "sessions")
    return "Reading the Overview";
  const said = controlStep(step, nameOf, true);
  return said?.target ? `${said.verb} ${said.target}` : "Working";
}
