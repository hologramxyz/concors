import { expect, it } from "vitest";
import type { AgentPending } from "@concors/protocol";
import { quickResponses, quickCommand } from "./quick-responses";

const question = {
  id: "colour",
  header: "Colour",
  question: "Which colour?",
  isSecret: false,
  options: [{ label: "Blue", description: "Use blue" }],
};
const pending: AgentPending = {
  id: "request",
  turnId: "turn",
  kind: "questions",
  title: "Input",
  summary: "",
  detail: "",
  decisions: [],
  questions: [question],
};

it("offers only complete one-tap answers to a single short choice", () => {
  expect(quickResponses(pending)).toEqual([
    { label: "Blue", description: "Use blue", value: { answers: { colour: ["Blue"] } } },
  ]);
  for (const questions of [
    [question, question],
    [{ ...question, isSecret: true }],
    [{ ...question, question: "a".repeat(113) }],
    [{ ...question, multiSelect: true }],
    [{ ...question, options: null }],
    [{ ...question, options: [{ label: "A".repeat(25), description: "" }] }],
  ]) {
    expect(quickResponses({ ...pending, questions })).toEqual([]);
  }
});

const approval: AgentPending = {
  ...pending,
  kind: "approval",
  title: "Allow command execution?",
  summary: "pnpm test",
  detail: JSON.stringify({ command: "pnpm test" }),
  decisions: ["accept", "decline"],
  questions: [],
  actions: [
    { id: "acceptForSession", decision: "accept", label: "Allow for session" },
    { id: "accept", decision: "accept", label: "Allow once" },
    { id: "decline", decision: "decline", label: "Decline" },
  ],
};

it("pairs a complete short command with its original one-time action IDs", () => {
  expect(quickCommand(approval)).toBe("pnpm test");
  expect(quickResponses(approval).map((c) => c.value)).toEqual([
    { actionId: "accept", decision: "accept" },
    { actionId: "decline", decision: "decline" },
  ]);
});

it("leaves complex or lasting decisions in the review", () => {
  for (const change of [
    { actions: approval.actions?.filter((a) => a.id !== "accept") },
    { approvalKind: "mode" as const },
    { plan: "plan" },
    { detail: JSON.stringify({ command: "a".repeat(73) }) },
    { detail: JSON.stringify({ command: "echo one\necho two" }) },
    { detail: JSON.stringify({ command: "ls", cwd: "/other" }) },
    { summary: "pnpm test\nFolder: /other" },
    {
      detail: JSON.stringify({
        command: JSON.stringify({ file_path: "note", content: "x" }),
        reason: "Write",
      }),
    },
    { detail: JSON.stringify({ command: "bash -lc 'pnpm test'" }) },
    { detail: '{"command":"pnpm test",' },
    { detail: "{}" },
  ]) {
    expect(quickResponses({ ...approval, ...change })).toEqual([]);
  }
});
