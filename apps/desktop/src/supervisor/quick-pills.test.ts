import { describe, expect, it } from "vitest";
import {
  SUPERVISOR_STATUS_TITLE,
  type AgentInfo,
  type AgentItem,
  type AgentPending,
  type SupervisorStatus,
  type SupervisorStatusItem,
} from "@concors/protocol";
import { latestStatus, quickActions, quickPills, shortName, suggestKey } from "./quick-pills";

let next = 0;
const id = () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`;
const approval = (): AgentPending => ({
  id: id(),
  turnId: "turn",
  kind: "approval",
  title: "Allow command execution?",
  summary: "",
  detail: "{}",
  decisions: ["accept", "decline", "cancel"],
  questions: [],
});
const waitingAgent = (pending: AgentPending[] = [approval()]) =>
  ({
    id: id(),
    projectId: "00000000-0000-4000-8000-0000000000aa",
    name: "Chat",
    provider: "codex",
    status: pending.length ? "needs_input" : "idle",
    pending,
    attention: null,
    error: null,
    turnId: null,
    updatedAt: "2026-12-04T10:00:00.000Z",
  }) as AgentInfo;
const entry = (
  agent: AgentInfo,
  patch: Partial<SupervisorStatusItem> = {},
): SupervisorStatusItem => ({
  id: `${agent.id}:${agent.pending[0]?.id ?? "none"}`,
  group: "need-you",
  kind: "approval",
  sessionId: agent.id,
  ...(agent.pending[0] ? { pendingId: agent.pending[0].id } : {}),
  chat: "Game QA",
  workspace: "Star Catcher",
  text: "wants to run pnpm test.",
  pick: "allow",
  ...patch,
});
const message = (status: SupervisorStatus, itemId = id()): AgentItem =>
  ({
    id: itemId,
    sessionId: id(),
    turnId: "supervisor:x",
    position: 0,
    revision: 0,
    kind: "system",
    title: SUPERVISOR_STATUS_TITLE,
    text: "",
    detail: JSON.stringify(status),
    status: "completed",
    createdAt: "2026-12-04T10:00:00.000Z",
  }) as AgentItem;

describe("quick action pills", () => {
  it('"Allow N" counts the safe approvals the latest status message lists that still wait', () => {
    const a = waitingAgent(),
      b = waitingAgent(),
      answered = waitingAgent([]);
    const older = message({ items: [entry(a)] });
    const latest = message({
      items: [
        entry(a),
        entry(b),
        { ...entry(answered), id: "gone", pendingId: id() },
        // A question is never allowed by it.
        { ...entry(b), id: "q", kind: "question", pick: "Blue" },
      ],
    });
    const actions = quickActions(latestStatus([older, latest]), [a, b, answered]);
    expect(actions).toEqual([
      {
        kind: "allow",
        label: "Allow 2",
        statusId: latest.id,
        entries: [entry(a).id, entry(b).id],
      },
    ]);
    // Once it ran on the message, no pill.
    const ran = message({
      items: [entry(a)],
      allowAll: { at: "now", allowed: 1, answered: 0, left: 0 },
    });
    expect(quickActions(latestStatus([ran]), [a])).toEqual([]);
  });
  it("never gives a risky request an allow pill, and declines one risky item at most", () => {
    const push = waitingAgent(),
      reset = waitingAgent();
    const latest = message({
      items: [
        entry(push, {
          group: "your-call",
          pick: "decline",
          text: "wants to run git push origin main.",
        }),
        entry(reset, {
          group: "your-call",
          pick: "decline",
          text: "wants to run git reset --hard.",
        }),
        // A risky item the model picked to allow is never allowed by a pill.
        entry(waitingAgent(), { group: "your-call", pick: "allow" }),
      ],
    });
    const actions = quickActions(latestStatus([latest]), [push, reset]);
    expect(actions).toEqual([
      {
        kind: "decline",
        label: "Decline git push",
        statusId: latest.id,
        entryId: entry(push).id,
      },
    ]);
  });
  it("puts action pills first, three at most", () => {
    const pills = quickPills(
      [{ kind: "allow", label: "Allow 1", statusId: "s", entries: ["a"] }],
      ["What's going on?", "Why decline the push?", "Show what finished", "One more"],
    );
    expect(pills.map((p) => p.label)).toEqual([
      "Allow 1",
      "What's going on?",
      "Why decline the push?",
    ]);
    // Without the model's messages, only the action pills.
    expect(quickPills([], [])).toEqual([]);
  });
  it("names an item in a word or two", () => {
    const a = waitingAgent();
    expect(shortName(entry(a, { text: "wants to run git push origin main." }))).toBe("git push");
    expect(shortName(entry(a, { text: "wants to create haiku.txt." }))).toBe("haiku.txt");
    expect(shortName(entry(a, { text: 'asks "Which color?"' }))).toBe("Game QA");
  });
  it("asks for suggestions again when the status, a waiting item or the conversation changes", () => {
    const a = waitingAgent();
    const status = message({ items: [entry(a)] });
    const key = suggestKey([status], [a]);
    expect(suggestKey([status], [a])).toBe(key);
    expect(suggestKey([status], [a, waitingAgent()])).not.toBe(key);
    expect(
      suggestKey([status, { ...status, id: id(), kind: "user", title: "" } as AgentItem], [a]),
    ).not.toBe(key);
  });
});
