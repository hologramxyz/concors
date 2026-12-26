import type { Page, WebSocketRoute } from "@playwright/test";
import { HEARTBEAT_INTERVAL_MS } from "../../packages/protocol/src/heartbeat.ts";
import type { AgentInfo, AgentItem } from "../../packages/protocol/src/index.ts";

/** History-only transport fixture; workspace setup, provider selection and chat rendering are real. */
export async function mockChatHistory(
  page: Page,
  url = "ws://127.0.0.1:7429/ws",
  present: (item: AgentItem) => AgentItem = (item) => item,
) {
  let count = 640;
  let revision = 0;
  // A replay changes the history's revision but keeps its messages; a truncation changes both.
  let historyRevision = 0;
  let agent: AgentInfo | undefined;
  let client: WebSocketRoute | undefined;
  let paused: { direction: string; promise: Promise<void>; release: () => void } | undefined;
  let failure: string | undefined;
  let losing: string | undefined;
  let lost = 0;
  const requests: { sessionId: string; before?: number; after?: number }[] = [];
  // The chat the test opened last. The app also reads other chats on the shared machine, such
  // as a bot's for its last message or the one a new pane starts before its provider is
  // switched, and those reads are not this chat's history.
  let chat: string | undefined;
  const item = (position: number): AgentItem =>
    present({
      id: `history-${revision}-${position}`,
      sessionId: agent?.id ?? "00000000-0000-4000-8000-000000000001",
      turnId: `history-${position}`,
      position,
      revision: 0,
      kind: "user",
      title: "You",
      text: `History ${revision} message ${position}`,
      detail: "",
      status: "completed",
      createdAt: "2026-09-11T00:00:00.000Z",
    });
  await page.routeWebSocket(url, (socket) => {
    client = socket;
    const server = socket.connectToServer();
    const reads = new Map<string, { before?: number; after?: number }>();
    const indexes = new Map<string, number | undefined>();
    const starts = new Set<string>();
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "agent.request" && message.operation.kind === "read") {
        const { sessionId, before, after } = message.operation;
        reads.set(message.requestId, { before, after });
        requests.push({ sessionId, before, after });
      }
      if (
        message.type === "agent.request" &&
        ["start", "switch-provider"].includes(message.operation.kind)
      )
        starts.add(message.requestId);
      if (message.type === "agent.request" && message.operation.kind === "list-messages")
        indexes.set(message.requestId, message.operation.before);
      server.send(raw);
    });
    server.onMessage(async (raw) => {
      const message = JSON.parse(String(raw));
      if (
        starts.delete(message.requestId) &&
        message.type === "agent.result" &&
        message.outcome.status === "ok"
      )
        chat = message.outcome.conversation.agent.id;
      const cursor = reads.get(message.requestId);
      if (
        indexes.has(message.requestId) &&
        message.type === "agent.result" &&
        message.outcome.status === "ok"
      ) {
        const before = indexes.get(message.requestId) ?? count;
        indexes.delete(message.requestId);
        const end = Math.min(before, count);
        const start = Math.max(0, end - 200);
        message.outcome.messageIndex = {
          messages: Array.from({ length: end - start }, (_, offset) => item(start + offset))
            .filter((message) => message.kind === "user")
            .map((message) => ({
              id: message.id,
              position: message.position,
              preview: message.text,
            })),
          hasMore: start > 0,
        };
        message.outcome.conversation.agent.historyRevision = historyRevision;
      }
      if (cursor && message.type === "agent.result" && message.outcome.status === "ok") {
        reads.delete(message.requestId);
        agent = { ...message.outcome.conversation.agent, historyRevision };
        const all = Array.from({ length: count }, (_, position) => item(position));
        const matching = all.filter(
          (item) =>
            (cursor.before === undefined || item.position < cursor.before) &&
            (cursor.after === undefined || item.position > cursor.after),
        );
        const items = cursor.after === undefined ? matching.slice(-80) : matching.slice(0, 80);
        message.outcome.conversation = {
          agent,
          items,
          hasMore: (items[0]?.position ?? 0) > 0,
          hasNewer: (items.at(-1)?.position ?? Infinity) < count - 1,
        };
        const direction =
          cursor.before !== undefined ? "earlier" : cursor.after !== undefined ? "newer" : "latest";
        if (losing === direction) {
          lost++;
          return;
        }
        if (failure === direction) {
          failure = undefined;
          message.outcome = { status: "error", message: "History temporarily unavailable" };
        }
        if (paused?.direction === direction) {
          const pending = paused;
          paused = undefined;
          await pending.promise;
        }
      }
      socket.send(JSON.stringify(message));
    });
  });
  return {
    get requests() {
      return requests
        .filter(({ sessionId }) => !chat || sessionId === chat)
        .map(({ before, after }) => ({ before, after }));
    },
    // The browser clock advances independently of the real daemon running in the test.
    async advanceTime(ms: number) {
      if (!client) throw new Error("History fixture is not connected");
      for (let remaining = ms; remaining > 0; remaining -= HEARTBEAT_INTERVAL_MS) {
        client.send(JSON.stringify({ type: "daemon.heartbeat" }));
        await page.clock.fastForward(Math.min(remaining, HEARTBEAT_INTERVAL_MS));
      }
    },
    failNext(direction: "earlier" | "newer") {
      failure = direction;
    },
    /** Loses the machine's answers to these reads, on a socket that stays up. */
    lose(direction: "latest" | "earlier" | "newer" | undefined) {
      losing = direction;
    },
    lostCount: () => lost,
    /** Messages the page is not told about, as when its connection was away. */
    appendUnseen(messages: number) {
      count += messages;
    },
    pauseNext(direction: "latest" | "earlier" | "newer") {
      let release!: () => void;
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      paused = { direction, promise, release };
      return release;
    },
    append() {
      if (!client || !agent) throw new Error("History fixture is not connected");
      const next = item(count++);
      client.send(JSON.stringify({ type: "agent.item", item: next }));
    },
    truncate() {
      if (!client || !agent) throw new Error("History fixture is not connected");
      count = 120;
      revision++;
      historyRevision++;
      client.send(
        JSON.stringify({
          type: "agent.state",
          agent: { ...agent, revision: agent.revision + 100, historyRevision },
        }),
      );
    },
    /** The machine re-imported the chat's history (a resumed agent replayed it): same messages. */
    replay() {
      if (!client || !agent) throw new Error("History fixture is not connected");
      historyRevision++;
      client.send(
        JSON.stringify({
          type: "agent.state",
          agent: { ...agent, revision: agent.revision + 100, historyRevision },
        }),
      );
    },
  };
}
