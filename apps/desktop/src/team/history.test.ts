import { expect, it } from "vitest";
import type { TeamRoomView, TeamTask } from "@concors/api-client";
import { displacedPage } from "./history";

function room(...ids: string[]): TeamRoomView {
  return {
    before: ids[0] ?? null,
    messages: ids.map((id) => ({
      id,
      text: id,
      userId: null,
      botId: "bot",
      threadId: null,
      cards: [{ kind: "action", id }],
      createdAt: "2026-12-01T12:00:00Z",
    })),
    actions: ids.map((id) => ({
      id,
      turnId: id,
      status: "pending",
      machine: "local",
      project: "project",
      operation: { kind: "create_tab", name: id },
    })),
    reactions: ids.map((messageId) => ({ messageId, userId: "user", emoji: "👍" })),
    turns: ids.map((id) => ({ id, messageId: id, botId: "bot", status: "done" })),
    savedIds: ids,
    tasks: ids.map((messageId) => ({ messageId })) as TeamTask[],
  };
}

it("retains each displaced message's metadata and the cursor to refresh it", () => {
  const first = room("a", "b", "c");
  const later = room("c", "d", "e");
  expect(displacedPage(first, later)).toEqual({ cursor: "c", page: room("a", "b") });
  expect(displacedPage(later, room("d", "e", "f"))).toEqual({ cursor: "d", page: room("c") });
});

it("does not duplicate a parent still present on the live page or archive a refresh in place", () => {
  const first = room("a", "b");
  expect(displacedPage(first, room("a", "b"))).toBeNull();
  const later = room("b", "c", "a");
  expect(displacedPage(first, later)).toBeNull();
});
