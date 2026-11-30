import { describe, expect, it } from "vitest";
import type { AgentInfo, AgentPending, WorkspaceSnapshot } from "@concors/protocol";
import { supervisorChats, supervisorNeedsYou } from "./bot-counts";
import { botOf, supervisorPane, supervisorProject } from "./pane";
import { noticePlace } from "@/notifications/place";
import { botShape } from "./bot-shapes";
import { briefLine } from "./brief";

let next = 0;
const id = () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`;
const ORIGINAL = id(),
  REVIEWER = id(),
  ENGINEER = id(),
  WORKSPACE = id();
const agent = (patch: Partial<AgentInfo> = {}) =>
  ({
    id: id(),
    projectId: WORKSPACE,
    name: "Chat",
    provider: "codex",
    status: "idle",
    pending: [],
    attention: null,
    error: null,
    turnId: null,
    updatedAt: "2026-11-30T10:00:00.000Z",
    ...patch,
  }) as AgentInfo;
const approval = { kind: "approval", id: "a", title: "Run tests" } as unknown as AgentPending;
const blocked = () => agent({ status: "needs_input", pending: [approval] });
const supervisorChat = (projectId: string) => agent({ projectId, supervisor: true });
const container = (projectId: string, name: string) => ({
  id: projectId,
  name,
  directory: "/tmp/" + name,
  version: 0,
  tabs: [
    {
      id: id(),
      name,
      root: projectId + "-pane",
      nodes: [
        {
          id: projectId + "-pane",
          kind: "pane" as const,
          profile: "chat" as const,
          sessionId: null,
        },
      ],
    },
  ],
});
const workspace = {
  projects: [],
  supervisor: container(ORIGINAL, "Supervisor"),
  bots: [
    { ...container(REVIEWER, "Reviewer"), role: "reviews changes" },
    { ...container(ENGINEER, "Product Engineer"), role: "builds features" },
  ],
} as unknown as WorkspaceSnapshot;

describe("each bot's Needs you count", () => {
  it("counts the blocked chats a bot sent work to or watches, once each", () => {
    const original = supervisorChat(ORIGINAL),
      reviewer = supervisorChat(REVIEWER),
      reviewerBeforeClear = supervisorChat(REVIEWER),
      engineer = supervisorChat(ENGINEER);
    const sent = blocked(),
      watched = blocked(),
      shared = blocked(),
      idle = agent(),
      nobodys = blocked();
    const all = [
      original,
      reviewer,
      reviewerBeforeClear,
      engineer,
      sent,
      watched,
      shared,
      idle,
      nobodys,
    ];
    const chats = supervisorChats(
      all,
      [
        { supervisorId: reviewer.id, sessionId: sent.id },
        { supervisorId: reviewer.id, sessionId: sent.id },
        { supervisorId: reviewer.id, sessionId: idle.id },
        { supervisorId: original.id, sessionId: shared.id },
      ],
      [
        // An earlier conversation of the same bot still counts for the bot.
        { supervisorId: reviewerBeforeClear.id, sessionId: watched.id },
        { supervisorId: engineer.id, sessionId: shared.id },
      ],
      ORIGINAL,
    );
    const counts = supervisorNeedsYou(all, chats);
    expect(counts.get(REVIEWER)).toBe(2);
    // Two bots following one blocked chat both count it.
    expect(counts.get(ENGINEER)).toBe(1);
    // The original counts what it touched and every chat no Supervisor touched.
    expect(counts.get(ORIGINAL)).toBe(2);
    // Overview lists the same chats the count is taken from, finished ones too.
    expect([...(chats.get(REVIEWER) ?? [])].sort()).toEqual([sent.id, idle.id, watched.id].sort());
    expect(chats.get(ORIGINAL)?.has(nobodys.id)).toBe(true);
    expect(chats.get(REVIEWER)?.has(nobodys.id)).toBe(false);
  });

  it("ignores records whose Supervisor is not a Supervisor chat", () => {
    const stranger = agent(),
      target = blocked();
    expect(
      supervisorChats([stranger, target], [{ supervisorId: stranger.id, sessionId: target.id }], [])
        .size,
    ).toBe(0);
  });
});

describe("a bot's chat is found and named as the Supervisor's is", () => {
  it("finds each bot's container and pane, and the original's without an ID", () => {
    expect(supervisorProject(workspace)?.id).toBe(ORIGINAL);
    expect(supervisorProject(workspace, REVIEWER)?.id).toBe(REVIEWER);
    expect(supervisorPane(workspace, ENGINEER)?.id).toBe(ENGINEER + "-pane");
    // A bot that is gone falls back to the original rather than showing nothing.
    expect(supervisorProject(workspace, id())?.id).toBe(ORIGINAL);
    expect(botOf(workspace, REVIEWER)?.role).toBe("reviews changes");
    expect(botOf(workspace, ORIGINAL)).toBeNull();
  });

  it("places a bot's notices under its name", () => {
    expect(noticePlace(workspace, supervisorChat(REVIEWER)).workspace).toBe("Reviewer");
    expect(noticePlace(workspace, supervisorChat(ORIGINAL)).workspace).toBe("Supervisor");
  });
});

describe("bot shapes", () => {
  it("gives bots shapes in the order they were made, repeating, and the original the logo", () => {
    const bots = Array.from({ length: 7 }, () => ({ id: id() }));
    const ws = { bots } as unknown as WorkspaceSnapshot;
    expect(bots.map((bot) => botShape(ws, bot.id))).toEqual([
      "square",
      "triangle",
      "diamond",
      "hexagon",
      "pentagon",
      "square",
      "triangle",
    ]);
    expect(botShape(ws, null)).toBe("supervisor");
    expect(botShape(ws, id())).toBe("supervisor");
  });
});

describe("a bot row's last message", () => {
  it("is one plain line, without a chat link's address or code marks", () => {
    expect(
      briefLine(
        "I started [Notes](concors://session/00000000-0000-4000-8000-000000000001), a chat on Haiku.\n\nMore.",
      ),
    ).toBe("I started Notes, a chat on Haiku.");
    expect(briefLine("Done: `agent-sandbox-bots` was closed and reopened.")).toBe(
      "Done: agent-sandbox-bots was closed and reopened.",
    );
  });
});
