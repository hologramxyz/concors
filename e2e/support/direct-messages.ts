import type { Route } from "@playwright/test";

/*
 * The control plane's direct messages, faked in memory for browser specs: several people's pages
 * share one, as they would share the server. It keeps the rules that show on screen (members-only
 * lists, per-reader private cards, unread counts, a tagged bot answering) and nothing else; the
 * real rules are tested in concors-server.
 */

export interface FakePerson {
  id: string;
  name: string;
}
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
}
interface Card {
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
  author:
    | { kind: "person"; userId: string; name: string; image: null }
    | { kind: "bot"; memberId: string; name: string; color: string | null }
    | { kind: "system" };
  body: string;
  mentions: string[];
  cards: Card[];
  tags: { memberId: string; status: string }[];
  createdAt: string;
}
interface Conversation {
  id: string;
  title: string | null;
  createdByUserId: string;
  members: Member[];
  messages: Message[];
  version: number;
  reads: Map<string, number>;
  createdAt: string;
}

export class FakeDirectMessages {
  readonly conversations: Conversation[] = [];
  #seq = 0;
  #version = 0;
  /** Which workspaces each person may open on the machine (the owner: all). */
  constructor(
    private readonly people: FakePerson[],
    private readonly canSee: (userId: string, card: Card) => boolean,
    /** What a tagged bot says; the answer comes after a short wait, as a machine's would. */
    private readonly botAnswer: (text: string) => string = () => "On it.",
  ) {}

  #bump(conversation: Conversation) {
    conversation.version = ++this.#version;
  }
  #name(userId: string) {
    return this.people.find((p) => p.id === userId)?.name ?? "Someone";
  }

  /** Adds a message as if the server had, from someone not on a page. */
  post(
    conversation: Conversation,
    author: Message["author"],
    body: string,
    extra: Partial<Message> = {},
  ) {
    const message: Message = {
      id: crypto.randomUUID(),
      seq: ++this.#seq,
      author,
      body,
      mentions: [],
      cards: [],
      tags: [],
      createdAt: new Date().toISOString(),
      ...extra,
    };
    conversation.messages.push(message);
    this.#bump(conversation);
    return message;
  }

  #view(conversation: Conversation, userId: string) {
    const others = conversation.members.filter(
      (m) => !(m.kind === "person" && m.userId === userId),
    );
    const last = conversation.messages.at(-1);
    const read = conversation.reads.get(userId) ?? 0;
    return {
      id: conversation.id,
      organizationId: "team",
      title: conversation.title,
      name: conversation.title ?? others.map((m) => m.name).join(" and "),
      createdByUserId: conversation.createdByUserId,
      members: conversation.members,
      lastMessage: last
        ? {
            seq: last.seq,
            // As the server says it: one's own are "You", Concors's notes have no author.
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
      unread: conversation.messages.filter(
        (m) =>
          m.seq > read &&
          m.author.kind !== "system" &&
          !(m.author.kind === "person" && m.author.userId === userId),
      ).length,
      lastReadSeq: read,
      version: conversation.version,
      createdAt: conversation.createdAt,
    };
  }

  #message(message: Message, userId: string) {
    return {
      ...message,
      conversationId: "",
      cards: message.cards.map((card) =>
        this.canSee(userId, card)
          ? { ...card, access: "open" }
          : { id: card.id, access: "private" },
      ),
    };
  }

  /** Answers one `/api/v1/dms…` request for `me`, or returns false for anything else. */
  async handle(route: Route, me: FakePerson): Promise<boolean> {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/dms")) return false;
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
    };
    const reply = (json: unknown, status = 200) =>
      route.fulfill({ status, headers, ...(status === 204 ? {} : { json }) });
    const mine = this.conversations.filter((c) =>
      c.members.some((m) => m.kind === "person" && m.userId === me.id),
    );
    if (path === "/api/v1/dms" && request.method() === "GET") {
      const after = Number(url.searchParams.get("after") ?? 0);
      await reply({
        conversations: mine.filter((c) => c.version > after).map((c) => this.#view(c, me.id)),
        removed: [],
        cursor: this.#version,
      });
      return true;
    }
    if (path === "/api/v1/dms" && request.method() === "POST") {
      const body = request.postDataJSON() as {
        people: string[];
        bots?: { machineId: string; botId: string; name: string; color?: string }[];
        title?: string | null;
      };
      const conversation: Conversation = {
        id: crypto.randomUUID(),
        title: body.title ?? null,
        createdByUserId: me.id,
        members: [
          { id: crypto.randomUUID(), kind: "person", userId: me.id, name: me.name, image: null },
          ...body.people.map((userId) => ({
            id: crypto.randomUUID(),
            kind: "person" as const,
            userId,
            name: this.#name(userId),
            image: null,
          })),
          ...(body.bots ?? []).map((bot) => ({
            id: crypto.randomUUID(),
            kind: "bot" as const,
            userId: me.id,
            name: bot.name,
            image: null,
            machineId: bot.machineId,
            botId: bot.botId,
            color: bot.color ?? "green",
            ownerName: me.name,
          })),
        ],
        messages: [],
        version: 0,
        reads: new Map(),
        createdAt: new Date().toISOString(),
      };
      this.#bump(conversation);
      this.conversations.push(conversation);
      await reply({ conversation: this.#view(conversation, me.id) }, 201);
      return true;
    }
    const match = /^\/api\/v1\/dms\/([^/]+)(\/.*)?$/.exec(path);
    const conversation = mine.find((c) => c.id === match?.[1]);
    if (!conversation) {
      await reply({ statusCode: 404, error: "Not Found", message: "Conversation not found" }, 404);
      return true;
    }
    const rest = match?.[2] ?? "";
    if (rest === "/messages" && request.method() === "GET") {
      await reply({
        messages: conversation.messages.map((m) => this.#message(m, me.id)),
        hasMore: false,
      });
    } else if (rest === "/messages") {
      const body = request.postDataJSON() as {
        body: string;
        mentions?: string[];
        cards?: Omit<Card, "id" | "updatedAt">[];
      };
      const bots = conversation.members.filter(
        (m) => m.kind === "bot" && body.mentions?.includes(m.id),
      );
      const message = this.post(
        conversation,
        { kind: "person", userId: me.id, name: me.name, image: null },
        body.body,
        {
          mentions: body.mentions ?? [],
          cards: (body.cards ?? []).map((card) => ({
            ...card,
            id: crypto.randomUUID(),
            updatedAt: new Date().toISOString(),
          })),
          tags: bots.map((bot) => ({ memberId: bot.id, status: "pending" })),
        },
      );
      conversation.reads.set(me.id, message.seq);
      for (const bot of bots) {
        const tag = message.tags.find((t) => t.memberId === bot.id);
        setTimeout(() => {
          if (tag) tag.status = "delivered";
          this.#bump(conversation);
        }, 300);
        setTimeout(() => {
          if (tag) tag.status = "answered";
          this.post(
            conversation,
            { kind: "bot", memberId: bot.id, name: bot.name, color: bot.color ?? null },
            this.botAnswer(body.body),
          );
        }, 9000);
      }
      await reply({ message: this.#message(message, me.id) }, 201);
    } else if (rest === "/read") {
      const { seq } = request.postDataJSON() as { seq: number };
      conversation.reads.set(me.id, Math.max(conversation.reads.get(me.id) ?? 0, seq));
      this.#bump(conversation);
      await reply(null, 204);
    } else await reply({ conversation: this.#view(conversation, me.id) });
    return true;
  }
}
