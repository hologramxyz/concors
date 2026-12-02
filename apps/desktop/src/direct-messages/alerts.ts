import type { DmConversation } from "@concors/api-client";

/*
 * Alerts for new direct messages on this computer: a sound and a desktop notification when a
 * message or a bot's answer arrives in one of your conversations, as the phone gets a push for
 * (concors-server `push/direct-messages.ts`). They follow Settings → Notifications like agent
 * alerts do, and stay quiet for:
 *
 * - your own messages, and notes from Concors itself;
 * - what was already there when the app opened;
 * - the conversation you are looking at, while this window is in front;
 * - a burst: once told of an unread message in a conversation, not again for two minutes while
 *   it stays unread (the same rule as the phone's).
 *
 * The alert says the conversation and who wrote, never the text, like the phone's.
 */

/** Told of an unread message in a conversation this recently: not again until it is read. */
export const DM_QUIET_MS = 2 * 60_000;

export interface DmAlert {
  /** Once per message: `conversation:seq`. */
  key: string;
  conversationId: string;
  /** A bot's answer to a tag sounds like an agent finishing; a person's message like a request. */
  kind: "message" | "reply";
  title: string;
  body: string;
}

/** What arrived between two polls that deserves an alert. */
export function newMessageAlerts(
  previous: readonly DmConversation[],
  next: readonly DmConversation[],
  alerted: ReadonlyMap<string, number>,
  now: number,
): DmAlert[] {
  const alerts: DmAlert[] = [];
  for (const conversation of next) {
    const last = conversation.lastMessage;
    if (!last || !conversation.unread || last.seq <= conversation.lastReadSeq) continue;
    // "You" is how the server names one's own messages; system notes have no author.
    if (!last.authorName || last.authorName === "You") continue;
    const before = previous.find((c) => c.id === conversation.id);
    if (before?.lastMessage && before.lastMessage.seq >= last.seq) continue;
    const told = alerted.get(conversation.id);
    if (before?.unread && told !== undefined && now - told < DM_QUIET_MS) continue;
    const bot = conversation.members.some((m) => m.kind === "bot" && m.name === last.authorName);
    alerts.push({
      key: `${conversation.id}:${last.seq}`,
      conversationId: conversation.id,
      kind: bot ? "reply" : "message",
      title: conversation.name,
      body: bot ? `${last.authorName} replied.` : `New message from ${last.authorName}.`,
    });
  }
  return alerts;
}
