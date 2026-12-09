import { expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { completedTurnFooters, formatDuration } from "./duration";
const item = (id: string, turnId: string, kind: AgentItem["kind"], text: string): AgentItem => ({
  id,
  turnId,
  kind,
  text,
  position: 0,
  revision: 0,
  sessionId: "00000000-0000-4000-8000-000000000001",
  title: "",
  detail: "",
  status: "completed",
  createdAt: "2026-09-08T00:00:00.000Z",
});
it("places each completed turn duration on its last reply, without hiding missing or failed replies", () => {
  const result = completedTurnFooters([
    item("earlier", "one", "assistant", "Interim"),
    item("final", "one", "assistant", "Final reply"),
    item("turn:one", "one", "system", "900s"),
    item("turn:unloaded", "unloaded", "system", "10s"),
    item("failed-reply", "failed", "assistant", "Partial"),
    { ...item("turn:failed", "failed", "system", "Provider error"), status: "failed" },
  ]);
  expect([...result.durations]).toEqual([["final", "15m 0s"]]);
  expect([...result.hidden]).toEqual(["turn:one"]);
});
it("places the elapsed time once on the activity, even when the turn has no reply", () => {
  const result = completedTurnFooters(
    [
      item("reply", "one", "assistant", "Final reply"),
      item("turn:one", "one", "system", "18s"),
      item("turn:two", "two", "system", "2s"),
    ],
    new Map([
      ["one", "activity:one"],
      ["two", "activity:two"],
    ]),
  );
  expect([...result.durations]).toEqual([
    ["activity:one", "18s"],
    ["activity:two", "2s"],
  ]);
  expect([...result.hidden]).toEqual(["turn:one", "turn:two"]);
});
it("formats elapsed time across minute/hour boundaries and clamps clock skew", () => {
  expect([-2, 59, 60, 3599, 3600].map(formatDuration)).toEqual([
    "0s",
    "59s",
    "1m 0s",
    "59m 59s",
    "1h 0m",
  ]);
});
it("hides a turn under a second that has no reply or activity, and keeps a longer one", () => {
  const result = completedTurnFooters([
    item("turn:quick", "quick", "system", "0s"),
    item("turn:slow", "slow", "system", "4s"),
  ]);
  expect([...result.durations]).toEqual([]);
  expect([...result.hidden]).toEqual(["turn:quick"]);
});

it("lets an interrupted turn's activity say so, in place of its own line", () => {
  const stopped = (turnId: string) => ({
    ...item(`turn:${turnId}`, turnId, "system", "0s"),
    title: "Interrupted",
    status: "interrupted" as const,
  });
  const result = completedTurnFooters(
    [stopped("one"), stopped("bare")],
    new Map([["one", "activity:call"]]),
  );
  expect([...result.interrupted]).toEqual(["activity:call"]);
  expect([...result.hidden]).toEqual(["turn:one"]);
  expect(result.durations.size).toBe(0);
});
