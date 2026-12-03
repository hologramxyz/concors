import { describe, expect, it } from "vitest";
import type { Channel, DmMessage, DmReaction } from "@concors/api-client";
import {
  byDay,
  channelName,
  dayLabel,
  rowTime,
  grouped,
  linkLabel,
  linksIn,
  mergeChannels,
  newLineAt,
  reactionNames,
  shortTitle,
  threadMarkdown,
  toggleReaction,
} from "./model";
import { channelAlerts } from "./alerts";
import { bringOptions, defaultBring } from "./start-chat";

const person = (userId: string, name = userId) =>
  ({ kind: "person", userId, name, image: null }) as const;
const message = (seq: number, author: DmMessage["author"], at: string, body = "") =>
  ({ id: `m${seq}`, seq, author, createdAt: at, body, threadId: null }) as unknown as DmMessage;

describe("channels model", () => {
  it("orders channels by name, replacing changed and dropping left ones", () => {
    const c = (id: string, name: string) => ({ id, name }) as Channel;
    const merged = mergeChannels([c("1", "zeta"), c("2", "alpha")], [c("3", "mid")], ["1"]);
    expect(merged.map((x) => x.name)).toEqual(["alpha", "mid"]);
  });

  it("groups the same person within five minutes, never across people or days", () => {
    const a = message(1, person("u1"), "2026-12-03T16:00:00.000Z");
    expect(grouped(a, message(2, person("u1"), "2026-12-03T16:04:59.000Z"))).toBe(true);
    expect(grouped(a, message(2, person("u1"), "2026-12-03T16:05:01.000Z"))).toBe(false);
    expect(grouped(a, message(2, person("u2"), "2026-12-03T16:01:00.000Z"))).toBe(false);
    expect(grouped(undefined, a)).toBe(false);
    expect(grouped(a, message(2, { kind: "system" }, "2026-12-03T16:01:00.000Z"))).toBe(false);
  });

  it("puts the New line before the first unread message someone else wrote", () => {
    const list = [
      message(1, person("me"), "2026-12-03T16:00:00.000Z"),
      message(2, person("me"), "2026-12-03T16:01:00.000Z"),
      message(3, { kind: "system" }, "2026-12-03T16:02:00.000Z"),
      message(4, person("u2"), "2026-12-03T16:03:00.000Z"),
    ];
    expect(newLineAt(list, 1, "me")).toBe(4);
    expect(newLineAt(list, 4, "me")).toBeNull();
    expect(newLineAt(list, null, "me")).toBeNull();
  });

  it("cuts messages into days with Today and Yesterday", () => {
    const now = new Date("2026-12-03T18:00:00");
    expect(dayLabel("2026-12-03T09:00:00", now)).toBe("Today");
    expect(dayLabel("2026-12-02T09:00:00", now)).toBe("Yesterday");
    const days = byDay([
      message(1, person("a"), "2026-12-02T09:00:00"),
      message(2, person("a"), "2026-12-03T09:00:00"),
      message(3, person("a"), "2026-12-03T10:00:00"),
    ]);
    expect(days.map((d) => d.messages.length)).toEqual([1, 2]);
  });

  it("shows only the time under a day line, and the date too in a thread", () => {
    const now = new Date("2026-12-03T18:00:00");
    const yesterday = "2026-12-02T21:41:00";
    expect(rowTime(yesterday, true, now)).not.toMatch(/Dec/);
    expect(rowTime(yesterday, true, now)).toMatch(/9:41/);
    expect(rowTime(yesterday, false, now)).toMatch(/Dec 2/);
  });

  it("toggles one's reaction at once, and drops an emoji nobody has left", () => {
    const me = { id: "me", name: "Tong" };
    const eyes: DmReaction = {
      emoji: "👀",
      count: 1,
      people: [{ userId: "u2", name: "Dashk" }],
      mine: false,
    };
    const added = toggleReaction([eyes], "👀", me);
    expect(added.on).toBe(true);
    expect(added.reactions[0]).toMatchObject({ count: 2, mine: true });
    expect(reactionNames(added.reactions[0]!, "me")).toBe("Dashk and You");
    const back = toggleReaction(added.reactions, "👀", me);
    expect(back.on).toBe(false);
    expect(back.reactions[0]).toMatchObject({ count: 1, mine: false });
    const fresh = toggleReaction([], "✅", me);
    expect(fresh.reactions).toEqual([
      { emoji: "✅", count: 1, people: [{ userId: "me", name: "Tong" }], mine: true },
    ]);
    expect(toggleReaction(fresh.reactions, "✅", me).reactions).toEqual([]);
  });

  it("names channels the way the server keeps them", () => {
    expect(channelName(" Pricing Launch!! ")).toBe("pricing-launch");
    expect(channelName("a__b  c")).toBe("a-b-c");
    expect(channelName("---")).toBe("");
  });

  it("finds links without trailing punctuation, and labels them short", () => {
    expect(linksIn("See https://concors.dev/pricing. And http://x.io/a?b=1, too")).toEqual([
      "https://concors.dev/pricing",
      "http://x.io/a?b=1",
    ]);
    expect(linkLabel("https://concors.dev/pricing/")).toBe("concors.dev/pricing");
    expect(linkLabel("https://concors.dev/")).toBe("concors.dev");
    expect(shortTitle("Hold the signup email until the pricing page")).toBe(
      "Hold the signup email",
    );
  });
});

