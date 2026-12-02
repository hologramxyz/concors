import { describe, expect, it } from "vitest";

import { createApiClient, memoryTokenStore } from "./index.ts";

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const CONVERSATION = {
  id: "c1",
  organizationId: "team",
  title: "Launch crew",
  name: "Launch crew",
  createdByUserId: "u1",
  members: [
    { id: "m1", kind: "person", userId: "u1", name: "Tong", image: null },
    {
      id: "m2",
      kind: "bot",
      userId: "u1",
      name: "Growthooor",
      image: null,
      machineId: "box",
      botId: "b1",
      color: "green",
      ownerName: "Tong",
    },
  ],
  lastMessage: null,
  unread: 2,
  lastReadSeq: 0,
  version: 7,
  createdAt: "2026-12-02T00:00:00.000Z",
};
const MESSAGE = {
  id: "x1",
  conversationId: "c1",
  seq: 9,
  author: { kind: "bot", memberId: "m2", name: "Growthooor", color: "green" },
  body: "Done.",
  mentions: [],
  cards: [{ id: "card", access: "private" }],
  tags: [],
  createdAt: "2026-12-02T00:00:00.000Z",
};

describe("direct messages", () => {
  it("lists what changed since a cursor, posts with mentions and cards, and marks read", async () => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    const api = createApiClient({
      baseUrl: "https://api.example",
      tokenStore: memoryTokenStore("token"),
      fetch: async (url, init) => {
        const path = String(url).replace("https://api.example", "");
        calls.push({
          method: init?.method ?? "GET",
          path,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        if (path.startsWith("/api/v1/dms?"))
          return json({ conversations: [CONVERSATION], removed: [], cursor: 7 });
        if (path.endsWith("/messages") && init?.method === "POST")
          return json({ message: MESSAGE }, 201);
        if (path.includes("/messages")) return json({ messages: [MESSAGE], hasMore: false });
        if (path.endsWith("/read") || path.endsWith("/leave")) return json(null, 204);
        return json({ conversation: CONVERSATION }, 201);
      },
    });
    const list = await api.listConversations("team", 5);
    expect(list.conversations[0]).toMatchObject({ unread: 2, members: [{}, { kind: "bot" }] });
    const message = await api.postMessage("c1", {
      body: "@Growthooor status?",
      mentions: ["m2"],
      cards: [
        {
          machineId: "box",
          projectId: "p",
          sessionId: "s",
          name: "Pricing",
          status: "working",
          filesChanged: 4,
        },
      ],
    });
    expect(message.cards[0]).toEqual({ id: "card", access: "private" });
    await api.listMessages("c1", { before: 9 });
    await api.markConversationRead("c1", 9);
    await api.startConversation({ organizationId: "team", people: ["u2"] });
    await api.leaveConversation("c1");
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /api/v1/dms?organizationId=team&after=5",
      "POST /api/v1/dms/c1/messages",
      "GET /api/v1/dms/c1/messages?before=9",
      "POST /api/v1/dms/c1/read",
      "POST /api/v1/dms",
      "POST /api/v1/dms/c1/leave",
    ]);
    expect(calls[1]!.body).toMatchObject({ mentions: ["m2"], cards: [{ filesChanged: 4 }] });
    expect(calls[3]!.body).toEqual({ seq: 9 });
  });
});
