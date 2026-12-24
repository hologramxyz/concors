import { expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { machineHistory, writingReply } from "./machine-history";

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

it("knows the reply a turn is writing only while it is the turn's latest thing", () => {
  const at = (position: number, data: Partial<AgentItem>): AgentItem => ({
    id: "item-" + position,
    sessionId: "session",
    turnId: "turn",
    position,
    revision: 0,
    kind: "assistant",
    title: "",
    text: "words",
    detail: "",
    status: "completed",
    createdAt: new Date(0).toISOString(),
    ...data,
  });
  const plan = at(1, { kind: "plan", text: "- Read the composer" });
  const tool = at(2, { kind: "tool", text: "", presentation: { type: "shell", command: "ls" } });
  const reply = at(3, {});
  // A checklist is never the reply being written, even between two tools.
  expect(writingReply([plan], [plan], "turn")).toBeUndefined();
  expect(writingReply([plan, reply], [plan, tool], "turn")).toBe(reply.id);
  // Words followed by a tool are a message of their own.
  const more = at(4, { kind: "tool", text: "", presentation: { type: "shell", command: "ls" } });
  expect(writingReply([plan, reply], [plan, tool, more], "turn")).toBeUndefined();
  expect(writingReply([plan, reply], [plan, tool], "other")).toBeUndefined();
});
