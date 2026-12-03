import { ids } from "./fixtures";

/*
 * Direct messages for the phone demo, opt in with `?demo-direct-messages`: the demo person is in
 * a team, Hologram, with a group (two people and a bot, a live card of the demo's chat and one
 * that is private to them) and a conversation with one person. Messages they send are kept, and a
 * tagged bot answers after a moment. The real rules live on the control plane.
 */
export const DIRECT_MESSAGES_FLAG = "demo-direct-messages";

export const ME = { id: "demo-user", name: "Alex Morgan" };
export const DASHK = { id: "demo-dashk", name: "Dashk" };
export const SIMONE = { id: "demo-simone", name: "Simone" };
const minutes = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

interface Message {
  id: string;
  conversationId: string;
  seq: number;
  author: Record<string, unknown>;
  body: string;
  mentions: string[];
  cards: Record<string, unknown>[];
  tags: { memberId: string; status: string }[];
  createdAt: string;
}

export const demoTeam = {
  id: "demo-team",
  name: "Hologram",
  slug: "hologram",
  logo: null,
  isPersonal: false,
  role: "owner",
  createdAt: minutes(60 * 24),
};

export function demoDirectMessages() {
  let seq = 0;
  let version = 0;
  const person = (who: { id: string; name: string }, memberId: string) => ({
    id: memberId,
    kind: "person",
    userId: who.id,
    name: who.name,
    image: null,
  });
  const bot = {
    id: "dm-member-bot",
    kind: "bot",
    userId: ME.id,
    name: "Growthooor",
    image: null,
    machineId: ids.machine,
    botId: "dm-bot",
    color: "green",
    ownerName: ME.name,
  };
  const conversations = [
    {
      id: "c0c0c0c0-0000-4000-8000-000000000001",
      title: "Launch crew",
      members: [person(ME, "dm-member-me"), person(DASHK, "dm-member-dashk"), bot],
      messages: [] as Message[],
      read: 0,
      version: 0,
      createdAt: minutes(120),
    },
    {
      id: "c0c0c0c0-0000-4000-8000-000000000002",
      title: null as string | null,
      members: [person(ME, "dm-member-me-2"), person(SIMONE, "dm-member-simone")],
      messages: [] as Message[],
      read: 0,
      version: 0,
      createdAt: minutes(200),
    },
  ];
  const add = (
    conversation: (typeof conversations)[number],
    author: Record<string, unknown>,
    body: string,
    at: string,
    extra: Partial<Message> = {},
  ) => {
    const message: Message = {
      id: `demo-dm-${++seq}`,
      conversationId: conversation.id,
      seq,
      author,
      body,
      mentions: [],
      cards: [],
      tags: [],
      createdAt: at,
      ...extra,
    };
    conversation.messages.push(message);
    conversation.version = ++version;
    return message;
  };
  const [crew, pair] = conversations as [
    (typeof conversations)[number],
    (typeof conversations)[number],
  ];
  const asPerson = (who: { id: string; name: string }) => ({
    kind: "person",
    userId: who.id,
    name: who.name,
    image: null,
  });
  const asBot = { kind: "bot", memberId: bot.id, name: bot.name, color: bot.color };
  add(
    crew,
    asPerson(DASHK),
    "Starting the signup fix now. I will post when tests pass.",
    minutes(30),
  );
  add(crew, asPerson(ME), "Both fixes are running.", minutes(25), {
    cards: [
      {
        id: "demo-card-1",
        access: "open",
        machineId: ids.machine,
        projectId: ids.project,
        sessionId: ids.agent,
        name: "Pricing page fix",
        status: "working",
        filesChanged: 4,
        updatedAt: minutes(1),
      },
      { id: "demo-card-2", access: "private" },
    ],
  });
  add(crew, asPerson(DASHK), "@Growthooor hold the signup email until this ships.", minutes(20), {
    mentions: [bot.id],
    tags: [{ memberId: bot.id, status: "answered" }],
  });
  add(crew, asBot, "Holding it. I moved the send to Thursday in the launch plan.", minutes(19));
  crew.read = seq - 1;
  add(pair, asPerson(SIMONE), "Can you look at the pricing copy before lunch?", minutes(5));

  const view = (conversation: (typeof conversations)[number]) => {
    const last = conversation.messages.at(-1);
    return {
      id: conversation.id,
      organizationId: demoTeam.id,
      title: conversation.title,
      name: conversation.title ?? SIMONE.name,
      createdByUserId: ME.id,
      members: conversation.members,
      lastMessage: last
        ? {
            seq: last.seq,
            authorName: String(last.author["name"] ?? ""),
            body: last.body,
            createdAt: last.createdAt,
          }
        : null,
      unread: conversation.messages.filter(
        (m) => m.seq > conversation.read && m.author["userId"] !== ME.id,
      ).length,
      lastReadSeq: conversation.read,
      version: conversation.version,
      createdAt: conversation.createdAt,
    };
  };

  /** The demo's answer to an `/api/v1/dms…` or team request, or null for anything else. */
  return function handle(
    path: string,
    method: string,
    body: Record<string, unknown>,
  ): { status: number; body: unknown } | null {
    if (path === `/api/v1/organizations/${demoTeam.id}/members`)
      return {
        status: 200,
        body: {
          members: [ME, DASHK, SIMONE].map((who, index) => ({
            id: `demo-member-${index}`,
            userId: who.id,
            role: index ? "member" : "owner",
            name: who.name,
            email: `${(who.name.split(" ")[0] ?? "").toLowerCase()}@concors.dev`,
            image: null,
            createdAt: demoTeam.createdAt,
          })),
        },
      };
    if (!path.startsWith("/api/v1/dms")) return null;
    if (path === "/api/v1/dms")
      return {
        status: 200,
        body: { conversations: conversations.map(view), removed: [], cursor: version },
      };
    const match = /^\/api\/v1\/dms\/([^/]+)(\/.*)?$/.exec(path);
    const conversation = conversations.find((c) => c.id === match?.[1]);
    if (!conversation) return { status: 404, body: { message: "Conversation not found" } };
    const rest = match?.[2] ?? "";
    if (rest === "/messages" && method === "POST") {
      const mentions = Array.isArray(body["mentions"]) ? (body["mentions"] as string[]) : [];
      const tagged = mentions.includes(bot.id) && conversation.members.includes(bot);
      const message = add(
        conversation,
        asPerson(ME),
        String(body["body"] ?? ""),
        new Date().toISOString(),
        {
          mentions,
          tags: tagged ? [{ memberId: bot.id, status: "delivered" }] : [],
        },
      );
      conversation.read = message.seq;
      if (tagged)
        setTimeout(() => {
          const tag = message.tags[0];
          if (tag) tag.status = "answered";
          add(
            conversation,
            asBot,
            "On it. I will post here when it is done.",
            new Date().toISOString(),
          );
        }, 2000);
      return { status: 201, body: { message } };
    }
    if (rest === "/messages")
      return { status: 200, body: { messages: conversation.messages, hasMore: false } };
    if (rest === "/read") {
      conversation.read = Math.max(conversation.read, Number(body["seq"] ?? 0));
      conversation.version = ++version;
      return { status: 204, body: null };
    }
    return { status: 200, body: { conversation: view(conversation) } };
  };
}
