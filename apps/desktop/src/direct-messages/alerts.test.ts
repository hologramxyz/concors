import { describe, expect, it } from "vitest";
import type { DmConversation } from "@concors/api-client";
import { DM_QUIET_MS, newMessageAlerts } from "./alerts";

const NOW = Date.parse("2026-12-02T12:00:00.000Z");

const conversation = (
  last: { seq: number; authorName: string } | null,
  read = { unread: 0, lastReadSeq: 0 },
  id = "c1",
): DmConversation => ({
  id,
  organizationId: "team",
  title: "Launch crew",
  name: "Launch crew",
  createdByUserId: "u1",
  members: [
    { id: "m1", kind: "person", userId: "u1", name: "Tong", image: null },
    { id: "m2", kind: "person", userId: "u2", name: "Dashk", image: null },
    {
      id: "m3",
      kind: "bot",
      userId: "u1",
      name: "Growthooor",
      image: null,
      machineId: "box",
      botId: "b1",
    },
  ],
  lastMessage: last
    ? { ...last, body: "The secret launch date", createdAt: "2026-12-02T12:00:00.000Z" }
    : null,
  ...read,
  version: last?.seq ?? 0,
  createdAt: "2026-12-02T00:00:00.000Z",
});

describe("direct message alerts", () => {
  it("tells of a teammate's new message by who wrote it, never what", () => {
    const before = [conversation({ seq: 1, authorName: "Dashk" })];
    const after = [conversation({ seq: 2, authorName: "Dashk" }, { unread: 1, lastReadSeq: 1 })];
    const alerts = newMessageAlerts(before, after, new Map(), NOW);
    expect(alerts).toEqual([
      {
        key: "c1:2",
        conversationId: "c1",
        kind: "message",
        title: "Launch crew",
        body: "New message from Dashk.",
      },
    ]);
    expect(JSON.stringify(alerts)).not.toContain("secret");
  });

  it("tells of a bot's answer as a reply", () => {
    const before = [conversation({ seq: 2, authorName: "You" }, { unread: 0, lastReadSeq: 2 })];
    const after = [
      conversation({ seq: 3, authorName: "Growthooor" }, { unread: 1, lastReadSeq: 2 }),
    ];
    expect(newMessageAlerts(before, after, new Map(), NOW)).toMatchObject([
      { kind: "reply", body: "Growthooor replied." },
    ]);
  });

  it("says nothing of one's own messages, Concors's notes, or what was already read", () => {
    const before = [conversation({ seq: 1, authorName: "Dashk" })];
    for (const after of [
      conversation({ seq: 2, authorName: "You" }, { unread: 0, lastReadSeq: 2 }),
      conversation({ seq: 2, authorName: "" }, { unread: 0, lastReadSeq: 1 }),
      // Read elsewhere (the phone) before this poll.
      conversation({ seq: 2, authorName: "Dashk" }, { unread: 0, lastReadSeq: 2 }),
      // Nothing new: another member joined, or a card moved.
      conversation({ seq: 1, authorName: "Dashk" }, { unread: 1, lastReadSeq: 0 }),
    ])
      expect(newMessageAlerts(before, [after], new Map(), NOW)).toEqual([]);
  });

  it("tells of a conversation someone starts with you", () => {
    const started = conversation({ seq: 1, authorName: "Dashk" }, { unread: 1, lastReadSeq: 0 });
    expect(newMessageAlerts([], [started], new Map(), NOW)).toHaveLength(1);
  });

  it("tells once for a burst, until it is read or two minutes pass", () => {
    const first = [conversation({ seq: 2, authorName: "Dashk" }, { unread: 1, lastReadSeq: 1 })];
    const second = [conversation({ seq: 3, authorName: "Dashk" }, { unread: 2, lastReadSeq: 1 })];
    const told = new Map([["c1", NOW - 10_000]]);
    expect(newMessageAlerts(first, second, told, NOW)).toEqual([]);
    expect(newMessageAlerts(first, second, told, NOW - 10_000 + DM_QUIET_MS)).toHaveLength(1);
    // Read in between: the next message is news again.
    const read = [conversation({ seq: 2, authorName: "Dashk" }, { unread: 0, lastReadSeq: 2 })];
    const next = [conversation({ seq: 3, authorName: "Dashk" }, { unread: 1, lastReadSeq: 2 })];
    expect(newMessageAlerts(read, next, told, NOW)).toHaveLength(1);
  });

  it("keeps conversations apart", () => {
    const before = [
      conversation({ seq: 1, authorName: "Dashk" }),
      conversation({ seq: 4, authorName: "Simone" }, { unread: 0, lastReadSeq: 4 }, "c2"),
    ];
    const after = [
      conversation({ seq: 1, authorName: "Dashk" }),
      conversation({ seq: 5, authorName: "Simone" }, { unread: 1, lastReadSeq: 4 }, "c2"),
    ];
    expect(newMessageAlerts(before, after, new Map([["c1", NOW]]), NOW).map((a) => a.key)).toEqual([
      "c2:5",
    ]);
  });
});
