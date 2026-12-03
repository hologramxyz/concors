import { ids } from "./fixtures";
import { DASHK, demoTeam, ME, SIMONE } from "./direct-messages";

/*
 * Channels for the phone demo, opt in with `?demo-channels` (which also puts the demo person in
 * the Hologram team): #launch, with a thread, reactions, a live chat card, a bot and unread
 * messages under the New line; #design, private; and #research, public, to find in Browse and
 * join. Messages, replies and reactions sent are kept, a bot tagged in a thread answers there,
 * and a chat shared with a channel is kept so its card opens. The real rules live on the control
 * plane (concors-server `modules/channels`).
 */
export const CHANNELS_FLAG = "demo-channels";

interface Who {
  id: string;
  name: string;
}
type Author =
  | { kind: "person"; userId: string; name: string; image: null }
  | { kind: "bot"; memberId: string; name: string; color: string }
  | { kind: "system" };
interface Message {
  id: string;
  seq: number;
  threadId: string | null;
  author: Author;
  body: string;
  mentions: string[];
  cards: Record<string, unknown>[];
  tags: { memberId: string; status: string }[];
  reactions: { emoji: string; userId: string; name: string }[];
  createdAt: string;
}
interface Channel {
  id: string;
  name: string;
  topic: string | null;
  private: boolean;
  members: Record<string, unknown>[];
  people: string[];
  messages: Message[];
  read: number;
  alerts: "mentions" | "all" | "off";
  version: number;
  createdAt: string;
}

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const asPerson = (who: Who): Author => ({
  kind: "person",
  userId: who.id,
  name: who.name,
  image: null,
});

