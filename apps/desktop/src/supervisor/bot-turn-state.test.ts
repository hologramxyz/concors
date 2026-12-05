import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { END, liveCharacterState, nextPhase, type TurnPhase } from "./bot-turn-state";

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

describe("the character's state while a bot's turn runs", () => {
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
  const at = (
    phase: TurnPhase,
    status: Parameters<typeof nextPhase>[1]["status"],
    anchor = END,
    turnId = "t1",
  ) => nextPhase(phase, { enabled: true, agentId: "a1", status, turnId, anchor });
  const live: TurnPhase = { kind: "live", turnId: "t1", anchor: END };
  // What the chat knew when it opened: an earlier turn, t0.
  const opened: TurnPhase = { kind: "none", agentId: "a1", turnId: "t0" };

  it("comes with the turn, and stays put while nothing changes", () => {
    expect(at(opened, "working")).toEqual(live);
    expect(at(live, "needs_input")).toBe(live);
    expect(at(live, "working", "row-2")).toEqual({ ...live, anchor: "row-2" });
  });
  it("plays Success when the turn is done, and leaves at once when it is stopped", () => {
    expect(at(live, "done")).toEqual({ ...live, kind: "success" });
    expect(at(live, "interrupted")).toEqual({ ...live, kind: "leaving", succeeded: false });
    expect(at(live, "idle")).toEqual({ ...live, kind: "leaving", succeeded: false });
  });
  it("plays Success for a turn that finished before the chat ever drew it working", () => {
    expect(at(opened, "done", "row-3")).toEqual({ kind: "success", turnId: "t1", anchor: "row-3" });
  });
  it("never plays Success for the turn it opened on, nor again for one it showed", () => {
    expect(at(opened, "done", END, "t0")).toBe(opened);
    const shown: TurnPhase = { kind: "none", agentId: "a1", turnId: "t1" };
    expect(at(shown, "done")).toBe(shown);
    // Another chat's finished turn, or one before the chat is known, is only noted.
    expect(at({ kind: "none", agentId: "a2", turnId: "t0" }, "done")).toEqual(shown);
    expect(at({ kind: "none" }, "done")).toEqual(shown);
  });
  it("gives way to the failed line's own character when the turn fails", () => {
    const failed = at(live, "failed");
    expect(failed).toEqual({ kind: "none", agentId: "a1", turnId: "t1" });
    // A failure never turns into Success later.
    expect(at(failed, "done")).toBe(failed);
  });
  it("settles, unchanged, while the chat is not known yet", () => {
    const none: TurnPhase = { kind: "none" };
    expect(
      nextPhase(none, {
        enabled: true,
        agentId: undefined,
        status: undefined,
        turnId: "",
        anchor: END,
      }),
    ).toBe(none);
    expect(
      nextPhase(live, {
        enabled: true,
        agentId: undefined,
        status: undefined,
        turnId: "",
        anchor: END,
      }),
    ).toEqual(none);
  });
  it("never shows where the chat has no character", () => {
    const off = (phase: TurnPhase) =>
      nextPhase(phase, {
        enabled: false,
        agentId: "a1",
        status: "working",
        turnId: "t1",
        anchor: END,
      });
    expect(off(live)).toEqual({ kind: "none", agentId: "a1", turnId: "t1" });
    const none: TurnPhase = { kind: "none", agentId: "a1", turnId: "t1" };
    expect(off(none)).toBe(none);
  });
});
