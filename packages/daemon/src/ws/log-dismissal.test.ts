import { describe, expect, it } from "vitest";
import type { AgentInfo, ClientMessage } from "@concors/protocol";
import { logDismissal } from "./protocol-endpoint.ts";

type Request = Extract<ClientMessage, { type: "agent.request" }>;
const request = (operation: Record<string, unknown>) =>
  ({ type: "agent.request", requestId: "r1", operation }) as unknown as Request;

describe("the log of dismissed requests", () => {
  const lines: { fields: Record<string, unknown>; message: string }[] = [];
  const log = {
    info: (fields: Record<string, unknown>, message: string) => lines.push({ fields, message }),
  };
  const workspace = {
    agent: (id: string) => {
      if (id !== "s1") throw new Error("gone");
      return { pending: [{ id: "q1", kind: "questions" }] } as unknown as AgentInfo;
    },
  };

  it("records what dismissed a question, how and from where", () => {
    lines.length = 0;
    logDismissal(
      log,
      workspace,
      request({
        kind: "respond",
        sessionId: "s1",
        pendingId: "q1",
        decision: "decline",
        source: "chat Dismiss button, mouse click",
      }),
    );
    expect(lines).toEqual([
      {
        message: "A client dismissed a pending request",
        fields: {
          sessionId: "s1",
          pendingId: "q1",
          pending: "questions",
          decision: "decline",
          source: "chat Dismiss button, mouse click",
          requestId: "r1",
        },
      },
    ]);
  });

  it("says when an older client gave no source or the request is gone, and skips answers", () => {
    lines.length = 0;
    logDismissal(
      log,
      workspace,
      request({ kind: "respond", sessionId: "s2", pendingId: "q9", decision: "cancel" }),
    );
    expect(lines[0]?.message).toBe("A client cancelled a pending request");
    expect(lines[0]?.fields).toMatchObject({
      pending: "no longer open",
      source: "not given (an older client)",
    });
    logDismissal(
      log,
      workspace,
      request({ kind: "respond", sessionId: "s1", pendingId: "q1", answers: {} }),
    );
    logDismissal(
      log,
      workspace,
      request({ kind: "respond", sessionId: "s1", pendingId: "q1", decision: "accept" }),
    );
    expect(lines).toHaveLength(1);
  });
});
