import { expect, it } from "vitest";
import { taskMention, taskRequest } from "./task-mention";

const mine = { space: "mine", id: "a", name: "editor" };
const teammate = { space: "team", id: "b", name: "editor" };
const other = { space: "team", id: "c", name: "editor-in-chief" };

it("only addresses a complete leading bot handle and leaves further tags as text", () => {
  const bots = [mine, other];
  expect(taskMention(bots, "@ed", null)).toMatchObject({ options: bots, recipient: undefined });
  expect(taskMention(bots, "@bot:Editor\nReview this with @editor-in-chief", null)).toMatchObject({
    recipient: mine,
    instruction: "Review this with @editor-in-chief",
  });
  expect(taskMention(bots, "Ask @editor", null).recipient).toBeUndefined();
  expect(taskMention(bots, "@editor  ", null).instruction).toBe("");
});

it("requires an explicit choice for namesakes and never redirects a revoked choice", () => {
  const text = "@editor fix it";
  expect(taskMention([mine, teammate], text, null).recipient).toBeUndefined();
  expect(taskMention([mine, teammate], text, teammate).recipient).toBe(teammate);
  expect(taskMention([mine], text, teammate).recipient).toBeUndefined();
});

it("includes the exact reference for the selected task type", () => {
  expect(
    taskRequest({ kind: "chat", projectId: "project", sessionId: "session" }, "Continue"),
  ).toBe("Continue\n\nAgent chat (projectId project, sessionId session)");
  expect(taskRequest({ kind: "board", id: "board-id", key: "CON-22" }, "Plan")).toBe(
    "Plan\n\nCON-22 (board task ID board-id)",
  );
});
