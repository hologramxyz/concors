import { expect, it, vi } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { readTaskImages } from "./task-images";

it("returns the current promptless turn's image without scanning all older history", async () => {
  const image: AgentItem = {
    id: "background-result",
    sessionId: "session",
    turnId: "background",
    position: 99,
    revision: 0,
    kind: "assistant",
    status: "completed",
    title: "",
    text: "",
    detail: "",
    createdAt: "2026-12-13T15:00:00Z",
    attachments: [{ name: "result.png", mime: "image/png" }],
  };
  const readPage = vi.fn(async (before: number) => ({
    items:
      before === Number.MAX_SAFE_INTEGER
        ? [image]
        : [{ ...image, turnId: "earlier", position: before - 1 }],
    hasMore: before > 1,
  }));

  await expect(readTaskImages("session", "background", readPage)).resolves.toEqual([
    { item: image, attachment: image.attachments?.[0], index: 0 },
  ]);
  expect(readPage.mock.calls).toEqual([[Number.MAX_SAFE_INTEGER], [99], [98], [97], [96]]);
});

it("previews named files in agent order using only completed attachments in the current turn", async () => {
  const item: AgentItem = {
    id: "review",
    sessionId: "session",
    turnId: "current",
    position: 2,
    revision: 0,
    kind: "assistant",
    status: "completed",
    title: "",
    text: "",
    detail: "",
    createdAt: "2026-12-20T15:00:00Z",
    attachments: [
      { name: "ignore.png", mime: "image/png" },
      { name: "report.pdf", mime: "application/pdf" },
      { name: "review.png", mime: "image/png" },
    ],
  };
  const read = vi.fn(async () => ({
    items: [
      item,
      { ...item, turnId: "old", attachments: [{ name: "old.png", mime: "image/png" }] },
    ],
    hasMore: false,
  }));
  const files = await readTaskImages("session", "current", read, [
    "review.png",
    "old.png",
    "report.pdf",
  ]);
  expect(files?.map((f) => [f.attachment.name, f.index])).toEqual([
    ["review.png", 2],
    ["report.pdf", 1],
  ]);
  expect(await readTaskImages("session", "current", read, [])).toEqual([]);
  expect(read).toHaveBeenCalledTimes(1);
});
