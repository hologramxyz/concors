import { expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { machineHistory } from "./machine-history";

it("keeps file-only and captioned bot prompts in order and resolves files on their machine", () => {
  const photo: AgentItem = {
    id: "photo",
    sessionId: "session",
    turnId: "turn",
    position: 0,
    revision: 0,
    kind: "user",
    title: "",
    text: "",
    detail: "",
    status: "completed",
    createdAt: new Date(0).toISOString(),
    attachments: [{ name: "graph.png", mime: "image/png" }],
  };
  const captioned = { ...photo, id: "captioned", text: "Read this" };
  const { data, attachments } = machineHistory(
    [
      photo,
      { ...photo, kind: "tool", id: "tool", text: "do not show" },
      captioned,
      { ...photo, kind: "assistant", id: "answer", text: "Done" },
    ],
    "me",
    "bot",
  );
  expect(data.messages.map((m) => [m.id, m.text])).toEqual([
    ["photo", ""],
    ["captioned", "Read this"],
    ["answer", "Done"],
  ]);
  expect([...attachments.values()]).toEqual([photo, captioned]);
  expect(data.messages[0]).not.toHaveProperty("attachments");
});
