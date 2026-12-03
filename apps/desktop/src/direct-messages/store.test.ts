import { describe, expect, it, vi } from "vitest";
import type { DmConversation, DmMessage } from "@concors/api-client";
import { DmStore, type DmApi } from "./store";

const conversation = (version: number, unread = 0): DmConversation => ({
  id: "c1",
  organizationId: "team",
  title: null,
  name: "Dashk",
  createdByUserId: "u1",
  members: [],
  lastMessage: null,
  unread,
  lastReadSeq: 0,
  version,
  createdAt: "2026-12-02T00:00:00.000Z",
});
const message = (seq: number): DmMessage => ({
  id: `m${seq}`,
  conversationId: "c1",
  seq,
  threadId: null,
  replyCount: 0,
  lastReplyAt: null,
  replyAuthors: [],
  reactions: [],
  author: { kind: "system" },
  body: `#${seq}`,
  mentions: [],
  cards: [],
  tags: [],
  createdAt: "2026-12-02T00:00:00.000Z",
});

function fakeApi() {
  let version = 1;
  let messages = [message(1)];
  const api = {
    listConversations: vi.fn(async (_org: string, after?: number) => ({
      conversations: (after ?? 0) < version ? [conversation(version, messages.length)] : [],
      removed: [],
      cursor: version,
    })),
    listMessages: vi.fn(async () => ({ messages, hasMore: false })),
    postMessage: vi.fn(async () => message(99)),
    markConversationRead: vi.fn(async () => undefined),
    startConversation: vi.fn(),
    leaveConversation: vi.fn(),
  };
  return {
    api: api as unknown as DmApi & typeof api,
    arrive(seq: number) {
      messages = [...messages, message(seq)];
      version += 1;
    },
  };
}

describe("direct messages store", () => {
  it("polls with a cursor and reads an open conversation again only when it changed", async () => {
    const fake = fakeApi();
    const store = new DmStore(fake.api, "team");
    await store.poll();
    expect(store.getSnapshot().conversations.map((c) => c.unread)).toEqual([1]);
    store.open("c1");
    await vi.waitFor(() => expect(store.getSnapshot().threads.get("c1")?.messages).toHaveLength(1));
    await store.poll();
    expect(fake.api.listConversations).toHaveBeenLastCalledWith("team", 1);
    expect(fake.api.listMessages).toHaveBeenCalledTimes(1);
    fake.arrive(2);
    await store.poll();
    await vi.waitFor(() =>
      expect(
        store
          .getSnapshot()
          .threads.get("c1")
          ?.messages.map((m) => m.seq),
      ).toEqual([1, 2]),
    );
  });

  it("shows a sent message at once, and marks read on screen before the server answers", async () => {
    const fake = fakeApi();
    const store = new DmStore(fake.api, "team");
    await store.poll();
    await store.send("c1", { body: "hi" });
    expect(
      store
        .getSnapshot()
        .threads.get("c1")
        ?.messages.map((m) => m.seq),
    ).toEqual([99]);
    const read = store.markRead("c1", 2);
    expect(store.getSnapshot().conversations[0]?.unread).toBe(0);
    await read;
    expect(fake.api.markConversationRead).toHaveBeenCalledWith("c1", 2);
  });
});
