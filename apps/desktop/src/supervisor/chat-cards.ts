import type { SupervisorStatusItem } from "@concors/protocol";

/** How many chat cards an answer shows; the rest are "and N more", opening Overview. */
export const CARDS_SHOWN = 5;

/** The chats an answer mentions, once each in its order: the first five, and how many more. */
export function cardChats(items: readonly SupervisorStatusItem[]): {
  shown: SupervisorStatusItem[];
  more: number;
} {
  const chats = items.filter(
    (entry, index) => items.findIndex((other) => other.sessionId === entry.sessionId) === index,
  );
  return { shown: chats.slice(0, CARDS_SHOWN), more: Math.max(0, chats.length - CARDS_SHOWN) };
}
