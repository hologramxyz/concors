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

/**
 * The reply a personal bot's turn is writing now: the turn's latest message, when it is the bot's
 * own words (not its checklist) and no tool or checklist has come after it. That one is drawn in the
 * turn's working row (conversation.tsx); any other message of the turn is a message of its own,
 * even in the moment between two tools when the turn runs none.
 */
export function writingReply(
  items: readonly AgentItem[],
  status: readonly AgentItem[],
  turnId: string | null | undefined,
) {
  if (!turnId) return undefined;
  let latest: AgentItem | undefined;
  for (const item of items)
    if (
      item.turnId === turnId &&
      (item.kind === "assistant" || item.kind === "plan") &&
      item.text &&
      (!latest || item.position >= latest.position)
    )
      latest = item;
  if (latest?.kind !== "assistant") return undefined;
  const position = latest.position;
  const after = status.some(
    (item) =>
      item.turnId === turnId &&
      item.position > position &&
      (item.kind === "plan" || (item.kind === "tool" && item.presentation?.type !== "thinking")),
  );
  return after ? undefined : latest.id;
}
