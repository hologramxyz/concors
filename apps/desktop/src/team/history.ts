import type { TeamRoomView } from "@concors/api-client";

// Each history page is exclusive of the cursor used to fetch it. Keep that cursor for edits,
// since the oldest message on the live page changes as the conversation advances.
export interface HistoryPage {
  cursor: string;
  page: TeamRoomView;
}

/** Retain just the rows pushed out of the live window, including their per-message metadata. */
export function displacedPage(previous: TeamRoomView, latest: TeamRoomView): HistoryPage | null {
  const cursor = latest.before;
  if (!cursor || cursor === previous.before) return null;
  const live = new Set(latest.messages.map((m) => m.id));
  const messages = previous.messages.filter((m) => !live.has(m.id));
  if (!messages.length) return null;
  const ids = new Set(messages.map((m) => m.id));
  const cards = new Set(messages.flatMap((m) => m.cards.map((c) => c.id)));
  return {
    cursor,
    page: {
      before: previous.before,
      messages,
      reactions: previous.reactions.filter((r) => ids.has(r.messageId)),
      savedIds: previous.savedIds?.filter((id) => ids.has(id)),
      actions: previous.actions.filter((a) => cards.has(a.id)),
      ...(previous.tasks && { tasks: previous.tasks.filter((t) => ids.has(t.messageId)) }),
      turns: previous.turns.filter((t) => ids.has(t.messageId)),
    },
  };
}
