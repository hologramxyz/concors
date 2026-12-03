import type { Channel, DmMember, DmMessage, DmReaction } from "@concors/api-client";

/*
 * The pure parts of channels in the app (docs/channels.md): ordering the list, grouping rows the
 * way Slack does, where the red New line goes, day lines, reactions toggled at once on screen, and
 * what a chat started from a thread gets to bring along. The server decides who may read what;
 * nothing here hides anything.
 */

/** Channels after a poll: changed ones replace theirs, left ones go, by name. */
export function mergeChannels(
  current: readonly Channel[],
  changed: readonly Channel[],
  removed: readonly string[],
): Channel[] {
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const channel of changed) byId.set(channel.id, channel);
  for (const id of removed) byId.delete(id);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Who wrote a message, as one key: a person by account, a bot by membership. */
export function authorKey(message: Pick<DmMessage, "author">): string | null {
  const author = message.author;
  if (author.kind === "system") return null;
  return author.kind === "person" ? `p:${author.userId ?? author.name}` : `b:${author.memberId}`;
}

/** The same person again within this long drops their face and name. */
export const GROUP_MS = 5 * 60_000;

/** Whether `message` continues `previous` without its own face and name. */
export function grouped(
  previous: Pick<DmMessage, "author" | "createdAt"> | undefined,
  message: Pick<DmMessage, "author" | "createdAt">,
): boolean {
  if (!previous) return false;
  const key = authorKey(message);
  if (!key || key !== authorKey(previous)) return false;
  const gap = Date.parse(message.createdAt) - Date.parse(previous.createdAt);
  return gap >= 0 && gap <= GROUP_MS && sameDay(previous.createdAt, message.createdAt);
}

export function isMine(message: Pick<DmMessage, "author">, userId: string): boolean {
  return message.author.kind === "person" && message.author.userId === userId;
}

/**
 * Where the red New line goes: before the first message, after the reader's last read, that
 * someone else wrote. Null when there is nothing new.
 */
export function newLineAt(
  messages: readonly Pick<DmMessage, "seq" | "author">[],
  lastReadSeq: number | null,
  userId: string,
): number | null {
  if (lastReadSeq === null) return null;
  const first = messages.find(
    (m) => m.seq > lastReadSeq && m.author.kind !== "system" && !isMine(m, userId),
  );
  return first?.seq ?? null;
}

function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** A day line's label: Today, Yesterday, or the date. */
export function dayLabel(at: string, now = new Date()): string {
  const date = new Date(at);
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Messages cut into days, oldest first, for the sticky day lines. */
export function byDay<T extends Pick<DmMessage, "createdAt">>(
  messages: readonly T[],
): { day: string; messages: T[] }[] {
  const days: { day: string; messages: T[] }[] = [];
  for (const message of messages) {
    const last = days.at(-1);
    const first = last?.messages[0];
    if (last && first && sameDay(first.createdAt, message.createdAt)) last.messages.push(message);
    else days.push({ day: message.createdAt, messages: [message] });
  }
  return days;
}

/** "4:52 PM" today; with the date on another day. */
export function messageTime(at: string, now = new Date()): string {
  const date = new Date(at);
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

/**
 * A message's time on its row: only the time under a day line, which already says the day; the
 * date too where no day line shows (a thread).
 */
export function rowTime(at: string, underDayLine: boolean, now = new Date()): string {
  return underDayLine
    ? new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : messageTime(at, now);
}

/** "4:52", for a grouped row's time on hover. */
export function shortTime(at: string): string {
  return new Date(at)
    .toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    .replace(/\s?[AP]M$/i, "");
}

/** The reactions the picker offers: a quick "seen" or "OK" without a message. */
export const REACTION_EMOJI = ["👀", "✅", "🙌", "👍", "🎉", "❤️"] as const;

/**
 * A reaction toggled by the reader, shown at once while the server is asked: theirs added or taken
 * back, and an emoji nobody has left any more gone.
 */
export function toggleReaction(
  reactions: readonly DmReaction[],
  emoji: string,
  me: { id: string; name: string },
): { reactions: DmReaction[]; on: boolean } {
  const current = reactions.find((r) => r.emoji === emoji);
  const on = !current?.mine;
  if (!current)
    return {
      reactions: [
        ...reactions,
        { emoji, count: 1, people: [{ userId: me.id, name: me.name }], mine: true },
      ],
      on,
    };
  const next = reactions
    .map((r) =>
      r.emoji !== emoji
        ? r
        : on
          ? {
              ...r,
              count: r.count + 1,
              mine: true,
              people: [...r.people, { userId: me.id, name: me.name }],
            }
          : {
              ...r,
              count: r.count - 1,
              mine: false,
              people: r.people.filter((p) => p.userId !== me.id),
            },
    )
    .filter((r) => r.count > 0);
  return { reactions: next, on };
}

/** "You, Dashk and Simone", for a reaction's tooltip. */
export function reactionNames(reaction: DmReaction, userId: string): string {
  const names = reaction.people.map((p) => (p.userId === userId ? "You" : p.name));
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "3 replies". */
export function repliesLabel(count: number): string {
  return `${count} ${count === 1 ? "reply" : "replies"}`;
}

/** A thread's short name, from its first words: "Hold the signup email". */
export function shortTitle(text: string, words = 4): string {
  const short = text.trim().split(/\s+/).slice(0, words).join(" ");
  return short.replace(/[.,:;!?]+$/, "") || "Thread";
}

/**
 * A channel name as the server keeps it: lower case, words joined by dashes, nothing else. Shown
 * under the Name field so nobody is surprised by what the channel is called.
 */
export function channelName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^\p{L}\p{N}-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

/** Links in a message's text, without the punctuation that ends a sentence. */
export function linksIn(body: string): string[] {
  const found = body.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [];
  return [...new Set(found.map((url) => url.replace(/[.,;:!?]+$/, "")))];
}

/** "concors.dev/pricing", for a link's chip. */
export function linkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

/** Mentions in a channel: badge counts for the sidebar. */
export function mentionTotal(channels: readonly Pick<Channel, "mentions">[]): number {
  return channels.reduce((sum, c) => sum + c.mentions, 0);
}

/** A thread written out for an agent: who said what, oldest first. */
export function threadMarkdown(
  channel: Pick<Channel, "name">,
  messages: readonly Pick<DmMessage, "author" | "body" | "createdAt">[],
): string {
  const lines = [`# Thread in #${channel.name}`, ""];
  for (const message of messages) {
    if (message.author.kind === "system") continue;
    const at = new Date(message.createdAt).toISOString().slice(0, 16).replace("T", " ");
    lines.push(
      `**${message.author.name}** (${at} UTC):`,
      "",
      message.body.trim() || "(a chat)",
      "",
    );
  }
  return lines.join("\n");
}

/** Members by id, for names in mentions and tags. */
export function membersById(channel: Pick<Channel, "members">): Map<string, DmMember> {
  return new Map(channel.members.map((m) => [m.id, m]));
}
