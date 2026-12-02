import { describe, expect, it } from "vitest";
import type { DmConversation, DmMessage } from "@concors/api-client";
import {
  keptMentions,
  matchNames,
  membersSummary,
  mentionQuery,
  mergeConversations,
  mergeMessages,
  tagStatusLabel,
  unreadTotal,
} from "./model";

const conversation = (id: string, at: string, unread = 0) =>
  ({
    id,
    createdAt: "2026-12-01T00:00:00.000Z",
    lastMessage: { seq: 1, authorName: "x", body: "y", createdAt: at },
    unread,
  }) as DmConversation;

describe("direct messages model", () => {
  it("merges what polling brings: changed replace, left go, newest first", () => {
    const merged = mergeConversations(
      [conversation("a", "2026-12-02T01:00:00Z"), conversation("b", "2026-12-02T02:00:00Z")],
      [conversation("a", "2026-12-02T03:00:00Z", 2)],
      ["b"],
    );
    expect(merged.map((c) => [c.id, c.unread])).toEqual([["a", 2]]);
    expect(unreadTotal([conversation("a", "", 2), conversation("b", "", 3)])).toBe(5);
  });

  it("keeps messages in order, a newer copy winning", () => {
    const message = (seq: number, body: string) => ({ seq, body }) as DmMessage;
    expect(
      mergeMessages([message(1, "a"), message(3, "c")], [message(2, "b"), message(3, "c2")]).map(
        (m) => m.body,
      ),
    ).toEqual(["a", "b", "c2"]);
  });

  it("names members in plain words", () => {
    expect(membersSummary([{ kind: "person" }, { kind: "person" }, { kind: "bot" }])).toBe(
      "2 people, 1 bot",
    );
    expect(membersSummary([{ kind: "person" }])).toBe("1 person");
  });

  it("finds the @ being typed, and what it may name", () => {
    expect(mentionQuery("hi @Gro", 7)).toEqual({ start: 3, query: "Gro" });
    expect(mentionQuery("mail@x", 6)).toBeNull();
    expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    const names = [{ name: "QA Engineer" }, { name: "Growthooor" }, { name: "Pricing page fix" }];
    expect(matchNames(names, "eng")).toEqual([{ name: "QA Engineer" }]);
    expect(matchNames(names, "page")).toEqual([{ name: "Pricing page fix" }]);
    expect(matchNames(names, "")).toHaveLength(3);
  });

  it("keeps only mentions still written in the message", () => {
    const picked = [{ name: "Growthooor" }, { name: "Dashk" }];
    expect(keptMentions("@Growthooor go", picked)).toEqual([{ name: "Growthooor" }]);
  });

  it("says how far a tagged bot got", () => {
    expect(tagStatusLabel("Growthooor", "delivered")).toBe("Growthooor is answering");
    expect(tagStatusLabel("Growthooor", "answered")).toBeNull();
  });
});
