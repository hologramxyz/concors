import type { AgentItem } from "@concors/protocol";
import { mergeItem, mergeItems } from "@concors/client-core";
import { stepKind, stepTarget } from "./step-groups";
import { toolDisplayName } from "./tool-label";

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

/** The tool the turn is running now, if any. */
export function currentTool(items: AgentItem[], turnId: string | null | undefined) {
  return items.findLast(
    (item) => item.turnId === turnId && item.status === "running" && isTool(item),
  );
}

/** Whether the turn's latest status is its checklist, written after its last tool. */
export function planningNow(items: AgentItem[], turnId: string | null | undefined) {
  const latest = items
    .filter((item) => item.turnId === turnId && (isChecklist(item) || isTool(item)))
    .reduce<AgentItem | undefined>(
      (last, item) => (!last || item.position >= last.position ? item : last),
      undefined,
    );
  return !!latest && isChecklist(latest);
}

export function currentToolLabel(items: AgentItem[], turnId: string | null | undefined) {
  const tool = currentTool(items, turnId);
  if (!tool) return undefined;
  const kind = stepKind(tool);
  if (!kind) return toolDisplayName(tool.title);
  const target = stepTarget(tool, kind);
  return target ? `${LIVE_VERBS[kind]} ${target}` : LIVE_VERBS[kind];
}
