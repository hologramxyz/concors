import { describe, expect, it } from "vitest";
import {
  SUPERVISOR_STATUS_TITLE,
  type AgentInfo,
  type AgentItem,
  type AgentPending,
  type SupervisorStatus,
  type SupervisorStatusItem,
} from "@concors/protocol";
import { latestStatus, plainRequest, replySuggestion, suggestKey } from "./reply-suggestion";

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

describe("the reply box's one suggestion", () => {
  it("allows the safe requests the latest status message lists that still wait, in plain words", () => {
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
    expect(replySuggestion(latestStatus([older, latest]), [a, b, answered], "Why?")).toEqual({
      text: "Allow the 2 safe requests",
      action: { kind: "allow", statusId: latest.id, entries: [entry(a).id, entry(b).id] },
    });
    expect(
      replySuggestion(latestStatus([message({ items: [entry(a)] })]), [a], undefined)?.text,
    ).toBe("Allow the safe request");
  });
  it("else declines one risky request it would decline, never naming its command", () => {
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
        // A risky item the model picked to allow is never offered to allow.
        entry(waitingAgent(), { group: "your-call", pick: "allow" }),
      ],
    });
    const suggestion = replySuggestion(latestStatus([latest]), [push, reset], "Why?");
    expect(suggestion).toEqual({
      text: "Decline the push to main",
      action: { kind: "decline", statusId: latest.id, entryId: entry(push).id },
    });
    expect(suggestion?.text).not.toContain("git");
  });
  it("else the model's next message, else nothing", () => {
    const done = message({ items: [] });
    const chat = waitingAgent([]);
    expect(replySuggestion(latestStatus([done]), [chat], "Why is the push risky?")).toEqual({
      text: "Why is the push risky?",
    });
    expect(replySuggestion(latestStatus([done]), [chat], undefined)).toBeNull();
    expect(replySuggestion(null, [chat], undefined)).toBeNull();
  });
  it("suggests nothing with no chats at all, and nothing about finished work before any finished", () => {
    // No chats: the box's own "Ask anything…".
    expect(replySuggestion(null, [], "Show what finished")).toBeNull();
    expect(replySuggestion(null, [], "What's going on?")).toBeNull();
    // A chat, none finished: no "Show what finished", other words still.
    const working = { ...waitingAgent([]), status: "working" } as AgentInfo;
    expect(replySuggestion(null, [working], "Show what finished")).toBeNull();
    expect(replySuggestion(null, [working], "What's going on?")).toEqual({
      text: "What's going on?",
    });
    // Chats only in closed workspaces, which Overview does not list, count as none.
    expect(replySuggestion(null, [working], "What's going on?", new Set())).toBeNull();
    expect(
      replySuggestion(null, [working], "What's going on?", new Set([working.projectId])),
    ).toEqual({ text: "What's going on?" });
    // One finished: it may be offered.
    const finished = { ...waitingAgent([]), status: "done" } as AgentInfo;
    expect(replySuggestion(null, [working, finished], "Show what finished")).toEqual({
      text: "Show what finished",
    });
  });
  it("says what a request does in plain words", () => {
    const a = waitingAgent();
    const plain = (text: string) => plainRequest(entry(a, { text }));
    expect(plain("wants to run git push origin main.")).toBe("the push to main");
    expect(plain("wants to run git push.")).toBe("the push");
    expect(plain("wants to run git reset --hard HEAD~1.")).toBe("the reset");
    expect(plain("wants to run rm -rf dist.")).toBe("the delete");
    expect(plain("wants to run pnpm install.")).toBe("the install");
    expect(plain("wants to run curl https://example.com.")).toBe("the download");
    expect(plain("wants to run ./deploy.sh.")).toBe("Game QA's command");
    expect(plain("wants to create haiku.txt.")).toBe("the change to haiku.txt");
    expect(plain('asks "Which color?"')).toBe("Game QA's request");
  });
  it("is asked for again when the status, a waiting item or the conversation changes", () => {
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
