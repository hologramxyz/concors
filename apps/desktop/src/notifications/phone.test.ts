import { afterEach, expect, it, vi } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import { PhoneAttention, REMIND_MS, type PhoneReport } from "./phone";

const agent = (
  id: string | null = "first",
  kind: "done" | "needs_input" = "needs_input",
  seen = false,
): AgentInfo => ({
  id: "session",
  projectId: "project",
  provider: "codex",
  name: "Codex",
  directory: "/repo",
  model: null,
  threadId: "thread",
  turnId: "turn",
  status: id ? kind : "working",
  error: null,
  startedAt: "",
  updatedAt: "",
  turnStartedAt: null,
  revision: 1,
  pending: [],
  attention: id ? { id, kind, seen, createdAt: "" } : null,
});
function setup(away = true) {
  vi.useFakeTimers();
  const reports: PhoneReport[] = [];
  const state = { away };
  const claimed = new Set<string>();
  let next = 0;
  const phone = new PhoneAttention({
    away: () => state.away,
    claim: async (id) => !claimed.has(id) && !!claimed.add(id),
    report: async (report) => void reports.push(report),
    eventId: () => `event-${++next}`,
  });
  return { phone, reports, state };
}
afterEach(() => vi.useRealTimers());

it("tells the phone when an agent finishes or asks while Concors is not in front", async () => {
  const { phone, reports } = setup();
  phone.observe(agent("a", "done"), true);
  await vi.advanceTimersByTimeAsync(0);
  expect(reports).toEqual([{ eventId: "event-1", kind: "done" }]);
  // The same attention again, as every state update repeats it, is not a second event.
  phone.observe(agent("a", "done"), true);
  await vi.advanceTimersByTimeAsync(REMIND_MS);
  expect(reports).toHaveLength(1);
});

it("stays quiet for old events, seen ones, and a person at the window", async () => {
  const { phone, reports, state } = setup();
  phone.observe(agent("old"), false);
  phone.observe({ ...agent("seen", "done", true), id: "other" }, true);
  phone.observe({ ...agent("sup"), id: "supervisor", supervisor: true }, true);
  state.away = false;
  phone.observe({ ...agent("front", "done"), id: "front" }, true);
  await vi.advanceTimersByTimeAsync(REMIND_MS);
  expect(reports).toEqual([]);
});

it("reminds once about a request still unanswered and unseen, even from the window", async () => {
  const { phone, reports } = setup(false);
  phone.observe(agent("ask"), true);
  await vi.advanceTimersByTimeAsync(REMIND_MS - 1);
  expect(reports).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(reports).toEqual([{ eventId: "event-1", kind: "needs_input", reminder: true }]);
  await vi.advanceTimersByTimeAsync(REMIND_MS * 3);
  expect(reports).toHaveLength(1);
});

it("drops the reminder once the request is seen, answered, deleted or the connection is lost", async () => {
  for (const settle of [
    (phone: PhoneAttention) => phone.observe(agent("ask", "needs_input", true), true),
    (phone: PhoneAttention) => phone.observe(agent(null), true),
    (phone: PhoneAttention) => phone.retain(new Set(["other"])),
    (phone: PhoneAttention) => phone.suspend(),
    (phone: PhoneAttention) => phone.dispose(),
  ]) {
    const { phone, reports } = setup();
    phone.observe(agent("ask"), true);
    await vi.advanceTimersByTimeAsync(1000);
    settle(phone);
    await vi.advanceTimersByTimeAsync(REMIND_MS);
    expect(reports).toEqual([{ eventId: "event-1", kind: "needs_input" }]);
  }
});

it("lets one window report an event when several are open", async () => {
  const { phone, reports } = setup();
  const claim = vi.fn(async () => false);
  const second = new PhoneAttention({ away: () => true, claim, report: vi.fn() });
  second.observe(agent("a", "done"), true);
  phone.observe(agent("a", "done"), true);
  await vi.advanceTimersByTimeAsync(0);
  expect(claim).toHaveBeenCalledWith("phone:a");
  expect(reports).toHaveLength(1);
});
