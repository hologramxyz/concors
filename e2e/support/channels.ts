import type { Route } from "@playwright/test";
import type { FakePerson } from "./direct-messages.ts";

/*
 * The control plane's channels, faked in memory for browser specs, beside FakeDirectMessages: one
 * shared by several people's pages, as the server is. It keeps the rules that show on screen
 * (private channels hidden from non-members, public ones readable and joinable, threads, reactions,
 * the New line's last read, per-reader private cards, chats shared with a channel, a bot tagged in
 * a thread answering there) and nothing else; the real rules are tested in concors-server.
 */

interface Member {
  id: string;
  kind: "person" | "bot";
  userId: string;
  name: string;
  image: null;
  machineId?: string;
  botId?: string;
  color?: string;
  ownerName?: string;
  left?: boolean;
}
export interface FakeCard {
  id: string;
  machineId: string;
  projectId: string;
  sessionId: string;
  name: string;
  status: "working" | "needs_you" | "done";
  filesChanged: number;
  updatedAt: string;
}
interface Message {
  id: string;
  seq: number;
  threadId: string | null;
  author:
    | { kind: "person"; userId: string; name: string; image: null }
    | { kind: "bot"; memberId: string; name: string; color: string | null }
    | { kind: "system" };
  body: string;
  mentions: string[];
  cards: FakeCard[];
  tags: { memberId: string; status: string }[];
  reactions: { emoji: string; userId: string; name: string }[];
  createdAt: string;
}
export interface FakeChannel {
  id: string;
  name: string;
  topic: string | null;
  private: boolean;
  createdByUserId: string;
  members: Member[];
  messages: Message[];
  version: number;
  reads: Map<string, number>;
  alerts: Map<string, "mentions" | "all" | "off">;
  createdAt: string;
}
/** A chat shared with a channel's members (`grantee: {kind: "channel"}`), as the server keeps it. */
export interface FakeChannelShare {
  machineId: string;
  projectId: string;
  sessionId: string;
  conversationId: string;
  role: string;
}

export class FakeChannels {
  readonly channels: FakeChannel[] = [];
  readonly shares: FakeChannelShare[] = [];
  #seq = 0;
  #version = 0;
  constructor(
    private readonly people: FakePerson[],
    /** Whether someone may open a chat on their own (owner, or a workspace grant). */
    private readonly canSee: (userId: string, card: FakeCard) => boolean,
    private readonly botAnswer: (text: string) => string = () => "On it.",
  ) {}

