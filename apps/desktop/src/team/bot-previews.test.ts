import { expect, it, vi } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { Resource } from "@/data/resource-cache";
import {
  createPreviewLoader,
  lastAgentText,
  lastRoomText,
  previewText,
  readLastAgentText,
} from "./bot-previews";

const item = (position: number, kind: AgentItem["kind"], text: string): AgentItem => ({
  id: "i" + position,
  position,
  revision: 0,
  text,
  sessionId: "00000000-0000-4000-8000-000000000001",
  turnId: "turn",
  kind,
  title: "",
  detail: "",
  status: "completed",
  createdAt: "2026-12-19T12:00:00.000Z",
});
const settle = () => new Promise((resolve) => setTimeout(resolve));

it("makes one plain line of a message", () => {
  expect(previewText("## Done\n\n**Two items** need a [decision](https://x.y):\n- `one`\n")).toBe(
    "Done Two items need a decision: one",
  );
  expect(previewText("```ts\nconst a = 1;\n```\nThat is ~~not~~ it.")).toBe(
    "const a = 1; That is not it.",
  );
  expect(previewText("| a | b |\n| --- | :-: |\n---\nAfter")).toBe("| a | b | After");
  // Cut after the marks are gone, so a long bold line leaves none behind.
  expect(previewText(`**${"word ".repeat(80)}end**`)).not.toContain("*");
  expect(previewText("\n \n")).toBe("");
});

it("takes the last message with something to say", () => {
  const message = (id: string, text: string, deletedAt: string | null = null) => ({
    id,
    userId: null,
    botId: "pm",
    deletedAt,
    threadId: null,
    text,
    cards: [],
    createdAt: "2026-12-19T12:00:00.000Z",
  });
  expect(
    lastRoomText({
      messages: [message("a", "Kept"), message("b", "Gone", "2026-12-19"), message("c", " ")],
    }),
  ).toBe("Kept");
  expect(lastRoomText({ messages: [] })).toBe("");
  expect(lastAgentText([item(1, "assistant", "Shipped."), item(2, "tool", "ls")])).toBe("Shipped.");
});

it("reads a machine's saved messages only with a cursor, past a page of tool calls", async () => {
  // Without a cursor the daemon starts the chat's agent.
  const read = vi
    .fn()
    .mockResolvedValueOnce({ items: [item(90, "tool", "ls")], hasMore: true })
    .mockResolvedValueOnce({ items: [item(10, "assistant", "Here it is.")], hasMore: true });
  await expect(readLastAgentText(read)).resolves.toBe("Here it is.");
  expect(read.mock.calls).toEqual([[Number.MAX_SAFE_INTEGER], [90]]);
});

it("reads once per version, again after a failure, a few at a time", async () => {
  const load = createPreviewLoader(2);
  const request = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue("Hi");
  const resource = new Resource<string>(request);
  load(resource, "1");
  await settle();
  expect(resource.getSnapshot().data).toBeNull();
  load(resource, "1");
  await settle();
  load(resource, "1");
  await settle();
  expect(request).toHaveBeenCalledTimes(2);
  load(resource, "2");
  await settle();
  expect(request).toHaveBeenCalledTimes(3);

  let running = 0;
  let most = 0;
  for (let i = 0; i < 6; i++)
    load(
      new Resource(async () => {
        most = Math.max(most, ++running);
        await settle();
        running--;
      }),
      "1",
    );
  await vi.waitFor(() => expect(running).toBe(0));
  expect(most).toBe(2);
});

it("reads again when the conversation moved on during a read", async () => {
  const load = createPreviewLoader();
  let answer: (text: string) => void = () => undefined;
  const request = vi
    .fn()
    .mockImplementationOnce(() => new Promise<string>((resolve) => (answer = resolve)))
    .mockResolvedValue("New");
  const resource = new Resource<string>(request);
  load(resource, "1");
  await settle();
  load(resource, "2");
  answer("Old");
  await vi.waitFor(() => expect(resource.getSnapshot().data).toBe("New"));
});
