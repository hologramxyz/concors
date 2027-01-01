import { expect, it, vi } from "vitest";
import { AgentInfoSchema, type AgentConversation, type AgentItem } from "@concors/protocol";
import { ConversationHistory, HISTORY_WINDOW, type HistoryCursor } from "./conversation-history";
import { activeTurnPlan } from "./turn-status";

const id = "00000000-0000-4000-8000-000000000001";
const agent = AgentInfoSchema.parse({
  id,
  projectId: id,
  provider: "codex",
  name: "History",
  directory: "/test",
  model: null,
  threadId: "thread",
  turnId: null,
  status: "idle",
  error: null,
  revision: 0,
  pending: [],
  startedAt: "2026-09-11T00:00:00.000Z",
  updatedAt: "2026-09-11T00:00:00.000Z",
  turnStartedAt: null,
});
function item(position: number): AgentItem {
  return {
    id: String(position),
    sessionId: id,
    position,
    revision: 0,
    turnId: String(position),
    kind: "assistant",
    title: "Codex",
    text: `Message ${position}`,
    detail: "",
    status: "completed",
    createdAt: agent.startedAt,
  };
}
function fixture(count = 800) {
  const all = Array.from({ length: count }, (_, position) => item(position));
  const page = ({ before, after }: HistoryCursor = {}): AgentConversation => {
    const matching = all.filter(
      (item) =>
        (before === undefined || item.position < before) &&
        (after === undefined || item.position > after),
    );
    const items = after === undefined ? matching.slice(-80) : matching.slice(0, 80);
    return {
      agent,
      items,
      hasMore: (items[0]?.position ?? 0) > 0,
      hasNewer: (items.at(-1)?.position ?? Infinity) < all.length - 1,
    };
  };
  const read = vi.fn(async (cursor: HistoryCursor) => page(cursor));
  return { all, page, read, history: new ConversationHistory(read) };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
it("walks all history in both directions without gaps, duplicates or an unbounded window", async () => {
  const { history, all } = fixture();
  await history.load("latest");
  expect(history.getSnapshot().items).toEqual(all.slice(-80));
  history.setFollowing(false);
  while (history.getSnapshot().hasEarlier) {
    await history.load("earlier");
    const { items } = history.getSnapshot();
    expect(items.length).toBeLessThanOrEqual(HISTORY_WINDOW);
    expect(items).toEqual(all.slice(items[0]!.position, items.at(-1)!.position + 1));
  }
  expect(history.getSnapshot().items[0]?.position).toBe(0);
  expect(history.getSnapshot().hasNewer).toBe(true);
  while (history.getSnapshot().hasNewer) {
    await history.load("newer");
    const { items } = history.getSnapshot();
    expect(items.length).toBeLessThanOrEqual(HISTORY_WINDOW);
    expect(items).toEqual(all.slice(items[0]!.position, items.at(-1)!.position + 1));
  }
  expect(history.getSnapshot().items.at(-1)?.position).toBe(799);
});
it("deduplicates simultaneous edge loads and preserves newer streamed revisions", async () => {
  const { history, read, page } = fixture();
  await history.load("latest");
  const pending = deferred<AgentConversation>();
  read.mockImplementationOnce(() => pending.promise);
  const older = history.load("earlier");
  await history.load("earlier");
  await history.load("newer");
  expect(read).toHaveBeenCalledTimes(2);
  history.receive({ ...item(799), text: "Streamed update", revision: 2 });
  pending.resolve(page({ before: 720 }));
  await older;
  expect(history.getSnapshot().items.at(-1)?.text).toBe("Streamed update");
});
it("streams a revision into its row, keeping every other row and ignoring stale revisions", async () => {
  const { history } = fixture();
  await history.load("latest");
  const before = history.getSnapshot().items;
  history.receive({ ...item(790), text: "Streaming", revision: 2 });
  const streamed = history.getSnapshot().items;
  expect(streamed.map((entry) => entry.position)).toEqual(before.map((entry) => entry.position));
  expect(streamed.filter((entry, index) => entry !== before[index])).toEqual([
    { ...item(790), text: "Streaming", revision: 2 },
  ]);
  history.receive({ ...item(790), text: "Stale", revision: 1 });
  expect(history.getSnapshot().items).toBe(streamed);
  history.receive(item(800));
  expect(history.getSnapshot().items.at(-1)).toEqual(item(800));
  expect(history.getSnapshot().items.slice(0, -1)).toEqual(streamed);
});
it("does not splice live replies into an older window and can jump to the actual latest page", async () => {
  const { history, all } = fixture();
  await history.load("latest");
  for (let i = 0; i < 4; i++) await history.load("earlier");
  const old = history.getSnapshot().items;
  all.push(item(800));
  history.receive(all.at(-1)!);
  expect(history.getSnapshot().items).toEqual(old);
  await history.load("latest");
  expect(history.getSnapshot().items).toEqual(all.slice(-80));
  expect(history.getSnapshot().hasNewer).toBe(false);
});
it("discards a pending old-history page when compaction or truncation changes history", async () => {
  const { history, page, read } = fixture();
  await history.load("latest");
  const pending = deferred<AgentConversation>();
  read.mockImplementationOnce(() => pending.promise);
  const older = history.load("earlier");
  const replacement = {
    agent: { ...agent, historyRevision: 1 },
    items: [item(900)],
    hasMore: false,
    hasNewer: false,
  };
  read.mockResolvedValueOnce(replacement);
  history.invalidate(replacement.agent);
  await vi.waitFor(() => expect(history.getSnapshot().items).toEqual(replacement.items));
  pending.resolve(page({ before: 720 }));
  await older;
  expect(history.getSnapshot().items).toEqual(replacement.items);
});
it("refreshes from a changed history revision found in a page response", async () => {
  const { history, read, page } = fixture();
  await history.load("latest");
  const changed = { ...page({ before: 720 }), agent: { ...agent, historyRevision: 2 } };
  read.mockResolvedValueOnce(changed).mockResolvedValueOnce({ ...changed, items: [item(900)] });
  await history.load("earlier");
  await vi.waitFor(() => expect(history.getSnapshot().items).toEqual([item(900)]));
});
it("reuses adjacent pages in both directions, including streamed revisions and a new tail", async () => {
  const { history, read, all } = fixture();
  await history.load("latest");
  history.setFollowing(false);
  for (let i = 0; i < 5; i++) await history.load("earlier");
  const calls = read.mock.calls.length;
  const revised = { ...item(750), revision: 2, text: "Finished" };
  history.receive(revised);
  history.receive(item(750));
  all.push(item(800));
  history.receive(item(800));
  for (let i = 0; i < 3; i++) await history.load("newer");
  expect(read).toHaveBeenCalledTimes(calls);
  expect(history.getSnapshot().items.at(-1)?.position).toBe(799);
  expect(history.getSnapshot().items).toContainEqual(revised);
  expect(history.getSnapshot().hasNewer).toBe(true);
  await history.load("earlier");
  await history.load("newer");
  expect(read).toHaveBeenCalledTimes(calls);
  await history.load("newer");
  expect(read).toHaveBeenLastCalledWith({ after: 799 });
  expect(history.getSnapshot().items.at(-1)?.position).toBe(800);
  expect(history.getSnapshot().hasNewer).toBe(false);
});
it("reserves a full page for an unknown read and only the actual rows for a cached reversal", async () => {
  const { history } = fixture(245);
  await history.load("latest");
  await history.load("earlier");
  expect(history.evictionBoundary("earlier")).toBeUndefined();
  await history.load("earlier");
  // The window holds 5..244. Up to 80 rows could leave, starting with 165.
  expect(history.evictionBoundary("earlier")).toBe(165);
  await history.load("earlier");
  // Only five older items existed. Both directions can now use the short page.
  expect(history.evictionBoundary("newer")).toBe(4);
  await history.load("newer");
  expect(history.evictionBoundary("earlier")).toBe(240);
  history.cancel();
  expect(history.evictionBoundary("earlier")).toBe(165);
});
it("returns to a cached page without waiting for an opposite read", async () => {
  const { history, read, page } = fixture();
  await history.load("latest");
  for (let i = 0; i < 3; i++) await history.load("earlier");
  const slow = deferred<AgentConversation>();
  read.mockReturnValueOnce(slow.promise);
  const pending = history.load("earlier");
  expect(history.getSnapshot().loading).toBe("earlier");
  await history.load("newer");
  const restored = history.getSnapshot();
  expect(restored.loading).toBeNull();
  expect(restored.items.at(-1)?.position).toBe(799);
  slow.resolve(page({ before: 480 }));
  await pending;
  expect(history.getSnapshot()).toBe(restored);
  expect(read).toHaveBeenCalledTimes(5);
});
it("drops cached pages on disconnect and reloads any changes made while offline", async () => {
  const { history, read, all } = fixture();
  await history.load("latest");
  for (let i = 0; i < 3; i++) await history.load("earlier");
  history.cancel();
  all[799] = { ...item(799), text: "Changed offline", revision: 1 };
  await history.resume();
  await history.load("newer");
  expect(read).toHaveBeenLastCalledWith({ after: 719 });
  expect(history.getSnapshot().items.at(-1)?.text).toBe("Changed offline");
});
it("does not join a cached page across a gap left by a live append", async () => {
  const { history, read } = fixture();
  await history.load("latest");
  for (let i = 0; i < 3; i++) await history.load("earlier");
  await history.load("newer");
  history.receive(item(800));
  await history.load("earlier");
  expect(read).toHaveBeenLastCalledWith({ before: 561 });
  expect(history.getSnapshot().items).toContainEqual(item(560));
});
it("ignores a late page or error when the reader has left that edge", async () => {
  const { history, read } = fixture();
  await history.load("latest");
  const items = history.getSnapshot().items;
  await history.load("earlier", () => false);
  expect(history.getSnapshot().items).toBe(items);
  read.mockRejectedValueOnce(new Error("Offline"));
  await history.load("earlier", () => false);
  expect(history.getSnapshot()).toMatchObject({ loading: null, error: null });
  expect(history.getSnapshot().items).toBe(items);
});
it("keeps history on failure and retries the same forward cursor beyond the cache", async () => {
  const { history, read } = fixture();
  await history.load("latest");
  for (let i = 0; i < 6; i++) await history.load("earlier");
  for (let i = 0; i < 3; i++) await history.load("newer");
  const before = history.getSnapshot().items;
  read.mockRejectedValueOnce(new Error("Connection interrupted"));
  await history.load("newer");
  expect(history.getSnapshot().items).toEqual(before);
  expect(history.getSnapshot().error).toEqual({
    direction: "newer",
    message: "Connection interrupted",
  });
  const cursor = read.mock.calls.at(-1)?.[0];
  await history.load("newer");
  expect(read.mock.calls.at(-1)?.[0]).toEqual(cursor);
  expect(history.getSnapshot().error).toBeNull();
});
it("retries a failed catch-up, and never leaves a hole where it failed", async () => {
  const { history, read, all } = fixture(100);
  await history.load("latest");
  // Replies arrived while this chat was closed, and the read that fetches them fails.
  for (let position = 100; position < 105; position++) all.push(item(position));
  read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
  await history.resume();
  expect(history.getSnapshot().error?.direction).toBe("newer");
  // A live reply lands past the ones that are missing.
  all.push(item(105));
  history.receive(item(105));
  read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
  await history.load("newer");
  // It failed again: the same error in the same place, still with something to retry.
  expect(history.getSnapshot().error?.direction).toBe("newer");
  await history.load("newer");
  expect(history.getSnapshot()).toMatchObject({ error: null, behind: null, hasNewer: false });
  expect(history.getSnapshot().items).toEqual(all.slice(20));
});
it("keeps a reader's place when a failed catch-up is filled in", async () => {
  const { history, read, all } = fixture(100);
  await history.load("latest");
  history.setFollowing(false);
  for (let position = 100; position < 105; position++) all.push(item(position));
  read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
  await history.resume();
  const { reset } = history.getSnapshot();
  await history.load("newer");
  expect(history.getSnapshot().reset).toBe(reset);
  expect(history.getSnapshot().items).toEqual(all.slice(20));
});
it("fills a failed catch-up on the next reconnect", async () => {
  const { history, read, all } = fixture(100);
  await history.load("latest");
  for (let position = 100; position < 105; position++) all.push(item(position));
  read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
  await history.resume();
  all.push(item(105));
  history.receive(item(105));
  history.cancel();
  await history.resume();
  expect(history.getSnapshot().error).toBeNull();
  expect(history.getSnapshot().items).toEqual(all.slice(20));
});
it.each(["jumping to an old message", "paging back"])(
  "pages forward without a hole after a failed catch-up and %s",
  async (away) => {
    const { history, read, all } = fixture();
    await history.load("latest");
    for (let position = 800; position < 805; position++) all.push(item(position));
    read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
    await history.resume();
    all.push(item(805));
    history.receive(item(805));
    history.setFollowing(false);
    if (away === "paging back") for (let i = 0; i < 5; i++) await history.load("earlier");
    else await history.reveal(100);
    const from = history.getSnapshot().items[0]!.position;
    expect(history.getSnapshot().items.at(-1)!.position).toBeLessThan(799);
    for (let i = 0; i < 12 && history.getSnapshot().hasNewer; i++) {
      await history.load("newer");
      const { items } = history.getSnapshot();
      expect(items).toEqual(all.slice(items[0]!.position, items.at(-1)!.position + 1));
      // The next page, not a leap to the end.
      if (i === 0) expect(items[0]!.position).toBeLessThanOrEqual(from + 80);
    }
    expect(history.getSnapshot().items.at(-1)).toEqual(item(805));
  },
);
it("ignores responses after cancellation or after jumping to latest", async () => {
  const { history, read, page } = fixture();
  await history.load("latest");
  const pending = deferred<AgentConversation>();
  read.mockImplementationOnce(() => pending.promise);
  const older = history.load("earlier");
  history.cancel();
  await history.load("latest");
  pending.resolve(page({ before: 720 }));
  await older;
  expect(history.getSnapshot().items).toEqual(page().items);
});
it("retains loaded history with legacy daemons instead of issuing unsupported forward requests", async () => {
  const { page } = fixture();
  const read = vi.fn(async (cursor: HistoryCursor) => {
    const { hasNewer: _, ...legacy } = page(cursor);
    return legacy;
  });
  const history = new ConversationHistory(read);
  await history.load("latest");
  while (history.getSnapshot().hasEarlier) await history.load("earlier");
  expect(history.getSnapshot().items).toHaveLength(800);
  expect(history.evictionBoundary("earlier")).toBeUndefined();
  await history.load("newer");
  expect(read.mock.calls.every(([cursor]) => cursor.after === undefined)).toBe(true);
});
it("bounds streaming at the tail, but keeps a reader's older messages when they scroll away", async () => {
  const { history } = fixture(240);
  await history.load("latest");
  await history.load("earlier");
  await history.load("earlier");
  history.receive(item(240));
  expect(history.getSnapshot().items[0]?.position).toBe(1);
  expect(history.getSnapshot().items).toHaveLength(HISTORY_WINDOW);
  history.setFollowing(false);
  history.receive(item(241));
  expect(history.getSnapshot().items.at(-1)?.position).toBe(240);
  expect(history.getSnapshot().hasNewer).toBe(true);
});
it("jumps directly to indexed messages in either direction and resumes contiguous paging", async () => {
  const { history, all, read } = fixture();
  await history.load("latest");
  await history.reveal(100);
  expect(read).toHaveBeenNthCalledWith(2, { before: 101 });
  expect(read).toHaveBeenLastCalledWith({ after: 100 });
  expect(history.getSnapshot().items).toEqual(all.slice(21, 181));
  expect(history.getSnapshot().hasNewer).toBe(true);
  await history.load("newer");
  expect(history.getSnapshot().items).toEqual(all.slice(21, 261));
  await history.reveal(600);
  expect(read).toHaveBeenLastCalledWith({ after: 600 });
  expect(history.getSnapshot().items).toEqual(all.slice(521, 681));
  await history.load("earlier");
  expect(history.getSnapshot().items).toEqual(all.slice(441, 681));
  expect(history.getSnapshot().items.length).toBeLessThanOrEqual(HISTORY_WINDOW);
});
it("supersedes pending edge loads when jumping, including to already loaded messages", async () => {
  const { history, page, read } = fixture();
  await history.load("latest");
  const pending = deferred<AgentConversation>();
  read.mockImplementationOnce(() => pending.promise);
  const older = history.load("earlier");
  await history.reveal(100);
  const jumped = history.getSnapshot().items;
  pending.resolve(page({ before: 720 }));
  await older;
  expect(history.getSnapshot().items).toEqual(jumped);
  const later = deferred<AgentConversation>();
  read.mockImplementationOnce(() => later.promise);
  const newer = history.load("newer");
  await history.reveal(100);
  later.resolve(page({ after: 100 }));
  await newer;
  expect(history.getSnapshot().items).toEqual(jumped);
  expect(history.getSnapshot().loading).toBeNull();
});
it("keeps the visible window when an indexed jump fails and permits retry", async () => {
  const { history, read, all } = fixture();
  await history.load("latest");
  const current = history.getSnapshot().items;
  read.mockRejectedValueOnce(new Error("Connection interrupted"));
  await expect(history.reveal(100)).rejects.toThrow("Connection interrupted");
  expect(history.getSnapshot().items).toEqual(current);
  expect(history.getSnapshot().loading).toBeNull();
  await history.reveal(100);
  expect(history.getSnapshot().items).toEqual(all.slice(21, 181));
});
it("rejects stale indexed jumps after history changes without restoring deleted messages", async () => {
  const { history, read, page } = fixture();
  await history.load("latest");
  const pending = deferred<AgentConversation>();
  read.mockImplementationOnce(() => pending.promise);
  const jumped = expect(history.reveal(100)).rejects.toThrow("Conversation changed");
  const replacement = { ...page(), agent: { ...agent, historyRevision: 1 }, items: [item(900)] };
  read.mockResolvedValueOnce(replacement);
  history.invalidate(replacement.agent);
  await vi.waitFor(() => expect(history.getSnapshot().items).toEqual(replacement.items));
  pending.resolve(page({ before: 101 }));
  await jumped;
  expect(history.getSnapshot().items).toEqual(replacement.items);
});
it("keeps a contiguous tail when jumping on a backward-only daemon", async () => {
  const { page, all } = fixture();
  const read = vi.fn(async (cursor: HistoryCursor) => {
    const { hasNewer: _, ...legacy } = page(cursor);
    return legacy;
  });
  const history = new ConversationHistory(read);
  await history.load("latest");
  await history.reveal(0);
  expect(history.getSnapshot().items).toEqual(all);
  expect(history.getSnapshot().hasEarlier).toBe(false);
  expect(read.mock.calls.every(([cursor]) => cursor.after === undefined)).toBe(true);
});
it("still follows a chat after rereading from a row more than a page back", async () => {
  const { all, history, read } = fixture(200);
  all[100] = { ...item(100), kind: "user", turnId: "pending:request" };
  await history.load("latest");
  await history.load("earlier");
  history.cancel();
  await history.resume();
  expect(read).toHaveBeenLastCalledWith({ after: 199 });
  expect(history.getSnapshot().hasNewer).toBe(false);
  history.receive(item(200));
  expect(history.getSnapshot().items.at(-1)?.position).toBe(200);
});
it("rereads rows that were unsettled when it stopped listening", async () => {
  const { all, history, read } = fixture(100);
  all[98] = { ...item(98), kind: "user", turnId: "pending:request" };
  await history.load("latest");
  history.cancel();
  // The turn started and failed while no chat or task showed this conversation.
  all[98] = { ...item(98), kind: "user", turnId: "turn", revision: 1 };
  all.push({ ...item(100), turnId: "turn" });
  await history.resume();
  expect(read).toHaveBeenLastCalledWith({ after: 97 });
  const { items } = history.getSnapshot();
  expect(items.map((row) => row.position)).toEqual(all.slice(20).map((row) => row.position));
  expect(items.find((row) => row.position === 98)?.turnId).toBe("turn");
});
it("resumes after a reconnect with only the missed tail, keeping the reader's place", async () => {
  const { all, history, read } = fixture(300);
  await history.load("latest");
  await history.load("earlier");
  const { reset, items } = history.getSnapshot();
  history.cancel();
  all.push(item(300), item(301));
  await history.resume();
  expect(read.mock.calls.at(-1)?.[0]).toEqual({ after: 299 });
  const next = history.getSnapshot();
  expect(next.reset).toBe(reset);
  expect(next.items[0]).toEqual(items[0]);
  expect(next.items.at(-1)?.position).toBe(301);
});
it("keeps a reader's full history window when catching up after resume", async () => {
  const { all, history } = fixture(300);
  await history.load("latest");
  await history.load("earlier");
  await history.load("earlier");
  history.setFollowing(false);
  const { items } = history.getSnapshot();
  all.push(item(300));
  await history.resume();
  const next = history.getSnapshot();
  expect(next.items).toEqual(items);
  expect(next.hasNewer).toBe(true);
  await history.load("newer");
  expect(history.getSnapshot().items.at(-1)?.position).toBe(300);
});

it("preserves a reader's older pages when a backward-only daemon reloads an overlapping tail", async () => {
  const { page, all } = fixture(300);
  const history = new ConversationHistory(async (cursor) => {
    const { hasNewer: _, ...legacy } = page(cursor);
    return legacy;
  });
  await history.load("latest");
  await history.load("earlier");
  history.setFollowing(false);
  const { reset, items } = history.getSnapshot();
  all.push(item(300));
  await history.resume();
  expect(history.getSnapshot().reset).toBe(reset);
  expect(history.getSnapshot().items).toEqual([...items, item(300)]);
});

it("adds what arrived during a backward-only daemon's opening read, with no second read", async () => {
  const { page, all } = fixture(300);
  const initial = deferred<AgentConversation>();
  const { hasNewer: _, ...legacy } = page();
  const read = vi.fn(async (cursor: HistoryCursor) => {
    const { hasNewer: _, ...tail } = page(cursor);
    return tail;
  });
  read.mockReturnValueOnce(initial.promise);
  const resumed = new ConversationHistory(read);
  const loading = resumed.load("latest");
  const newer = item(300);
  resumed.receive(newer);
  initial.resolve(legacy);
  await loading;
  expect(resumed.getSnapshot().items.at(-1)).toEqual(newer);
  expect(resumed.getSnapshot().hasNewer).toBe(false);
  expect(read).toHaveBeenCalledOnce();
  all.push(newer);
  await resumed.resume();
  expect(resumed.getSnapshot().items.at(-1)).toEqual(newer);
  expect(resumed.getSnapshot().hasNewer).toBe(false);
});

it("shows a first prompt and reply that streamed while the empty first read was in flight", async () => {
  for (const bidirectional of [true, false]) {
    const { page, all, read } = fixture(0);
    const answer = (cursor?: HistoryCursor) => {
      const { hasNewer, ...legacy } = page(cursor);
      return bidirectional ? { ...legacy, hasNewer } : legacy;
    };
    const initial = deferred<AgentConversation>();
    read.mockImplementation(async (cursor) => answer(cursor));
    read.mockReturnValueOnce(initial.promise);
    const history = new ConversationHistory(read);
    const loading = history.load("latest");
    const empty = answer();
    all.push(item(0), item(1));
    for (const row of all) history.receive(row);
    initial.resolve(empty);
    await loading;
    expect(history.getSnapshot()).toMatchObject({ items: all, hasNewer: false, ready: true });
    // Combined branch only: another change here keeps the rows that streamed early, so the page
    // is not empty and the second read this one adds is not needed.
    expect(read).toHaveBeenCalledTimes(1);
  }
});

it("does not fetch on resume while the reader is paged away from the tail", async () => {
  const { history, read } = fixture();
  await history.load("latest");
  for (let i = 0; i < 4; i++) await history.load("earlier");
  expect(history.getSnapshot().hasNewer).toBe(true);
  const calls = read.mock.calls.length;
  await history.resume();
  expect(read).toHaveBeenCalledTimes(calls);
});

it("tracks active plan and tool updates without splicing them into an older page", async () => {
  const { history } = fixture();
  await history.load("latest");
  for (let i = 0; i < 4; i++) await history.load("earlier");
  expect(history.getSnapshot().hasNewer).toBe(true);
  const reading = history.getSnapshot().items;
  const plan: AgentItem = {
    ...item(801),
    turnId: "current",
    kind: "plan",
    status: "running",
    presentation: { type: "plan", steps: [{ step: "Validate", status: "inProgress" }] },
  };
  const tool: AgentItem = { ...item(802), turnId: "current", kind: "tool", status: "running" };
  history.receive(plan);
  history.receive(tool);
  expect(history.getSnapshot().items).toBe(reading);
  expect(history.getSnapshot().turnStatus).toEqual(expect.arrayContaining([plan, tool]));
});

it("restores the checklist on opening a long turn, without inserting a gap in the transcript", async () => {
  const { page } = fixture();
  const activePlan: AgentItem = {
    ...item(5),
    turnId: "current",
    kind: "plan",
    status: "running",
    presentation: { type: "plan", steps: [{ step: "Validate", status: "inProgress" }] },
  };
  const active = { ...agent, turnId: activePlan.turnId, status: "working" as const };
  const history = new ConversationHistory(async (cursor) => {
    const result = page(cursor);
    return {
      ...result,
      agent: active,
      items: result.items.map((entry) => ({ ...entry, turnId: active.turnId })),
      activePlan,
    };
  });
  await history.load("latest");
  expect(history.getSnapshot().items).toHaveLength(80);
  expect(history.getSnapshot().items.some((entry) => entry.id === activePlan.id)).toBe(false);
  expect(activeTurnPlan(history.getSnapshot().turnStatus, active.turnId)).toEqual(activePlan);
  const updated = { ...activePlan, revision: 1, text: "Updated while reopening" };
  history.receive(updated);
  await history.load("latest");
  expect(activeTurnPlan(history.getSnapshot().turnStatus, active.turnId)).toEqual(updated);
});

it("ignores a replayed history streamed before the first page, then opens at its latest", async () => {
  const { all, history, read } = fixture();
  const page = deferred<AgentConversation>();
  read.mockReturnValueOnce(page.promise);
  const loading = history.load("latest");
  // An older daemon starts the provider for this read and streams every saved item first.
  for (const replayed of all) history.receive(replayed);
  expect(history.getSnapshot().items).toEqual([]);
  page.resolve({ agent, items: all.slice(-80), hasMore: true, hasNewer: false });
  await loading;
  expect(history.getSnapshot().items.map((item) => item.position)).toEqual(
    all.slice(-80).map((item) => item.position),
  );
  history.receive(item(800));
  expect(history.getSnapshot().items.at(-1)?.position).toBe(800);
});

function subAgent(position: number, status: AgentItem["status"] = "running"): AgentItem {
  return {
    ...item(position),
    id: `sub-${position}`,
    kind: "tool",
    status,
    presentation: { type: "sub_agent" },
  };
}

it("keeps a running sub-agent current though the window never held it", async () => {
  const { page, history } = fixture();
  const old = subAgent(5);
  const read = vi.fn(async (cursor: HistoryCursor) => ({
    ...page(cursor),
    liveSubAgents: [old],
  }));
  const tracked = new ConversationHistory(read);
  await tracked.load("latest");
  expect(tracked.getSnapshot().items.some((entry) => entry.id === old.id)).toBe(false);
  expect(tracked.getSnapshot().subAgents).toEqual([old]);

  // Its updates are outside the window, so the timeline ignores them, but the pin follows them.
  tracked.receive({ ...old, text: "Step two" });
  expect(tracked.getSnapshot().subAgents[0]?.text).toBe("Step two");
  expect(tracked.getSnapshot().items.some((entry) => entry.id === old.id)).toBe(false);

  // It finishes: still known, so an open panel reads it as done rather than working forever.
  tracked.receive({ ...old, status: "completed" });
  expect(tracked.getSnapshot().subAgents[0]?.status).toBe("completed");
  expect(history.getSnapshot().subAgents).toEqual([]);
});

it("starts tracking a sub-agent from its updates, and leaves finished history alone", async () => {
  const { history } = fixture();
  await history.load("latest");
  history.receive(subAgent(5, "completed"));
  expect(history.getSnapshot().subAgents).toEqual([]);
  history.receive(subAgent(5));
  expect(history.getSnapshot().subAgents.map((entry) => entry.id)).toEqual(["sub-5"]);
});

it("takes a read's word for what runs: one that ended while disconnected stops being tracked", async () => {
  const { page } = fixture();
  let live = [subAgent(5)];
  const tracked = new ConversationHistory(async (cursor) => ({
    ...page(cursor),
    liveSubAgents: live,
  }));
  await tracked.load("latest");
  live = [];
  await tracked.resume();
  expect(tracked.getSnapshot().subAgents).toEqual([]);
});

it("keeps what it tracked when an older daemon's read does not report sub-agents", async () => {
  const { history } = fixture();
  await history.load("latest");
  history.receive(subAgent(5));
  await history.resume();
  expect(history.getSnapshot().subAgents.map((entry) => entry.id)).toEqual(["sub-5"]);
});
it("keeps showing the chat while a changed history reloads, then replaces it whole", async () => {
  const { history, read, page } = fixture();
  await history.load("latest");
  const shown = history.getSnapshot();
  const pending = deferred<AgentConversation>();
  read.mockImplementationOnce(() => pending.promise);
  history.invalidate({ ...agent, historyRevision: 1 });
  // Emptying the window here dropped a reader mid-chat to its top until the machine answered.
  expect(history.getSnapshot().items).toBe(shown.items);
  expect(history.getSnapshot().reset).toBe(shown.reset);
  // Items of the new history wait for its page, as do the window's edges.
  history.receive(item(900));
  expect(history.getSnapshot().items).toBe(shown.items);
  await history.load("earlier");
  await expect(history.reveal(10)).rejects.toThrow("Conversation changed");
  expect(read).toHaveBeenCalledTimes(2);
  pending.resolve({ ...page(), agent: { ...agent, historyRevision: 1 }, items: [item(900)] });
  await vi.waitFor(() => expect(history.getSnapshot().items).toEqual([item(900)]));
  expect(history.getSnapshot().reset).toBe(shown.reset + 1);
});

it.each(["the next reconnect", "Retry"])(
  "settles a prompt above the latest page when %s fills in a failed catch-up",
  async (how) => {
    const { history, read, all } = fixture(300);
    all[180] = { ...item(180), kind: "user", turnId: "pending:request" };
    await history.load("latest");
    await history.load("earlier");
    history.setFollowing(false);
    history.cancel();
    all[180] = { ...item(180), kind: "user", turnId: "turn", revision: 1 };
    for (let position = 300; position < 305; position++) all.push(item(position));
    read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
    await history.resume();
    expect(history.getSnapshot().behind).toBe(299);
    await (how === "Retry" ? history.load("newer") : history.resume());
    const { items, behind, error } = history.getSnapshot();
    expect({ behind, error }).toEqual({ behind: null, error: null });
    expect(items.map((row) => row.position)).toEqual(all.slice(140).map((row) => row.position));
    const before = items.find((row) => row.position === 180)?.turnId;
    await history.resume();
    const after = history.getSnapshot().items.find((row) => row.position === 180)?.turnId;
    expect({ before, after }).toEqual({ before: "turn", after: "turn" });
  },
);

it.each(["the next reconnect", "Retry"])(
  "settles a prompt in a full window when %s fills in a failed catch-up",
  async (how) => {
    const { history, read, all } = fixture(400);
    all[180] = { ...item(180), kind: "user", turnId: "pending:request" };
    await history.load("latest");
    await history.load("earlier");
    await history.load("earlier");
    history.setFollowing(false);
    history.cancel();
    all[180] = { ...item(180), kind: "user", turnId: "turn", revision: 1 };
    for (let position = 400; position < 405; position++) all.push(item(position));
    read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
    await history.resume();
    await (how === "Retry" ? history.load("newer") : history.resume());
    const { items, behind, error, hasNewer } = history.getSnapshot();
    expect({ behind, error, hasNewer }).toEqual({ behind: null, error: null, hasNewer: true });
    expect(items.map((row) => row.position)).toEqual(
      all.slice(160, 400).map((row) => row.position),
    );
    expect(items.find((row) => row.position === 180)?.turnId).toBe("turn");
    await history.load("newer");
    const paged = history.getSnapshot();
    expect(paged.hasNewer).toBe(false);
    expect(paged.items.map((row) => row.position)).toEqual(
      all.slice(165).map((row) => row.position),
    );
    expect(paged.items.find((row) => row.position === 180)?.turnId).toBe("turn");
  },
);

it.each([
  ["part of a window", 1],
  ["a full window", 2],
])("keeps %s and settles its prompt when Retry is pressed at the bottom", async (_, pages) => {
  const { history, read, all } = fixture(400);
  const first = 320 - pages * 80;
  all[first + 20] = { ...item(first + 20), kind: "user", turnId: "pending:request" };
  await history.load("latest");
  for (let page = 0; page < pages; page++) await history.load("earlier");
  history.cancel();
  all[first + 20] = { ...item(first + 20), kind: "user", turnId: "turn", revision: 1 };
  for (let position = 400; position < 405; position++) all.push(item(position));
  read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
  await history.resume();
  const { reset } = history.getSnapshot();
  history.setFollowing(true);
  await history.load("newer");
  const shown = history.getSnapshot();
  expect(shown).toMatchObject({ behind: null, error: null, hasNewer: false, reset });
  expect(shown.items.map((row) => row.position)).toEqual(
    all.slice(Math.max(first, 165)).map((row) => row.position),
  );
  expect(shown.items.find((row) => row.position === first + 20)?.turnId).toBe("turn");
});

it("does not bring back an unsettled prompt that recovery pushed out of the window", async () => {
  const { history, read, all } = fixture(400);
  all[161] = { ...item(161), kind: "user", turnId: "pending:request" };
  await history.load("latest");
  await history.load("earlier");
  await history.load("earlier");
  history.cancel();
  all[161] = { ...item(161), kind: "user", turnId: "turn", revision: 1 };
  for (let position = 400; position < 405; position++) all.push(item(position));
  read.mockRejectedValueOnce(new Error("The machine didn’t answer"));
  await history.resume();
  await history.load("newer");
  history.setFollowing(false);
  await history.load("earlier");
  const { items } = history.getSnapshot();
  expect(items.find((row) => row.position === 161)?.turnId).toBe("turn");
});
it("shows a turn whose first rows beat the opening read's answer", async () => {
  // The machine answered the read before the turn began, and the answer arrived after its rows.
  const page = deferred<AgentConversation>();
  const read = vi.fn((_: HistoryCursor) => page.promise);
  const history = new ConversationHistory(read);
  const opening = history.load("latest");
  history.receive({ ...item(1), kind: "user" });
  history.receive({ ...item(3), status: "running", text: "Mess" });
  page.resolve({ agent, items: [], hasMore: false, hasNewer: false });
  await opening;
  expect(history.getSnapshot()).toMatchObject({ hasNewer: false, ready: true });
  expect(history.getSnapshot().items.map((row) => row.position)).toEqual([1, 3]);
  history.receive({ ...item(3), revision: 1 });
  expect(history.getSnapshot().items.at(-1)).toMatchObject({ status: "completed", revision: 1 });
  expect(read).toHaveBeenCalledOnce();
});
it("keeps a turn that began while an empty chat was read again", async () => {
  const pages = [deferred<AgentConversation>(), deferred<AgentConversation>()];
  const read = vi.fn((_: HistoryCursor) => pages[read.mock.calls.length - 1]!.promise);
  const history = new ConversationHistory(read);
  const empty = { agent, items: [], hasMore: false, hasNewer: false };
  const opening = history.load("latest");
  pages[0]!.resolve(empty);
  await opening;
  history.cancel();
  const resumed = history.resume();
  history.receive(item(1));
  pages[1]!.resolve(empty);
  await resumed;
  history.receive(item(3));
  expect(history.getSnapshot().hasNewer).toBe(false);
  expect(history.getSnapshot().items.map((row) => row.position)).toEqual([1, 3]);
});
it("applies an update to a row the opening page already held when it was read", async () => {
  const page = deferred<AgentConversation>();
  const history = new ConversationHistory(() => page.promise);
  const opening = history.load("latest");
  history.receive({ ...item(3), revision: 1 });
  page.resolve({
    agent,
    items: [item(1), { ...item(3), status: "running" }],
    hasMore: false,
    hasNewer: false,
  });
  await opening;
  expect(history.getSnapshot().items.map((row) => row.status)).toEqual(["completed", "completed"]);
});