export function demoChannels() {
  let seq = 0;
  let version = 0;
  let next = 0;
  const id = (prefix: string) => `demo-${prefix}-${++next}`;
  const person = (who: Who) => ({
    id: `ch-member-${who.id}`,
    kind: "person",
    userId: who.id,
    name: who.name,
    image: null,
  });
  const bot = {
    id: "ch-member-bot",
    kind: "bot",
    userId: ME.id,
    name: "Growthooor",
    image: null,
    machineId: ids.machine,
    botId: "dm-bot",
    color: "green",
    ownerName: ME.name,
  };
  const asBot: Author = { kind: "bot", memberId: bot.id, name: bot.name, color: bot.color };
  const channel = (
    name: string,
    topic: string,
    people: Who[],
    extra: Partial<Channel> = {},
  ): Channel => ({
    id: `c4a4c4a4-0000-4000-8000-00000000000${++next}`,
    name,
    topic,
    private: false,
    members: people.map(person),
    people: people.map((p) => p.id),
    messages: [],
    read: 0,
    alerts: "mentions",
    version: ++version,
    createdAt: at(60 * 24 * 3),
    ...extra,
  });
  const launch = channel("launch", "Pricing launch on Thursday", [ME, DASHK, SIMONE]);
  launch.members.push(bot);
  const design = channel("design", "Screens and copy", [ME, SIMONE], { private: true });
  const research = channel("research", "What users tell us", [DASHK, SIMONE]);
  const channels = [launch, design, research];
  const add = (
    into: Channel,
    author: Author,
    body: string,
    when: string,
    extra: Partial<Message> = {},
  ) => {
    const message: Message = {
      id: id("ch-message"),
      seq: ++seq,
      threadId: null,
      author,
      body,
      mentions: [],
      cards: [],
      tags: [],
      reactions: [],
      createdAt: when,
      ...extra,
    };
    into.messages.push(message);
    into.version = ++version;
    return message;
  };
  const react = (message: Message, who: Who, emoji: string) =>
    message.reactions.push({ emoji, userId: who.id, name: who.name });

  const plan = add(
    launch,
    asPerson(SIMONE),
    "Plan for Thursday: page goes live at 9, email at 10, post at 11.",
    at(60 * 19),
  );
  react(plan, DASHK, "👍");
  react(plan, ME, "👍");
  const hold = add(
    launch,
    asPerson(DASHK),
    "Hold the signup email until https://concors.dev/pricing is right. The yearly price is still wrong.",
    at(42),
  );
  react(hold, SIMONE, "👀");
  add(launch, asPerson(SIMONE), "Agreed. I will fix the yearly line.", at(40), {
    threadId: hold.id,
  });
  add(launch, asBot, "Holding it. I moved the send to Thursday in the launch plan.", at(38), {
    threadId: hold.id,
  });
  add(launch, asPerson(ME), "I started a chat on the price table.", at(30), {
    cards: [
      {
        id: "demo-channel-card",
        access: "open",
        machineId: ids.machine,
        projectId: ids.project,
        sessionId: ids.agent,
        name: "Pricing page fix",
        status: "working",
        filesChanged: 4,
        updatedAt: at(1),
      },
    ],
  });
  launch.read = seq;
  add(launch, asPerson(SIMONE), "Yearly line is fixed. Can someone check it on a phone?", at(8));
  add(launch, asPerson(DASHK), "On it after lunch.", at(6));
  add(design, asPerson(SIMONE), "New pricing cards are up for review.", at(90));
  design.read = seq;
  add(research, asPerson(DASHK), "Three people asked for a team plan this week.", at(300));

  const isMember = (c: Channel) => c.people.includes(ME.id);
  const name = (a: Author) =>
    a.kind === "system" ? "" : a.kind === "person" && a.userId === ME.id ? "You" : a.name;
  const view = (c: Channel) => {
    const top = c.messages.filter((m) => !m.threadId);
    const last = top.at(-1);
    const theirs = (m: Message) =>
      m.seq > c.read &&
      m.author.kind !== "system" &&
      !(m.author.kind === "person" && m.author.userId === ME.id);
    return {
      id: c.id,
      organizationId: demoTeam.id,
      name: c.name,
      topic: c.topic,
      private: c.private,
      createdByUserId: ME.id,
      joined: isMember(c),
      members: c.members,
      lastMessage: last
        ? {
            seq: last.seq,
            authorName: name(last.author),
            body: last.body,
            createdAt: last.createdAt,
          }
        : null,
      unread: top.filter(theirs).length,
      mentions: c.messages.filter((m) => theirs(m) && m.mentions.includes(`ch-member-${ME.id}`))
        .length,
      lastReadSeq: c.read,
      alerts: c.alerts,
      alert: null,
      version: c.version,
      createdAt: c.createdAt,
    };
  };
  const message = (c: Channel, m: Message) => {
    const replies = c.messages.filter((r) => r.threadId === m.id);
    const authors: Record<string, unknown>[] = [];
    for (const reply of replies) {
      if (reply.author.kind === "system") continue;
      const who = reply.author.name;
      if (authors.some((a) => a["name"] === who)) continue;
      authors.push(
        reply.author.kind === "bot"
          ? { kind: "bot", name: reply.author.name, color: reply.author.color }
          : { kind: "person", name: reply.author.name, image: null },
      );
    }
    const emojis = [...new Set(m.reactions.map((r) => r.emoji))];
    return {
      id: m.id,
      conversationId: c.id,
      seq: m.seq,
      threadId: m.threadId,
      replyCount: replies.length,
      lastReplyAt: replies.at(-1)?.createdAt ?? null,
      replyAuthors: authors.slice(0, 3),
      reactions: emojis.map((emoji) => {
        const people = m.reactions.filter((r) => r.emoji === emoji);
        return {
          emoji,
          count: people.length,
          people: people.map((p) => ({ userId: p.userId, name: p.name })),
          mine: people.some((p) => p.userId === ME.id),
        };
      }),
      author: m.author,
      body: m.body,
      mentions: m.mentions,
      cards: m.cards,
      tags: m.tags,
      createdAt: m.createdAt,
    };
  };

  /** The demo's answer to a `/api/v1/channels…` request or a chat shared with one, else null. */
  return function handle(
    path: string,
    method: string,
    body: Record<string, unknown>,
  ): { status: number; body: unknown } | null {
    if (/^\/api\/v1\/machines\/[^/]+\/shares$/.test(path) && method === "POST") {
      const grantee = body["grantee"] as { kind?: string; conversationId?: string } | undefined;
      const resource = body["resource"] as Record<string, unknown> | undefined;
      if (grantee?.kind !== "channel") return null;
      const target = channels.find((c) => c.id === grantee.conversationId);
      const now = new Date().toISOString();
      return {
        status: 201,
        body: {
          share: {
            id: id("share"),
            organizationId: demoTeam.id,
            machineId: ids.machine,
            resource: { ...resource, kind: "session" },
            grantee: {
              kind: "channel",
              conversationId: grantee.conversationId,
              name: target?.name ?? "",
            },
            role: body["role"],
            createdBy: null,
            createdAt: now,
            updatedAt: now,
          },
        },
      };
    }
    if (!path.startsWith("/api/v1/channels")) return null;
    if (path === "/api/v1/channels" && method === "GET")
      return {
        status: 200,
        body: { channels: channels.filter(isMember).map(view), removed: [], cursor: version },
      };
    if (path === "/api/v1/channels/browse")
      return {
        status: 200,
        body: {
          channels: channels
            .filter((c) => !c.private)
            .map((c) => ({
              id: c.id,
              name: c.name,
              topic: c.topic,
              memberCount: c.people.length + (c.members.includes(bot) ? 1 : 0),
              joined: isMember(c),
            })),
        },
      };
    if (path === "/api/v1/channels" && method === "POST") {
      const made = channel(String(body["name"] ?? ""), String(body["topic"] ?? ""), [ME], {
        private: body["private"] === true,
        createdAt: new Date().toISOString(),
      });
      if (!made.topic) made.topic = null;
      channels.push(made);
      return { status: 201, body: { channel: view(made) } };
    }
    const match = /^\/api\/v1\/channels\/([^/]+)(\/.*)?$/.exec(path);
    const c = channels.find((x) => x.id === match?.[1]);
    if (!c || (c.private && !isMember(c)))
      return { status: 404, body: { message: "Channel not found" } };
    const rest = match?.[2] ?? "";
    const forbidden = { status: 403, body: { message: "Join the channel first" } };
    if (rest === "/join") {
      if (!isMember(c)) {
        c.people.push(ME.id);
        c.members.push(person(ME));
        add(c, { kind: "system" }, `${ME.name} joined.`, new Date().toISOString());
      }
      c.read = seq;
      return { status: 200, body: { channel: view(c) } };
    }
    if (rest === "/leave") {
      c.people = c.people.filter((p) => p !== ME.id);
      c.members = c.members.filter((m) => m["userId"] !== ME.id || m["kind"] !== "person");
      c.version = ++version;
      return { status: 204, body: null };
    }
    if (rest === "/messages" && method === "POST") {
      if (!isMember(c)) return forbidden;
      const mentions = Array.isArray(body["mentions"]) ? (body["mentions"] as string[]) : [];
      const threadId = typeof body["threadId"] === "string" ? body["threadId"] : null;
      const tagged = mentions.includes(bot.id) && c.members.includes(bot);
      const cards = Array.isArray(body["cards"])
        ? (body["cards"] as Record<string, unknown>[]).map((card) => ({
            ...card,
            id: id("card"),
            access: "open",
            updatedAt: new Date().toISOString(),
          }))
        : [];
      const sent = add(c, asPerson(ME), String(body["body"] ?? ""), new Date().toISOString(), {
        threadId,
        mentions,
        cards,
        tags: tagged ? [{ memberId: bot.id, status: "delivered" }] : [],
      });
      if (!threadId) c.read = sent.seq;
      if (tagged)
        setTimeout(() => {
          const tag = sent.tags[0];
          if (tag) tag.status = "answered";
          add(c, asBot, "On it. I will post here when it is done.", new Date().toISOString(), {
            threadId: threadId ?? sent.id,
          });
        }, 2000);
      return { status: 201, body: { message: message(c, sent) } };
    }
    if (rest === "/messages")
      return {
        status: 200,
        body: {
          messages: c.messages.filter((m) => !m.threadId).map((m) => message(c, m)),
          hasMore: false,
        },
      };
    if (rest.startsWith("/threads/")) {
      const parent = c.messages.find((m) => m.id === rest.slice(9));
      if (!parent) return { status: 404, body: { message: "Message not found" } };
      return {
        status: 200,
        body: {
          parent: message(c, parent),
          replies: c.messages.filter((m) => m.threadId === parent.id).map((m) => message(c, m)),
          hasMore: false,
        },
      };
    }
    if (rest.endsWith("/reactions")) {
      if (!isMember(c)) return forbidden;
      const target = c.messages.find((m) => m.id === rest.split("/")[2]);
      if (!target) return { status: 404, body: { message: "Message not found" } };
      const emoji = String(body["emoji"] ?? "");
      target.reactions = target.reactions.filter((r) => !(r.emoji === emoji && r.userId === ME.id));
      if (body["on"] === true) react(target, ME, emoji);
      c.version = ++version;
      return { status: 200, body: { message: message(c, target) } };
    }
    if (rest === "/read") {
      if (!isMember(c)) return forbidden;
      c.read = Math.max(c.read, Number(body["seq"] ?? 0));
      c.version = ++version;
      return { status: 204, body: null };
    }
    if (rest === "/alerts") {
      if (!isMember(c)) return forbidden;
      const alerts = body["alerts"];
      if (alerts === "mentions" || alerts === "all" || alerts === "off") c.alerts = alerts;
      c.version = ++version;
      return { status: 204, body: null };
    }
    if (rest === "/files") {
      const links: unknown[] = [];
      const seen = new Set<string>();
      for (const m of [...c.messages].reverse())
        for (const found of m.body.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []) {
          const link = found.replace(/[.,;:!?]+$/, "");
          if (seen.has(link)) continue;
          seen.add(link);
          links.push({
            url: link,
            messageId: m.id,
            threadId: m.threadId,
            author: name(m.author),
            createdAt: m.createdAt,
          });
        }
      const chats = c.messages.flatMap((m) =>
        m.cards
          .filter((card) => card["access"] === "open")
          .map((card) => ({ card, messageId: m.id, threadId: m.threadId })),
      );
      return { status: 200, body: { links, chats } };
    }
    if (rest === "/members") {
      if (!isMember(c)) return forbidden;
      c.version = ++version;
      return { status: 200, body: { channel: view(c) } };
    }
    return { status: 200, body: { channel: view(c) } };
  };
}
