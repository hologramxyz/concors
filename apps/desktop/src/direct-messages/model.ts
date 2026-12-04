import type { DmConversation, DmMember, DmMessage } from "@concors/api-client";

/*
 * The pure parts of direct messages in the app: merging what polling brings, naming members,
 * and matching what an `@` typed in the composer may name. The server decides who may read what
 * (docs/direct-messages.md); nothing here hides anything.
 */

/** Conversations after a poll: changed ones replace theirs, left ones go, newest first. */
export function mergeConversations(
  current: readonly DmConversation[],
  changed: readonly DmConversation[],
  removed: readonly string[],
): DmConversation[] {
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const conversation of changed) byId.set(conversation.id, conversation);
  for (const id of removed) byId.delete(id);
  return [...byId.values()].sort((a, b) =>
    (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(
      a.lastMessage?.createdAt ?? a.createdAt,
    ),
  );
}

/** Messages by `seq`, oldest first; a newer copy of a message (a card that moved on) wins. */
export function mergeMessages(
  current: readonly DmMessage[],
  page: readonly DmMessage[],
): DmMessage[] {
  const bySeq = new Map(current.map((m) => [m.seq, m]));
  for (const message of page) bySeq.set(message.seq, message);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/** "2 people, 1 bot", for a conversation's header. */
export function membersSummary(members: readonly Pick<DmMember, "kind">[]): string {
  const people = members.filter((m) => m.kind === "person").length;
  const bots = members.length - people;
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return bots
    ? `${part(people, "person", "people")}, ${part(bots, "bot", "bots")}`
    : part(people, "person", "people");
}

/** Everyone but the reader: whose faces a conversation's row shows. */
export function othersOf(members: readonly DmMember[], userId: string): DmMember[] {
  return members.filter((m) => !(m.kind === "person" && m.userId === userId));
}

/** Unread messages across conversations, for the sidebar. */
export function unreadTotal(conversations: readonly Pick<DmConversation, "unread">[]): number {
  return conversations.reduce((sum, c) => sum + c.unread, 0);
}

/** The `@` being typed just before the caret, if any: its start and what follows it. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]{0,40})$/.exec(before);
  const query = match?.[2];
  if (query === undefined) return null;
  return { start: caret - query.length - 1, query };
}

/** Candidates whose name starts a word with the query, case-insensitively, at most `limit`. */
export function matchNames<T extends { name: string }>(
  candidates: readonly T[],
  query: string,
  limit = 6,
): T[] {
  const needle = query.toLowerCase();
  return candidates
    .filter((c) =>
      c.name
        .toLowerCase()
        .split(/\s+/)
        .some((word) => word.startsWith(needle)),
    )
    .slice(0, limit);
}

/** The mentions a message still carries when sent: those whose `@Name` is still in its text. */
export function keptMentions<T extends { name: string }>(text: string, picked: readonly T[]): T[] {
  return picked.filter(
    (item, index) =>
      text.includes(`@${item.name}`) && picked.findIndex((p) => p.name === item.name) === index,
  );
}

/**
 * The chats in view that are this person's to post as cards: the ones they started, and on a
 * machine they own also the ones from before sharing, which have no `createdBy`. A teammate's chat
 * they may only watch is not theirs to share.
 */
export function ownChats<T extends { createdBy?: { id: string } | undefined }>(
  chats: readonly T[],
  meId: string | undefined,
  ownsMachine: boolean,
): T[] {
  if (!meId) return [];
  return chats.filter((chat) => (chat.createdBy ? chat.createdBy.id === meId : ownsMachine));
}

/** How far a tagged bot got, in words for under the message; null once it answered. */
export function tagStatusLabel(name: string, status: string): string | null {
  if (status === "pending") return `Waiting for ${name}`;
  if (status === "delivered") return `${name} is answering`;
  return null;
}
