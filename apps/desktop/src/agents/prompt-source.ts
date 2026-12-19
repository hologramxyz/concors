import type { AgentItem } from "@concors/protocol";

/**
 * Where a prompt came from, in parts the line sets apart with space: "From webhook" and its source,
 * or "From Supervisor".
 */
export function promptSourceLabel(
  item: Pick<AgentItem, "kind" | "origin" | "trigger">,
): string[] | null {
  if (item.kind !== "user") return null;
  if (item.trigger) return ["From webhook", item.trigger.source];
  return item.origin ? ["From Supervisor"] : null;
}
