import { describe, expect, it } from "vitest";
import type { AgentInfo, AgentPending, WorkspaceSnapshot } from "@concors/protocol";
import { supervisorSessions } from "./bot-counts";
import { overviewRows } from "./overview-model";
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
const approval = {
  kind: "approval",
  id: "a",
  title: "Run tests",
  summary: "Run tests",
} as unknown as AgentPending;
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

describe("the Supervisor's own conversation", () => {
  it("is listed only while it waits on the person: an approval, a failure, a paused queue", () => {
    const blockedOwn = agent({
      projectId: ORIGINAL,
      supervisor: true,
      status: "needs_input",
      pending: [approval],
    });
    const failed = agent({
      projectId: ORIGINAL,
      supervisor: true,
      status: "failed",
      error: "Model overloaded",
      updatedAt: new Date().toISOString(),
    });
    const paused = agent({
      projectId: ORIGINAL,
      supervisor: true,
      queuePaused: true,
      queue: [{ id: "q", text: "Next" }] as AgentInfo["queue"],
    });
    const idle = agent({ projectId: ORIGINAL, supervisor: true });
    const all = [blockedOwn, failed, paused, idle];
    const rows = overviewRows(
      all,
      [],
      new Set(),
      null,
      Date.now(),
      new Set(),
      new Set(all.map((item) => item.id)),
    );
    expect(rows.map((row) => [row.group, row.needs?.action])).toEqual(
      expect.arrayContaining([
        ["Needs you", "Approve"],
        ["Needs you", "Failed"],
        ["Needs you", "Queue paused"],
      ]),
    );
    expect(rows).toHaveLength(3);
    // A Supervisor conversation nobody passes as its own stays out.
    expect(overviewRows(all, [], new Set(), null, Date.now(), new Set())).toHaveLength(0);
  });

  it("lists only the Supervisor's own conversation, never a hidden bot's", () => {
    const withSessions = {
      ...workspace,
      supervisor: {
        ...workspace.supervisor,
        tabs: [
          {
            ...workspace.supervisor!.tabs[0]!,
            nodes: [{ id: "p", kind: "pane", profile: "chat", sessionId: "mine" }],
          },
        ],
      },
      bots: workspace.bots!.map((bot) => ({
        ...bot,
        tabs: [
          {
            ...bot.tabs[0]!,
            nodes: [{ id: "q", kind: "pane", profile: "chat", sessionId: bot.id + "-chat" }],
          },
        ],
      })),
    } as unknown as WorkspaceSnapshot;
    expect([...supervisorSessions(withSessions)]).toEqual([[ORIGINAL, "mine"]]);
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

  it("places a hidden bot's notices under the Supervisor", () => {
    expect(noticePlace(workspace, supervisorChat(REVIEWER)).workspace).toBe("Supervisor");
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
