import type { AgentItem } from "@concors/protocol";

/**
 * How an answered approval or question reads once someone answered it: "Allowed by Dashk",
 * "Declined by you". Null for anything else, and for answers from before authors were kept, which
 * keep the daemon's own words ("Permission: Approved").
 */
export function answeredBy(
  item: Pick<AgentItem, "id" | "kind" | "title" | "text" | "by">,
  name: string,
): string | null {
  if (item.kind !== "system" || !item.by) return null;
  if (item.id.startsWith("async-response:"))
    return item.title === "Question dismissed" ? `Dismissed by ${name}` : `Answered by ${name}`;
  if (!item.id.startsWith("response:")) return null;
  if (item.title === "Questions") return `Answered by ${name}${item.text ? `: ${item.text}` : ""}`;
  if (item.text === "Approved") return `Allowed by ${name}`;
  if (item.text === "Dismissed") return `Declined by ${name}`;
  if (item.text === "Turn canceled") return `Turn canceled by ${name}`;
  return `${item.text}, by ${name}`;
}
