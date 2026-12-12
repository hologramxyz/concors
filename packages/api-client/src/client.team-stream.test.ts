import { expect, it, vi } from "vitest";
import { createApiClient, memoryTokenStore } from "./index.ts";

it("reads reply snapshots before EOF, including split UTF-8 and multiple frames per read", async () => {
  let push!: (data: Uint8Array) => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (data) => controller.enqueue(data);
    },
  });
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(body));
  const api = createApiClient({
    baseUrl: "https://example.test",
    tokenStore: memoryTokenStore("tok"),
    fetch,
  });
  const signal = new AbortController().signal;
  const updates = vi.fn();
  const done = api.streamTeamReply("team", "room", "turn", signal, updates);
  const bytes = new TextEncoder().encode('{"seq":1,"text":"🌍"}\n');
  push(bytes.slice(0, -4));
  push(bytes.slice(-4));
  await vi.waitFor(() => expect(updates).toHaveBeenCalledWith({ seq: 1, text: "🌍" }));
  expect(fetch).toHaveBeenCalledWith(
    "https://example.test/api/v1/team/team/rooms/room/turns/turn/stream",
    expect.objectContaining({ signal }),
  );
  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get("authorization")).toBe("Bearer tok");
  push(new TextEncoder().encode('\n{"seq":2,"text":"🌍!"}\n{"done":true}\n'));
  await expect(done).resolves.toBe(true);
  expect(updates).toHaveBeenLastCalledWith({ seq: 2, text: "🌍!" });
});

it("treats a truncated stream as a disconnect without publishing the partial frame", async () => {
  const api = createApiClient({
    baseUrl: "https://example.test",
    tokenStore: memoryTokenStore(),
    fetch: async () => new Response('{"seq":1,"text":"hello"}\n{"seq":2'),
  });
  const updates = vi.fn();
  await expect(
    api.streamTeamReply("team", "room", "turn", new AbortController().signal, updates),
  ).resolves.toBe(false);
  expect(updates).toHaveBeenCalledTimes(1);
});