describe("start a chat: what it brings along", () => {
  const parent = message(
    1,
    person("u2", "Dashk"),
    "2026-12-03T16:39:00.000Z",
    "Hold the signup email until https://concors.dev/pricing is right.",
  );
  const replyMessage = message(2, person("u3", "Simone"), "2026-12-03T16:42:00.000Z", "Agreed.");
  const files = {
    links: [
      {
        url: "https://concors.dev/pricing",
        messageId: "m1",
        threadId: null,
        author: "Dashk",
        createdAt: "",
      },
      {
        url: "https://example.com/brief",
        messageId: "m9",
        threadId: null,
        author: "Tong",
        createdAt: "",
      },
    ],
    chats: [
      {
        card: {
          id: "c1",
          access: "open" as const,
          machineId: "box",
          projectId: "p",
          sessionId: "s",
          name: "Launch post",
          status: "needs_you" as const,
          filesChanged: 1,
          updatedAt: "",
        },
        messageId: "m5",
        threadId: null,
      },
    ],
  };

  it("offers the thread, each link once, and chats the reader can open", () => {
    const options = bringOptions({
      channel: { name: "launch" },
      thread: [parent, replyMessage],
      files,
    });
    expect(options.map((o) => o.label)).toEqual([
      "Thread: Hold the signup email",
      "concors.dev/pricing",
      "example.com/brief",
      "Launch post",
    ]);
    // The thread goes along with who said what.
    expect(options[0]?.content).toContain("**Dashk**");
    expect(options[0]?.content).toContain("Agreed.");
    // Pre-filled: the thread and the links in it, not the rest of the channel.
    expect(defaultBring(options, [parent, replyMessage]).map((o) => o.label)).toEqual([
      "Thread: Hold the signup email",
      "concors.dev/pricing",
    ]);
  });

  it("offers the files chats here changed, by name, with their change", () => {
    const card = files.chats[0]!.card;
    const options = bringOptions({
      channel: { name: "launch" },
      thread: [parent],
      files,
      changes: [
        {
          card,
          file: {
            path: "site/pricing/page.tsx",
            status: "modified",
            added: 3,
            removed: 1,
            changedAt: "2026-12-03T16:50:00.000Z",
            diff: "-Billed yearly\n+$9 a month, billed yearly",
          },
        },
      ],
    });
    const file = options.find((o) => o.kind === "file");
    expect(file).toMatchObject({ key: "file:box:s:site/pricing/page.tsx", label: "page.tsx" });
    expect(file?.content).toContain("# File: site/pricing/page.tsx");
    expect(file?.content).toContain('Changed by the chat "Launch post", shown in #launch');
    expect(file?.content).toContain("+$9 a month, billed yearly");
    // Not brought along until picked.
    expect(defaultBring(options, [parent]).some((o) => o.kind === "file")).toBe(false);
  });

  it("writes a thread out for an agent without Concors's own notes", () => {
    const text = threadMarkdown({ name: "launch" }, [
      parent,
      message(3, { kind: "system" }, "2026-12-03T16:50:00.000Z", "Simone joined."),
    ]);
    expect(text).toContain("# Thread in #launch");
    expect(text).not.toContain("joined");
  });
});

describe("channel alerts", () => {
  const channel = (alert: Channel["alert"], lastReadSeq = 0) =>
    ({ id: "c1", name: "launch", lastReadSeq, alert }) as Channel;
  const mention = {
    seq: 5,
    authorName: "Simone",
    reason: "mention" as const,
    bot: false,
    threadId: null,
  };

  it("tells of a new message that alerts the reader, once", () => {
    const alerts = channelAlerts([channel(null)], [channel(mention)], new Map(), 0);
    expect(alerts).toEqual([
      {
        key: "c1:5",
        conversationId: "c1",
        kind: "message",
        title: "#launch",
        body: "Simone mentioned you.",
      },
    ]);
    expect(channelAlerts([channel(mention)], [channel(mention)], new Map(), 0)).toEqual([]);
  });

  it("says a thread reply or a bot's answer as such, and stays quiet once read", () => {
    const reply = { ...mention, reason: "thread" as const };
    expect(channelAlerts([], [channel(reply)], new Map(), 0)[0]?.body).toBe(
      "New reply from Simone.",
    );
    const bot = { ...mention, authorName: "Growthooor", bot: true, reason: "thread" as const };
    expect(channelAlerts([], [channel(bot)], new Map(), 0)[0]).toMatchObject({
      kind: "reply",
      body: "Growthooor replied.",
    });
    expect(channelAlerts([], [channel(mention, 5)], new Map(), 0)).toEqual([]);
  });

  it("waits two minutes before telling of the same unread channel again", () => {
    const later = { ...mention, seq: 6 };
    const told = new Map([["c1", 0]]);
    expect(channelAlerts([channel(mention)], [channel(later)], told, 60_000)).toEqual([]);
    expect(channelAlerts([channel(mention)], [channel(later)], told, 121_000)).toHaveLength(1);
  });
});
