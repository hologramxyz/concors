import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import {
  liveCharacterState,
  nextPhase,
  supervisorTurnState,
  type TurnPhase,
} from "./bot-turn-state";

const item = (patch: Partial<AgentItem>): AgentItem =>
  ({
    id: "i",
    sessionId: "s",
    turnId: "t",
    position: 1,
    revision: 0,
    kind: "tool",
    title: "",
    text: "",
    detail: "",
    status: "running",
    createdAt: "2026-12-04T00:00:00.000Z",
    ...patch,
  }) as AgentItem;
const tool = (presentation: AgentItem["presentation"], title = "") =>
  item({ kind: "tool", title, presentation });

describe("the character's state while the Supervisor's turn runs", () => {
  const state = (patch: Partial<Parameters<typeof liveCharacterState>[0]>) =>
    liveCharacterState({ step: undefined, waiting: undefined, turnItems: [], ...patch });

  it("is Attentive just after the message, before anything comes back", () => {
    expect(state({})).toBe("attentive");
  });
  it("waits on the person with Needs input, whatever step it is on", () => {
    expect(state({ waiting: "Waiting for your approval", step: tool({ type: "shell" }) })).toBe(
      "needsInput",
    );
  });
  it("follows the step: reading, searching, thinking, else working", () => {
    expect(state({ step: tool({ type: "files", fileOperation: "read" }) })).toBe("reading");
    expect(state({ step: tool({ type: "search" }, "Grep") })).toBe("searching");
    expect(state({ step: tool({ type: "thinking" }) })).toBe("thinking");
    expect(state({ step: tool({ type: "shell" }) })).toBe("working");
    expect(state({ step: tool({ type: "files" }) })).toBe("working");
    expect(state({ step: tool(undefined, "mcp__thing") })).toBe("working");
  });
  it("is Working while it writes its reply, and Thinking between steps", () => {
    const writing = item({ kind: "assistant", status: "running", text: "Hello" });
    expect(state({ turnItems: [writing] })).toBe("working");
    const done = item({ kind: "tool", status: "completed", presentation: { type: "shell" } });
    expect(state({ turnItems: [done] })).toBe("thinking");
  });
});

describe("the character's phase through a turn", () => {
  const at = (phase: TurnPhase, status: Parameters<typeof nextPhase>[1]["status"], turnId = "t1") =>
    nextPhase(phase, { enabled: true, agentId: "a1", status, turnId });
  const live: TurnPhase = { kind: "live", turnId: "t1" };
  const rested: TurnPhase = { kind: "none", agentId: "a1", turnId: "t1" };
  // What the chat knew when it opened: an earlier turn, t0.
  const opened: TurnPhase = { kind: "none", agentId: "a1", turnId: "t0" };

  it("comes with the turn, and stays put while nothing changes", () => {
    expect(at(opened, "working")).toEqual(live);
    expect(at(live, "needs_input")).toBe(live);
    expect(at(live, "working")).toBe(live);
  });
  it("plays Success when the turn is done, and rests at once when it is stopped", () => {
    const success = at(live, "done");
    expect(success).toEqual({ kind: "success", turnId: "t1" });
    expect(at(success, "done")).toBe(success);
    expect(at(live, "interrupted")).toEqual(rested);
    expect(at(live, "idle")).toEqual(rested);
  });
  it("plays Success for a turn that finished before the chat ever drew it working", () => {
    expect(at(opened, "done")).toEqual({ kind: "success", turnId: "t1" });
  });
  it("never plays Success for the turn it opened on, nor again for one it showed", () => {
    expect(at(opened, "done", "t0")).toBe(opened);
    expect(at(rested, "done")).toBe(rested);
    // Another chat's finished turn, or one before the chat is known, is only noted.
    expect(at({ kind: "none", agentId: "a2", turnId: "t0" }, "done")).toEqual(rested);
    expect(at({ kind: "none" }, "done")).toEqual(rested);
  });
  it("rests when the turn fails, and never turns that into Success later", () => {
    const failed = at(live, "failed");
    expect(failed).toEqual(rested);
    expect(at(failed, "done")).toBe(failed);
  });
  it("settles, unchanged, while the chat is not known yet", () => {
    const none: TurnPhase = { kind: "none" };
    const unknown = (phase: TurnPhase) =>
      nextPhase(phase, { enabled: true, agentId: undefined, status: undefined, turnId: "" });
    expect(unknown(none)).toBe(none);
    expect(unknown(live)).toEqual(none);
  });
  it("never shows where the chat has no character", () => {
    const off = (phase: TurnPhase) =>
      nextPhase(phase, { enabled: false, agentId: "a1", status: "working", turnId: "t1" });
    expect(off(live)).toEqual(rested);
    expect(off(rested)).toBe(rested);
  });
});

describe("the character at the top of the Supervisor's page", () => {
  const live: TurnPhase = { kind: "live", turnId: "t" };
  const resting: TurnPhase = { kind: "none", agentId: "a", turnId: "t" };
  it("acts the live state while its own turn runs", () => {
    for (const state of [
      "attentive",
      "thinking",
      "reading",
      "searching",
      "working",
      "needsInput",
    ] as const)
      expect(supervisorTurnState(live, state, false)).toBe(state);
  });
  it("plays Success when the turn finishes, then rests idle", () => {
    expect(supervisorTurnState({ kind: "success", turnId: "t" }, "working", false)).toBe("success");
    expect(supervisorTurnState(resting, "thinking", false)).toBe("idle");
  });
  it("shows Error while its failed line is the last thing, and idle once stopped", () => {
    expect(supervisorTurnState(resting, "thinking", true)).toBe("error");
    // Stopped: the phase rests at once, with no Success.
    const stopped = nextPhase(live, {
      enabled: true,
      agentId: "a",
      status: "interrupted",
      turnId: "t",
    });
    expect(supervisorTurnState(stopped, "working", false)).toBe("idle");
  });
});
