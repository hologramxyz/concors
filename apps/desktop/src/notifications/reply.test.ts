import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentItem } from "@concors/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { lastReply, noticeBody } from "./reply";

const item = (kind: AgentItem["kind"], text: string) => ({ kind, text }) as AgentItem;
const answering = (items: AgentItem[]) => ({
  requestAgent: vi.fn(() =>
    Promise.resolve({ outcome: { status: "ok", conversation: { items } } }),
  ) as unknown as DaemonConnection["requestAgent"],
});
const done = { sessionId: "chat", kind: "done" as const, body: "Fix retry" };

afterEach(() => vi.useRealTimers());

it("says what a finished agent answered, without Markdown", async () => {
  const connection = answering([
    item("user", "Fix it"),
    item("assistant", "Looking."),
    item("assistant", "## Result\n\nAll **12 tests** pass."),
    item("tool", "pnpm test"),
  ]);
  expect(await noticeBody(connection, done)).toBe("Fix retry: All 12 tests pass.");
});

it("cuts a long reply short", () => {
  const reply = lastReply([item("assistant", "word ".repeat(100))]);
  expect(reply.length).toBeLessThanOrEqual(160);
  expect(reply.endsWith("…")).toBe(true);
});

it("never shows an earlier turn's reply", () => {
  expect(lastReply([item("assistant", "Old answer"), item("user", "Next")])).toBe("");
});

it("keeps the chat's name when the reply is not needed, fails or is late", async () => {
  const connection = answering([item("assistant", "Which colour?")]);
  expect(await noticeBody(connection, { ...done, kind: "needs_input" })).toBe("Fix retry");
  expect(connection.requestAgent).not.toHaveBeenCalled();
  const failing = { requestAgent: () => Promise.reject(new Error("offline")) };
  expect(await noticeBody(failing, done)).toBe("Fix retry");
  vi.useFakeTimers();
  const body = noticeBody({ requestAgent: () => new Promise(() => undefined) }, done);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await body).toBe("Fix retry");
});
