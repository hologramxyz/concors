import { expect, it } from "vitest";
import type { AgentInfo, AgentPending } from "@concors/protocol";
import {
  answerVerb,
  latestAnswer,
  notSent,
  requestCommand,
  requestKind,
  requestTitle,
  settledLine,
  waitingLine,
} from "./job-request-state";

const base: AgentPending = {
  id: "ask",
  turnId: "turn",
  kind: "approval",
  title: "Allow command execution?",
  summary: "",
  detail: JSON.stringify({ command: "pnpm test checkout" }),
  decisions: ["accept", "decline", "cancel"],
  questions: [],
  actions: [
    { id: "accept", label: "Allow once", decision: "accept" },
    { id: "acceptForSession", label: "Allow for this session", decision: "accept" },
    { id: "decline", label: "Decline", decision: "decline" },
    { id: "cancel", label: "Cancel turn", decision: "cancel" },
  ],
};
const question: AgentPending = {
  ...base,
  kind: "questions",
  title: "Question",
  detail: "",
  decisions: [],
  actions: undefined,
  questions: [
    {
      id: "wording",
      header: "",
      question: "Which wording should the pay button use?",
      isSecret: false,
      options: [
        { label: "Pay now", description: "" },
        { label: "Place order", description: "" },
      ],
    },
  ],
};

it("answers here only what Tasks answers: allow once or decline, and a plain question", () => {
  expect(requestKind(base)).toBe("approval");
  expect(requestKind(question)).toBe("question");
  // A plan, a lasting choice with no one-time pair, a secret and a sign-in stay in the chat.
  expect(requestKind({ ...base, approvalKind: "plan", plan: "1. Ship" })).toBe("chat");
  expect(requestKind({ ...base, actions: base.actions?.slice(1, 2), decisions: ["accept"] })).toBe(
    "chat",
  );
  const secret = { ...question.questions[0]!, isSecret: true };
  expect(requestKind({ ...question, questions: [secret] })).toBe("chat");
  expect(
    requestKind({
      ...question,
      kind: "elicitation",
      elicitation: { schema: {}, url: "https://x.y" },
    }),
  ).toBe("chat");
});

it("says what is asked in the chat's own words", () => {
  expect(requestTitle(base, "Codex")).toBe("Allow Codex to run this command?");
  expect(requestTitle(question, "Codex")).toBe("Which wording should the pay button use?");
  expect(requestTitle({ ...base, approvalKind: "plan", plan: "1. Ship" }, "Codex")).toBe(
    "Codex has a plan to review",
  );
  expect(requestCommand(base)?.command).toBe("pnpm test checkout");
  expect(waitingLine(base)).toBe("wants to run");
  expect(waitingLine(question)).toBe("has a question");
});

it("folds an answer to what was answered and where", () => {
  const at = "2027-01-01T10:24:00.000Z";
  const once = { id: "ask", at, decision: "accept" as const, label: "Allow once" };
  expect(settledLine({ ...once, surface: "bot" }, true)).toEqual({
    text: "You allowed once",
    place: "",
  });
  expect(settledLine({ ...once, surface: "tasks" }, false)).toEqual({
    text: "Allowed once",
    place: "in Tasks",
  });
  expect(settledLine({ ...once, surface: "bot" }, false).place).toBe("in the bot’s chat");
  expect(settledLine({ ...once, surface: "tasks" }, false, true).text).toBe("Already allowed once");
  // An older daemon records no place: the line says only what happened.
  expect(settledLine({ id: "ask", at, decision: "decline" }, false)).toEqual({
    text: "Declined",
    place: "",
  });
  expect(answerVerb({ decision: "accept", label: "Allow for this session" })).toBe(
    "allowed for this session",
  );
  expect(answerVerb({})).toBe("answered");
});

it("shows only an answer given since the task began", () => {
  const chat = (answered: AgentInfo["answered"]) => ({ id: "c", answered }) as AgentInfo;
  const old = { id: "old", at: "2026-12-31T09:00:00.000Z" };
  const fresh = { id: "new", at: "2027-01-01T10:24:00.000Z" };
  expect(latestAnswer([chat([old])], "2027-01-01T10:00:00.000Z")).toBeUndefined();
  expect(latestAnswer([chat([old, fresh])], "2027-01-01T10:00:00.000Z")?.answer).toBe(fresh);
});

it("says an answer was not sent, and why", () => {
  expect(notSent("ignored", true)).toBe(
    "Not sent. The computer running this chat is offline. Try again.",
  );
  expect(notSent("Remove a queued follow-up before answering", false)).toBe(
    "Not sent. Remove a queued follow-up before answering. Try again.",
  );
  expect(notSent(undefined, false)).toBe("Not sent. Try again.");
});