  #bump(channel: FakeChannel) {
    channel.version = ++this.#version;
  }
  #name(userId: string) {
    return this.people.find((p) => p.id === userId)?.name ?? "Someone";
  }
  #person(id: string): Member {
    return {
      id: crypto.randomUUID(),
      kind: "person",
      userId: id,
      name: this.#name(id),
      image: null,
    };
  }
  #isMember(channel: FakeChannel, userId: string) {
    return channel.members.some((m) => m.kind === "person" && m.userId === userId && !m.left);
  }
  /** A card the reader may open: their own way in, or a chat shared with a channel they are in. */
  #open(userId: string, card: FakeCard) {
    if (this.canSee(userId, card)) return true;
    return this.shares.some(
      (share) =>
        share.sessionId === card.sessionId &&
        share.machineId === card.machineId &&
        this.channels.some((c) => c.id === share.conversationId && this.#isMember(c, userId)),
    );
  }

  /** A channel made as if by the server, with these people in it. */
  create(input: {
    name: string;
    topic?: string | null;
    private?: boolean;
    by: string;
    people: string[];
  }): FakeChannel {
    const channel: FakeChannel = {
      id: crypto.randomUUID(),
      name: input.name,
      topic: input.topic ?? null,
      private: input.private ?? false,
      createdByUserId: input.by,
      members: [input.by, ...input.people.filter((p) => p !== input.by)].map((p) =>
        this.#person(p),
      ),
      messages: [],
      version: 0,
      reads: new Map(),
      alerts: new Map(),
      createdAt: new Date().toISOString(),
    };
    this.#bump(channel);
    this.channels.push(channel);
    return channel;
  }

  /** A bot of `owner`'s, on their machine, brought into the channel. */
  addBot(
    channel: FakeChannel,
    bot: { machineId: string; botId: string; name: string; owner: string; color?: string },
  ) {
    const member: Member = {
      id: crypto.randomUUID(),
      kind: "bot",
      userId: bot.owner,
      name: bot.name,
      image: null,
      machineId: bot.machineId,
      botId: bot.botId,
      color: bot.color ?? "green",
      ownerName: this.#name(bot.owner),
    };
    channel.members.push(member);
    this.#bump(channel);
    return member;
  }

  /** Adds a message as if the server had, from someone not on a page. */
  post(
    channel: FakeChannel,
    author: Message["author"],
    body: string,
    extra: Partial<Message> = {},
  ): Message {
    const message: Message = {
      id: crypto.randomUUID(),
      seq: ++this.#seq,
      threadId: null,
      author,
      body,
      mentions: [],
      cards: [],
      tags: [],
      reactions: [],
      createdAt: new Date().toISOString(),
      ...extra,
    };
    channel.messages.push(message);
    this.#bump(channel);
    return message;
  }

  person(userId: string) {
    return { kind: "person" as const, userId, name: this.#name(userId), image: null };
  }

  react(channel: FakeChannel, message: Message, userId: string, emoji: string) {
    message.reactions.push({ emoji, userId, name: this.#name(userId) });
    this.#bump(channel);
  }

  /** Marks read up to the newest message, as opening the channel would have. */
  readAll(channel: FakeChannel, userId: string, upTo?: Message) {
    channel.reads.set(userId, upTo?.seq ?? channel.messages.at(-1)?.seq ?? 0);
  }

  #view(channel: FakeChannel, userId: string) {
    const top = channel.messages.filter((m) => !m.threadId);
    const last = top.at(-1);
    const read = channel.reads.get(userId) ?? 0;
    const mine = channel.members.find((m) => m.kind === "person" && m.userId === userId);
    const others = (m: Message) =>
      m.seq > read &&
      m.author.kind !== "system" &&
      !(m.author.kind === "person" && m.author.userId === userId);
    return {
      id: channel.id,
      organizationId: "team",
      name: channel.name,
      topic: channel.topic,
      private: channel.private,
      createdByUserId: channel.createdByUserId,
      joined: this.#isMember(channel, userId),
      members: channel.members.filter((m) => !m.left).map(({ left: _, ...m }) => m),
      lastMessage: last
        ? {
            seq: last.seq,
            authorName:
              last.author.kind === "system"
                ? ""
                : last.author.kind === "person" && last.author.userId === userId
                  ? "You"
                  : last.author.name,
            body: last.body,
            createdAt: last.createdAt,
          }
        : null,
      unread: top.filter(others).length,
      mentions: mine
        ? channel.messages.filter((m) => others(m) && m.mentions.includes(mine.id)).length
        : 0,
      lastReadSeq: read,
      alerts: channel.alerts.get(userId) ?? "mentions",
      alert: null,
      version: channel.version,
      createdAt: channel.createdAt,
    };
  }

  #message(channel: FakeChannel, message: Message, userId: string) {
    const replies = channel.messages.filter((m) => m.threadId === message.id);
    const authors: { kind: "person" | "bot"; name: string; image?: null; color?: string | null }[] =
      [];
    for (const reply of replies) {
      if (reply.author.kind === "system") continue;
      const name = reply.author.name;
      if (authors.some((a) => a.name === name)) continue;
      authors.push(
        reply.author.kind === "bot"
          ? { kind: "bot", name, color: reply.author.color }
          : { kind: "person", name, image: null },
      );
    }
    const emojis = [...new Set(message.reactions.map((r) => r.emoji))];
    return {
      id: message.id,
      conversationId: channel.id,
      seq: message.seq,
      threadId: message.threadId,
      replyCount: replies.length,
      lastReplyAt: replies.at(-1)?.createdAt ?? null,
      replyAuthors: authors.slice(0, 3),
      reactions: emojis.map((emoji) => {
        const people = message.reactions.filter((r) => r.emoji === emoji);
        return {
          emoji,
          count: people.length,
          people: people.map((p) => ({ userId: p.userId, name: p.name })),
          mine: people.some((p) => p.userId === userId),
        };
      }),
      author: message.author,
      body: message.body,
      mentions: message.mentions,
      cards: message.cards.map((card) =>
        this.#open(userId, card) ? { ...card, access: "open" } : { id: card.id, access: "private" },
      ),
      tags: message.tags,
      createdAt: message.createdAt,
    };
  }

  /** Answers one `/api/v1/channels…` request for `me`, or returns false for anything else. */
  async handle(route: Route, me: FakePerson): Promise<boolean> {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/channels")) return false;
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
    };
    const reply = (json: unknown, status = 200) =>
      route.fulfill({ status, headers, ...(status === 204 ? {} : { json }) });
    const notFound = () =>
      reply({ statusCode: 404, error: "Not Found", message: "Channel not found" }, 404);
    if (path === "/api/v1/channels" && request.method() === "GET") {
      const after = Number(url.searchParams.get("after") ?? 0);
      const mine = this.channels.filter((c) =>
        c.members.some((m) => m.kind === "person" && m.userId === me.id),
      );
      await reply({
        channels: mine
          .filter((c) => this.#isMember(c, me.id) && c.version > after)
          .map((c) => this.#view(c, me.id)),
        removed: after
          ? mine.filter((c) => !this.#isMember(c, me.id) && c.version > after).map((c) => c.id)
          : [],
        cursor: this.#version,
      });
      return true;
    }
    if (path === "/api/v1/channels/browse") {
      await reply({
        channels: this.channels
          .filter((c) => !c.private)
          .map((c) => ({
            id: c.id,
            name: c.name,
            topic: c.topic,
            memberCount: c.members.filter((m) => !m.left).length,
            joined: this.#isMember(c, me.id),
          })),
      });
      return true;
    }
    if (path === "/api/v1/channels" && request.method() === "POST") {
      const body = request.postDataJSON() as {
        name: string;
        topic?: string | null;
        private?: boolean;
        people?: string[];
      };
      // Only public channels need a unique name, as on the server.
      if (!body.private && this.channels.some((c) => !c.private && c.name === body.name)) {
        await reply(
          {
            statusCode: 409,
            error: "Conflict",
            message: `There is already a channel named #${body.name}.`,
          },
          409,
        );
        return true;
      }
      const channel = this.create({
        name: body.name,
        topic: body.topic ?? null,
        private: body.private ?? false,
        by: me.id,
        people: body.people ?? [],
      });
      await reply({ channel: this.#view(channel, me.id) }, 201);
      return true;
    }
    const match = /^\/api\/v1\/channels\/([^/]+)(\/.*)?$/.exec(path);
    const channel = this.channels.find((c) => c.id === match?.[1]);
    const member = channel ? this.#isMember(channel, me.id) : false;
    // A private channel is the same 404 as one that does not exist, to anyone not in it.
    if (!channel || (channel.private && !member)) {
      await notFound();
      return true;
    }
    const rest = match?.[2] ?? "";
    const forbidden = () =>
      reply({ statusCode: 403, error: "Forbidden", message: "Join the channel first" }, 403);
    if (rest === "" && request.method() === "GET") {
      await reply({ channel: this.#view(channel, me.id) });
    } else if (rest === "/join") {
      const existing = channel.members.find((m) => m.kind === "person" && m.userId === me.id);
      if (existing) existing.left = false;
      else channel.members.push(this.#person(me.id));
      this.readAll(channel, me.id);
      this.post(channel, { kind: "system" }, `${me.name} joined.`);
      this.readAll(channel, me.id);
      await reply({ channel: this.#view(channel, me.id) });
    } else if (rest === "/leave") {
      const existing = channel.members.find((m) => m.kind === "person" && m.userId === me.id);
      if (existing) existing.left = true;
      this.#bump(channel);
      await reply(null, 204);
    } else if (rest === "/members") {
      if (!member) return (await forbidden(), true);
      const body = request.postDataJSON() as { people?: string[] };
      for (const id of body.people ?? [])
        if (!channel.members.some((m) => m.kind === "person" && m.userId === id))
          channel.members.push(this.#person(id));
      this.#bump(channel);
      await reply({ channel: this.#view(channel, me.id) });
    } else if (rest === "/messages" && request.method() === "GET") {
      await reply({
        messages: channel.messages
          .filter((m) => !m.threadId)
          .map((m) => this.#message(channel, m, me.id)),
        hasMore: false,
      });
    } else if (rest === "/messages") {
      if (!member) return (await forbidden(), true);
      const body = request.postDataJSON() as {
        body: string;
        mentions?: string[];
        cards?: Omit<FakeCard, "id" | "updatedAt">[];
        threadId?: string;
      };
      const bots = channel.members.filter((m) => m.kind === "bot" && body.mentions?.includes(m.id));
      const message = this.post(
        channel,
        { kind: "person", userId: me.id, name: me.name, image: null },
        body.body,
        {
          threadId: body.threadId ?? null,
          mentions: body.mentions ?? [],
          cards: (body.cards ?? []).map((card) => ({
            ...card,
            id: crypto.randomUUID(),
            updatedAt: new Date().toISOString(),
          })),
          tags: bots.map((bot) => ({ memberId: bot.id, status: "pending" })),
        },
      );
      if (!body.threadId) channel.reads.set(me.id, message.seq);
      for (const bot of bots) {
        const tag = message.tags.find((t) => t.memberId === bot.id);
        setTimeout(() => {
          if (tag) tag.status = "delivered";
          this.#bump(channel);
        }, 300);
        setTimeout(() => {
          if (tag) tag.status = "answered";
          // In a channel, a bot answers in the thread it was tagged in.
          this.post(
            channel,
            { kind: "bot", memberId: bot.id, name: bot.name, color: bot.color ?? null },
            this.botAnswer(body.body),
            { threadId: message.threadId ?? message.id },
          );
        }, 4000);
      }
      await reply({ message: this.#message(channel, message, me.id) }, 201);
    } else if (rest.startsWith("/threads/")) {
      const parent = channel.messages.find((m) => m.id === rest.slice(9) && !m.threadId);
      if (!parent) return (await notFound(), true);
      await reply({
        parent: this.#message(channel, parent, me.id),
        replies: channel.messages
          .filter((m) => m.threadId === parent.id)
          .map((m) => this.#message(channel, m, me.id)),
        hasMore: false,
      });
    } else if (rest.endsWith("/reactions")) {
      if (!member) return (await forbidden(), true);
      const id = rest.split("/")[2];
      const message = channel.messages.find((m) => m.id === id);
      if (!message) return (await notFound(), true);
      const body = request.postDataJSON() as { emoji: string; on: boolean };
      message.reactions = message.reactions.filter(
        (r) => !(r.emoji === body.emoji && r.userId === me.id),
      );
      if (body.on) message.reactions.push({ emoji: body.emoji, userId: me.id, name: me.name });
      this.#bump(channel);
      await reply({ message: this.#message(channel, message, me.id) });
    } else if (rest === "/read") {
      if (!member) return (await forbidden(), true);
      const { seq } = request.postDataJSON() as { seq: number };
      channel.reads.set(me.id, Math.max(channel.reads.get(me.id) ?? 0, seq));
      this.#bump(channel);
      await reply(null, 204);
    } else if (rest === "/alerts") {
      if (!member) return (await forbidden(), true);
      const { alerts } = request.postDataJSON() as { alerts: "mentions" | "all" | "off" };
      channel.alerts.set(me.id, alerts);
      this.#bump(channel);
      await reply(null, 204);
    } else if (rest === "/files") {
      const links: unknown[] = [];
      const seen = new Set<string>();
      for (const message of [...channel.messages].reverse())
        for (const found of message.body.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []) {
          const link = found.replace(/[.,;:!?]+$/, "");
          if (seen.has(link)) continue;
          seen.add(link);
          links.push({
            url: link,
            messageId: message.id,
            threadId: message.threadId,
            author:
              message.author.kind === "system"
                ? ""
                : message.author.kind === "person" && message.author.userId === me.id
                  ? "You"
                  : message.author.name,
            createdAt: message.createdAt,
          });
        }
      const chats = channel.messages.flatMap((message) =>
        message.cards
          .filter((card) => this.#open(me.id, card))
          .map((card) => ({
            card: { ...card, access: "open" },
            messageId: message.id,
            threadId: message.threadId,
          })),
      );
      await reply({ links, chats });
    } else await reply({ channel: this.#view(channel, me.id) });
    return true;
  }

  /** A share made from the app: kept when it is with a channel, as the server would. */
  async handleShare(route: Route, machineId: string): Promise<boolean> {
    const request = route.request();
    if (request.method() !== "POST") return false;
    const body = request.postDataJSON() as {
      resource: { kind: string; projectId: string; sessionId?: string };
      grantee: { kind: string; conversationId?: string };
      role: string;
    };
    if (body.grantee.kind !== "channel" || !body.resource.sessionId || !body.grantee.conversationId)
      return false;
    this.shares.push({
      machineId,
      projectId: body.resource.projectId,
      sessionId: body.resource.sessionId,
      conversationId: body.grantee.conversationId,
      role: body.role,
    });
    const channel = this.channels.find((c) => c.id === body.grantee.conversationId);
    if (channel) this.#bump(channel);
    await route.fulfill({
      status: 201,
      headers: {
        "access-control-allow-origin": request.headers()["origin"] ?? "*",
        "access-control-allow-credentials": "true",
      },
      json: {
        share: {
          id: crypto.randomUUID(),
          organizationId: "team",
          machineId,
          resource: {
            kind: "session",
            projectId: body.resource.projectId,
            sessionId: body.resource.sessionId,
          },
          grantee: {
            kind: "channel",
            conversationId: body.grantee.conversationId,
            name: channel?.name ?? "",
          },
          role: body.role,
          createdBy: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
    });
    return true;
  }
}
