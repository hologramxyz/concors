import type { AgentItem } from "@concors/protocol";

export function promptSourceLabel(
  item: Pick<AgentItem, "kind" | "origin" | "trigger">,
  /** The Supervisor that sent it: a bot's name, or "Supervisor" for the original. */
  sender = "Supervisor",
): string | null {
  if (item.kind !== "user") return null;
  if (item.trigger) return `From webhook · ${item.trigger.source}`;
  return item.origin ? `From ${sender}` : null;
}
