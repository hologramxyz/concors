import { expect, it } from "vitest";
import { parseClientMessage, parseDaemonMessage } from "./messages.ts";

it("never accepts commands or extra fields in a watch request or a watch snapshot", () => {
  const requestId = "00000000-0000-4000-8000-000000000001";
  for (const kind of [
    "send",
    "interrupt",
    "respond",
    "read",
    "file.request",
    "workspace.subscribe",
  ]) {
    expect(
      parseClientMessage({
        type: "watch.request",
        requestId,
        operation: { kind, grantId: requestId },
      }).success,
    ).toBe(false);
  }
  expect(
    parseClientMessage({
      type: "watch.request",
      requestId,
      operation: { kind: "revoke", grantId: requestId, command: "open" },
    }).success,
  ).toBe(false);
  const result = (turn: unknown) =>
    parseDaemonMessage({
      type: "watch.result",
      requestId,
      outcome: { kind: "snapshot", snapshot: { status: "done", revision: 1, turns: [turn] } },
    }).success;
  expect(result({ role: "user", text: "hello" })).toBe(true);
  expect(result({ role: "tool", text: "result" })).toBe(false);
  expect(result({ role: "assistant", text: "hello", detail: "private" })).toBe(false);
});
