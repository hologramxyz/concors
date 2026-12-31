/**
 * Where a channel's "New" line stands: above the first message the person had not read. One that
 * arrives while they are at the end of the open channel is read as it comes, so it gets no line.
 */
interface Message {
  id: string;
  createdAt: string;
  userId?: string | null | undefined;
}

const time = (at: string | null | undefined) => (at ? Date.parse(at) || 0 : 0);

/** The first message by someone else after `read`. A channel never opened before has no line. */
export function firstUnread<T extends Message>(
  messages: readonly T[],
  read: string | undefined,
  user: string | null,
): T | undefined {
  if (!read) return undefined;
  return messages.find((m) => time(m.createdAt) > time(read) && m.userId !== user);
}

/**
 * How far the channel is read once `messages` are on screen. `known` is the newest time there was
 * before them: what was already unread then keeps its line, and so does what follows it.
 */
export function readOnArrival<T extends Message>(
  messages: readonly T[],
  read: string | undefined,
  user: string | null,
  known: string | null,
): string | undefined {
  const first = firstUnread(messages, read, user);
  if (!first || time(first.createdAt) <= time(known)) return read;
  return messages.at(-1)?.createdAt ?? read;
}
