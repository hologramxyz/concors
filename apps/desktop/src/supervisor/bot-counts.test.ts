import { describe, expect, it } from "vitest";
import type { AgentInfo, AgentPending, WorkspaceSnapshot } from "@concors/protocol";
import { handoffWaits, needsYouByBot, supervisorChats } from "./bot-counts";
import { overviewRows } from "./overview-model";
import { botOf, supervisorPane, supervisorProject } from "./pane";
import { noticePlace } from "@/notifications/place";
import { botShape } from "./bot-shapes";
import { briefLine } from "./brief";
import { teamRows } from "./needs-you-rows";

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
  it("lists and counts each chat under its owner only", () => {
    const sent = blocked(),
      started = blocked(),
      shared = blocked(),
      idle = agent(),
      nobodys = blocked(),
      gone = blocked();
    const all = [supervisorChat(ORIGINAL), supervisorChat(REVIEWER), sent, started, shared];
    all.push(idle, nobodys, gone);
    const chats = supervisorChats(
      all,
      [
        { sessionId: sent.id, projectId: REVIEWER },
        { sessionId: idle.id, projectId: REVIEWER },
        { sessionId: started.id, projectId: ENGINEER },
        // Two bots sent it work; the first, its owner, is the only one that lists it.
        { sessionId: shared.id, projectId: ENGINEER },
        // Owned by a Supervisor that no longer exists.
        { sessionId: gone.id, projectId: id() },
      ],
      [ORIGINAL, REVIEWER, ENGINEER],
    );
    expect([...(chats.get(REVIEWER) ?? [])].sort()).toEqual([sent.id, idle.id].sort());
    expect([...(chats.get(ENGINEER) ?? [])].sort()).toEqual([started.id, shared.id].sort());
    // A chat nobody owns, or whose owner is gone, is in no bot's list, the original's included.
    expect(chats.get(ORIGINAL)).toBeUndefined();
    // Supervisor chats are in no Overview.
    expect([...chats.values()].flatMap((set) => [...set])).toHaveLength(4);
    const count = (own: AgentInfo[]) => {
      const sessions = new Map(own.map((chat) => [chat.projectId, chat.id]));
      const rows = overviewRows(
        all,
        [],
        new Set(),
        null,
        Date.now(),
        new Set(),
        new Set(sessions.values()),
      );
      return new Map([...needsYouByBot(rows, chats, sessions)].map(([k, v]) => [k, v.length]));
    };
    const counts = count([]);
    expect(counts.get(REVIEWER)).toBe(1);
    expect(counts.get(ENGINEER)).toBe(2);
    expect(counts.get(ORIGINAL) ?? 0).toBe(0);
  });

  it("counts a bot's own waiting approval with its chats', once", () => {
    const own = agent({ projectId: REVIEWER, supervisor: true, pending: [approval] });
    const idleOwn = agent({ projectId: ENGINEER, supervisor: true });
    const sent = blocked();
    const all = [own, idleOwn, sent];
    const chats = supervisorChats(
      all,
      [{ sessionId: sent.id, projectId: REVIEWER }],
      [ORIGINAL, REVIEWER, ENGINEER],
    );
    const sessions = new Map([
      [REVIEWER, own.id],
      [ENGINEER, idleOwn.id],
    ]);
    const rows = overviewRows(
      all,
      [],
      new Set(),
      null,
      Date.now(),
      new Set(),
      new Set(sessions.values()),
    );
    const byBot = needsYouByBot(rows, chats, sessions);
    expect(
      byBot
        .get(REVIEWER)
        ?.map((row) => row.agent.id)
        .sort(),
    ).toEqual([own.id, sent.id].sort());
    expect(byBot.get(ENGINEER)).toEqual([]);
    // The original Supervisor's header counts the whole team: every bot's rows, newest first.
    const older = rows
      .map((row) => ({ ...row, updatedAt: "2026-11-30T09:00:00.000Z" }))
      .slice(0, 1);
    const team = teamRows(
      new Map([
        [ENGINEER, older],
        [REVIEWER, byBot.get(REVIEWER) ?? []],
      ]),
    );
    expect(team).toHaveLength(3);
    expect(team.at(-1)?.updatedAt).toBe("2026-11-30T09:00:00.000Z");
    // A Supervisor conversation nobody passes as its own stays out, as before.
    expect(overviewRows(all, [], new Set(), null, Date.now(), new Set())).toHaveLength(1);
  });

  it("counts a bot's own failed turn and paused queue as its own items", () => {
    const failed = agent({
      projectId: REVIEWER,
      supervisor: true,
      status: "failed",
      error: "Model overloaded",
      updatedAt: new Date().toISOString(),
    });
    const paused = agent({
      projectId: ENGINEER,
      supervisor: true,
      queuePaused: true,
      queue: [{ id: "q", text: "Next" }] as AgentInfo["queue"],
    });
    const sessions = new Map([
      [REVIEWER, failed.id],
      [ENGINEER, paused.id],
    ]);
    const rows = overviewRows(
      [failed, paused],
      [],
      new Set(),
      null,
      Date.now(),
      new Set(),
      new Set(sessions.values()),
    );
    const byBot = needsYouByBot(rows, new Map(), sessions);
    expect(byBot.get(REVIEWER)?.map((row) => row.needs?.action)).toEqual(["Failed"]);
    expect(byBot.get(ENGINEER)?.map((row) => row.needs?.action)).toEqual(["Queue paused"]);
  });

  it("leaves a chat the person started off every list until a bot sends it work", () => {
    const target = blocked();
    expect(supervisorChats([target], [], [ORIGINAL]).size).toBe(0);
    // Once the Supervisor sends it work, it is the Supervisor's.
    const chats = supervisorChats(
      [target],
      [{ sessionId: target.id, projectId: ORIGINAL }],
      [ORIGINAL],
    );
    expect([...(chats.get(ORIGINAL) ?? [])]).toEqual([target.id]);
  });
});

