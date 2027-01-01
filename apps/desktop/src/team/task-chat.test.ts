import { describe, expect, it, vi } from "vitest";
import type { TeamAction } from "@concors/api-client";
import type { AgentInfo, AgentOperation } from "@concors/protocol";
import { endTurns, turnUnended } from "./task-chat";

type Chat = Pick<AgentInfo, "id" | "status"> & Partial<AgentInfo>;
const turn = { id: "retry", sessionId: "chat" };
const entry = { id: "retry", text: "Try that again", queuedAt: "" };
const settled: Chat = { id: "chat", status: "failed", turnId: "one" };
const working = (turnId: string): Chat => ({ id: "chat", status: "working", turnId });

/** A machine whose chat moves on by one state each time the app waits. The last says it is over. */
function machine(states: (Chat[] | "over")[], answers: Partial<Record<string, object>> = {}) {
  const asked: string[] = [];
  let agents: Chat[] = [];
  return {
    asked,
    next: vi.fn(async () => void (states.length > 1 && states.shift())),
    chats: {
      get agents() {
        if (states[0] && states[0] !== "over") agents = states[0];
        return agents as AgentInfo[];
      },
      requestAgent: vi.fn(async (operation: AgentOperation) => {
        const { kind } = operation;
        if (kind !== "queue-completion")
          asked.push(kind + ("turnId" in operation ? ` ${String(operation.turnId)}` : ""));
        const over = kind === "queue-completion" && states[0] === "over";
        return {
          outcome: {
            status: "ok",
            ...(over && { queuedCompletion: { status: "done" } }),
            ...answers[kind],
          },
        } as never;
      }),
    },
  };
}

describe("endTurns", () => {
  it("waits for a retry its machine has taken but whose chat still shows the last failure", async () => {
    const m = machine([[settled], [settled], [working("pending:two")], [working("two")], "over"]);
    await endTurns(m.chats, [turn], "stop", m.next);
    expect(m.asked).toEqual(["interrupt two"]);
  });

  it("finds a new chat by the request that opened it, however long that takes", async () => {
    const botStart = { actionId: "retry" } as AgentInfo["botStart"];
    const opening = Array.from({ length: 100 }, () => []);
    const m = machine([...opening, [{ ...working("one"), botStart }], "over"]);
    await endTurns(m.chats, [{ id: "retry", sessionId: null }], "stop", m.next);
    expect(m.asked).toEqual(["interrupt one"]);
  });

  it("goes on to the retry after the turn that was in its way", async () => {
    const m = machine([[working("mine")], [working("two")], "over"]);
    await endTurns(m.chats, [turn], "stop", m.next);
    expect(m.asked).toEqual(["interrupt mine", "interrupt two"]);
  });

  it("drops what a stopped task was told, unless its chat took it first", async () => {
    const held = { ...settled, queue: [entry], queuePaused: true } as Chat;
    const dropped = machine([[held], [settled], "over"]);
    await endTurns(dropped.chats, [turn], "stop", dropped.next);
    expect(dropped.asked).toEqual(["queue-remove"]);
    const taken = machine([[held], [working("two")], "over"]);
    await endTurns(taken.chats, [turn], "stop", taken.next);
    expect(taken.asked).toEqual(["queue-remove", "interrupt two"]);
  });

  it("leaves what a paused task was told, unless a retry is letting it go on", async () => {
    const held = { ...settled, queue: [entry], queuePaused: true } as Chat;
    const paused = machine([[held]]);
    await endTurns(paused.chats, [turn], "pause", paused.next);
    expect(paused.asked).toEqual([]);
    const going = machine([[held], [working("two")], "over"]);
    await endTurns(going.chats, [turn], "pause", going.next);
    expect(going.asked).toEqual(["interrupt two"]);
  });

  it("leaves the person’s own turn alone once the task’s has ended", async () => {
    const m = machine([[working("mine")]], {
      "queue-completion": { queuedCompletion: { status: "done" } },
    });
    await endTurns(m.chats, [turn], "stop", m.next);
    expect(m.asked).toEqual([]);
  });

  it("says nothing when the turn ends by itself, and reports one that will not", async () => {
    const message = "That turn is no longer active";
    const refusal = { interrupt: { status: "error", message } };
    const m = machine([[working("one")]], refusal);
    await expect(endTurns(m.chats, [turn], "pause", m.next)).rejects.toThrow(message);
    const older = machine([[working("one")], [settled]], {
      ...refusal,
      "queue-completion": { status: "error", message: "Unsupported" },
    });
    await expect(endTurns(older.chats, [turn], "stop", older.next)).resolves.toBeUndefined();
  });
});

describe("turnUnended", () => {
  const task = { actions: ["first", "retry"] };
  const first = { id: "first", status: "done", completionStatus: "failed" } as TeamAction;
  const retry = (status: TeamAction["status"], completionStatus?: "interrupted") =>
    [first, { id: "retry", status, completionStatus }] as TeamAction[];
  const agent = (fields: Chat) => fields as AgentInfo;

  it("counts a retry on its way to a chat that looks settled", () => {
    expect(turnUnended(task, retry("claimed"), agent(settled))).toBe(true);
    const queued = agent({ ...settled, queue: [entry] } as Chat);
    expect(turnUnended(task, retry("done"), queued)).toBe(true);
    expect(turnUnended(task, retry("done"), agent(working("two")))).toBe(true);
  });
  it("is over once the chat has settled or the machine has said so", () => {
    expect(turnUnended(task, retry("done"), agent(settled))).toBe(false);
    expect(turnUnended(task, retry("done", "interrupted"), undefined)).toBe(false);
    expect(turnUnended(task, retry("pending"), agent(settled))).toBe(false);
    expect(turnUnended({ actions: ["first"] }, retry("claimed"), undefined)).toBe(false);
  });
  it("trusts only the server where the chat cannot be seen", () => {
    expect(turnUnended(task, retry("done"), undefined)).toBe(true);
  });
});
