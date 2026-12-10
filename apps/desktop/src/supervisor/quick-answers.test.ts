import { describe, expect, it } from "vitest";
import type { AgentPending } from "@concors/protocol";
import { quickAnswers } from "./quick-answers";

const question = (questions: unknown[]): AgentPending =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    kind: "questions",
    title: "Codex needs your input",
    summary: "",
    decisions: [],
    questions,
  }) as unknown as AgentPending;

describe("quickAnswers", () => {
  it("offers the choices of one question that wants one of a few", () => {
    const quick = quickAnswers(
      question([
        { id: "color", question: "Which color?", options: [{ label: "Blue" }, { label: "Red" }] },
      ]),
    );
    expect(quick?.options.map((option) => option.label)).toEqual(["Blue", "Red"]);
  });

  it("has none for several questions, several choices at once, or words of one's own", () => {
    const one = { id: "a", question: "Which?", options: [{ label: "A" }] };
    expect(quickAnswers(question([one, { ...one, id: "b" }]))).toBeNull();
    expect(quickAnswers(question([{ ...one, multiSelect: true }]))).toBeNull();
    expect(
      quickAnswers(question([{ id: "notes", question: "Anything else?", options: [] }])),
    ).toBeNull();
  });
});