describe("what a waiting hand-off waits on", () => {
  it("links the asked bot's own item, and a chat it sent work to since it was asked", () => {
    const asked = agent({ projectId: REVIEWER, supervisor: true, pending: [approval] });
    const sentTo = blocked(),
      earlier = blocked(),
      other = blocked();
    const handoff = {
      id: id(),
      askerId: ENGINEER,
      askerSessionId: id(),
      askedId: REVIEWER,
      askedSessionId: asked.id,
      chain: [ENGINEER, REVIEWER],
      title: "Write CONTRIBUTING.md",
      status: "needs you" as const,
      createdAt: "2026-11-30T10:00:00.000Z",
      updatedAt: "2026-11-30T10:00:00.000Z",
    };
    const delivery = (sessionId: string, createdAt: string) => ({
      id: id(),
      supervisorId: asked.id,
      sessionId,
      projectId: WORKSPACE,
      text: "Do it",
      status: "needs_input" as const,
      createdAt,
      updatedAt: createdAt,
    });
    const all = [asked, sentTo, earlier, other];
    const rows = overviewRows(all, [], new Set(), null, Date.now(), new Set(), new Set([asked.id]));
    const waits = handoffWaits(
      rows,
      [handoff, { ...handoff, id: id(), askedSessionId: id(), status: "done" as const }],
      [
        delivery(sentTo.id, "2026-11-30T10:01:00.000Z"),
        delivery(earlier.id, "2026-11-30T09:00:00.000Z"),
      ],
    );
    expect(waits.get(asked.id)?.id).toBe(handoff.id);
    expect(waits.get(sentTo.id)?.id).toBe(handoff.id);
    // Work sent before the request, or by someone else, is not part of it.
    expect(waits.has(earlier.id)).toBe(false);
    expect(waits.has(other.id)).toBe(false);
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
