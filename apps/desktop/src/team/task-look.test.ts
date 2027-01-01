import { describe, expect, it } from "vitest";
import type { TeamTask } from "@concors/api-client";
import type { AgentInfo } from "@concors/protocol";
import { taskLook, threadTask } from "./task-look";

const task = (fields: Partial<TeamTask> = {}): TeamTask => ({
  id: "task",
  origin: "mention",
  messageId: "message",
  threadId: "message",
  botId: "scout",
  hostId: "pier",
  turnId: "turn",
  name: "Prepare a release checklist",
  status: "working",
  progress: "Reading files.",
  waiting: null,
  error: null,
  offline: false,
  activity: "reading",
  step: { now: 2, total: 4 },
  provider: "codex",
  createdAt: "2027-01-01T10:00:00Z",
  updatedAt: "2027-01-01T10:00:00Z",
  actions: ["action"],
  ...fields,
});
const mine = { mine: true, host: "Pier", machine: "Pier’s Mac mini" };
const other = { mine: false, host: "Pier" };
const asking = (question: object, kind = "questions") =>
  ({
    status: "needs_input",
    pending: [{ kind, title: "Run a command", questions: [question] }],
  }) as unknown as AgentInfo;

describe("how a task reads", () => {
  it("shows what goes on now without a full stop, and the step", () => {
    expect(taskLook(task(), mine)).toMatchObject({
      label: "Working",
      line: "Reading files",
      step: "Step 2 of 4",
      spinning: true,
      actions: [],
    });
  });
  it("shows its host the question, and everyone else that it waits for them", () => {
    const needs = task({ status: "needs_input", waiting: "question" });
    const question = "Should the Windows runner failure block the release?";
    expect(taskLook(needs, { ...mine, agent: asking({ question }) })).toMatchObject({
      label: "Needs you",
      line: question,
      actions: ["reply"],
    });
    expect(taskLook(needs, other)).toMatchObject({ line: "Waiting for Pier", actions: [] });
  });
  it("sends an approval, a secret and a fixed choice to the chat", () => {
    for (const agent of [
      asking({ question: "Allow?" }, "approval"),
      asking({ question: "Token?", isSecret: true }),
      asking({ question: "Which?", options: [{ label: "A" }], allowOther: false }),
    ])
      expect(taskLook(task(), { ...mine, agent }).actions).toEqual(["review"]);
  });
  it("does not say work has stopped while its last turn still runs", () => {
    const stopped = task({ status: "stopped", progress: "Stopped by Pier." });
    expect(taskLook(stopped, { ...mine, finishing: true })).toMatchObject({
      label: "Stopping",
      line: "Finishing what it was already doing",
      actions: [],
    });
    const paused = task({ status: "paused", progress: "Paused by Pier." });
    expect(taskLook(paused, { ...mine, finishing: true })).toMatchObject({
      label: "Pausing",
      actions: ["resume"],
    });
    expect(taskLook(stopped, mine)).toMatchObject({ label: "Stopped", line: "Stopped by Pier" });
    expect(taskLook(task(), { ...mine, finishing: true }).label).toBe("Working");
  });

  it("keeps a paused task paused while its chat winds down", () => {
    const paused = task({ status: "paused", progress: "Paused by Pier at step 2 of 4." });
    expect(taskLook(paused, { ...mine, agent: asking({ question: "Go on?" }) })).toMatchObject({
      label: "Paused",
      line: "Paused by Pier at step 2 of 4",
      actions: ["resume"],
    });
  });
  it("gives the result to its host alone", () => {
    const done = task({ status: "done", progress: "Finished." });
    const detail = "\n## **Checklist is ready**: 9 items\n\nMore";
    expect(taskLook({ ...done, detail }, mine).line).toBe("Checklist is ready: 9 items");
    expect(taskLook(done, other).line).toBe("Finished");
  });
  it("offers to run a stale request only where it can run", () => {
    const stale = task({ status: "waiting", waiting: "approval" });
    expect(taskLook(stale, { ...mine, runnable: true }).actions).toEqual(["run"]);
    expect(taskLook(stale, mine).actions).toEqual([]);
  });
});

describe("what went wrong", () => {
  const stuck = (fields: Partial<TeamTask>, reader: Parameters<typeof taskLook>[1] = mine) =>
    taskLook(task({ status: "stuck", ...fields }), reader);
  it("names who is signed out and where", () => {
    expect(stuck({ error: "signed_out" })).toMatchObject({
      line: "Codex is signed out on Pier’s Mac mini. Sign in there, then try again.",
      actions: ["sign-in", "retry"],
    });
    expect(stuck({ error: "signed_out" }, { ...mine, machine: "This computer" }).line).toContain(
      "signed out on this computer.",
    );
    expect(stuck({ error: "signed_out" }, other)).toMatchObject({
      line: "Codex is signed out. Pier needs to sign in.",
      actions: [],
    });
  });
  it("says a machine is offline unless this app is talking to it", () => {
    const offline = task({ offline: true });
    expect(taskLook(offline, mine)).toMatchObject({
      label: "Stuck",
      line: "Pier’s Mac mini is offline. The task continues when it reconnects.",
      actions: ["machines"],
    });
    const agent = { status: "working", pending: [] } as unknown as AgentInfo;
    expect(taskLook(offline, { ...mine, agent }).label).toBe("Working");
  });
  it.each([
    ["credits", {}, ["usage", "retry"]],
    ["rate_limited", {}, ["retry"]],
    ["model_unavailable", { ownsBot: true }, ["bot-settings", "retry"]],
    ["model_unavailable", {}, ["retry"]],
    ["access", {}, []],
  ] as const)("offers what fixes %s", (error, reader, actions) => {
    expect(stuck({ error }, { ...mine, ...reader }).actions).toEqual(actions);
  });
  it("keeps the real reason of an unknown failure for its host", () => {
    const progress = "The coding chat ended with an error.";
    const failed = { error: "failed" as const, progress };
    expect(stuck({ ...failed, detail: "ENOSPC: no space left" }).line).toBe(
      "ENOSPC: no space left",
    );
    expect(stuck(failed, other).line).toBe(progress);
    const code = "Stopped at step 3 of 4: a command exited with code 1.";
    expect(stuck({ ...failed, progress: code, detail: "pnpm test exited" }).line).toBe(code);
  });
});

it("is about the unfinished task in a thread before a later finished one", () => {
  const done = task({ id: "done", status: "done", createdAt: "2027-01-01T11:00:00Z" });
  expect(threadTask([done, task()], "message")?.id).toBe("task");
  expect(threadTask([done], "message")?.id).toBe("done");
  const newer = task({ id: "newer", createdAt: "2027-01-02T00:00:00.000Z" });
  expect(threadTask([task(), newer], "message")?.id).toBe("newer");
  expect(threadTask([task(), newer], "message", "task")?.id).toBe("task");
  expect(threadTask([done, newer], "message", "done")?.id).toBe("done");
  expect(threadTask([done], "other")).toBeUndefined();
});
