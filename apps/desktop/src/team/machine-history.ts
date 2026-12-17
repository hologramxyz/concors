import type { AgentItem } from "@concors/protocol";
import type { TeamRoomView } from "@concors/api-client";

// Keep attachment references with the original local item so previews use the machine connection.
export function machineHistory(items: readonly AgentItem[], owner: string, botId: string) {
  const attachments = new Map<string, AgentItem>();
  const data: TeamRoomView = { messages: [], turns: [], actions: [], reactions: [] };
  for (const item of items) {
    const user = item.kind === "user";
    if (user && item.attachments?.length) attachments.set(item.id, item);
    else if (
      !item.text ||
      (!user &&
        item.kind !== "assistant" &&
        item.kind !== "plan" &&
        !(item.kind === "system" && item.status === "failed"))
    )
      continue;
    data.messages.push({
      id: item.id,
      userId: user ? owner : null,
      botId: user ? null : botId,
      text: item.text,
      createdAt: item.createdAt,
      threadId: null,
      cards: [],
    });
  }
  return { data, attachments };
}
