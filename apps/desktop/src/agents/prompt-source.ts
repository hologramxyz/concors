import type { AgentItem } from "@concors/protocol";

/**
 * Who a prompt came from, above its bubble, when it was not the person typing it here. A bot's
 * chat says who started each run (`startedBy`); work a bot sends elsewhere carries its name.
 */
export function promptSourceLabel(
  item: Pick<AgentItem, "kind" | "origin" | "trigger" | "startedBy">,
  /** The bot whose chat sent it, when `origin` names a bot's chat rather than Supervisor's. */
  originBot?: string,
): string | null {
  if (item.kind !== "user") return null;
  if (item.trigger) return `From webhook · ${item.trigger.source}`;
  const started = item.startedBy;
  if (started && started.kind !== "you" && started.kind !== "webhook")
    return started.kind === "bot" ? `From ${started.label}` : started.label;
  if (item.origin) return `From ${originBot ?? "Supervisor"}`;
  return null;
}
