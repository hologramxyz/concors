import { expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { activeTurnPlan, currentToolLabel, mergeTurnStatus, turnCompletion } from "./turn-status";

const item = (data: Partial<AgentItem> = {}): AgentItem => ({
  id: "item",
  sessionId: "chat",
  turnId: "turn",
  position: 1,
  revision: 1,
  kind: "assistant",
  title: "",
  text: "",
  detail: "",
  status: "completed",
  createdAt: "2026-12-01T00:00:00.000Z",
  ...data,
});

it("selects the active turn's newest checklist, not a proposal or an older turn's tasks", () => {
  const plan = item({
    kind: "plan",
    presentation: { type: "plan", steps: [{ step: "Review", status: "inProgress" }] },
  });
  const proposal = item({ kind: "plan", id: "proposal", text: "## Plan", position: 2 });
  expect(activeTurnPlan([plan, proposal], "turn")).toBe(plan);
  expect(activeTurnPlan([plan, proposal], "another-turn")).toBeUndefined();
  const cleared = item({
    ...plan,
    id: "next",
    position: 3,
    presentation: { type: "plan", steps: [] },
  });
  expect(activeTurnPlan([plan, proposal, cleared], "turn")).toBeUndefined();
});

it("uses the newest running tool and does not revive a stale revision", () => {
  const tool = item({
    kind: "tool",
    status: "running",
    presentation: { type: "shell", command: "pnpm test" },
  });
  const next = item({
    ...tool,
    id: "next",
    position: 2,
    presentation: { type: "shell", command: "pnpm lint" },
  });
  expect(currentToolLabel([tool, next], "turn")).toBe("Running pnpm lint");
  const completed = item({ ...next, status: "completed", revision: 2 });
  expect(currentToolLabel(mergeTurnStatus([tool, completed], [next]), "turn")).toBe(
    "Running pnpm test",
  );
  expect(currentToolLabel([tool], "another-turn")).toBeUndefined();
});

it("extracts at most two actions only from an explicit trailing offer", () => {
  const text =
    "The review found two keyboard issues.\n\nWhat would you like me to do next?\n\n- Fix the keyboard issues\n- Write regression tests\n- Update the notes";
  expect(turnCompletion([item({ text })], "turn")).toEqual({
    summary: "The review found two keyboard issues.",
    question: "What would you like me to do next?",
    options: ["Fix the keyboard issues", "Write regression tests"],
  });
  expect(
    turnCompletion(
      [item({ text: "The checks are green.\n\n- Checked lint\n- Checked types" })],
      "turn",
    ),
  ).toEqual({
    summary: "The checks are green.",
    options: [],
  });
  expect(
    turnCompletion(
      [item({ text: "Done.\n\n\x60\x60\x60\nWant me to continue?\n- Deploy it\n\x60\x60\x60" })],
      "turn",
    )?.options,
  ).toEqual([]);
  expect(turnCompletion([item({ text, status: "running" })], "turn")).toBeUndefined();
  expect(turnCompletion([item({ text })], "another-turn")).toBeUndefined();
});

it("removes Markdown from the completion excerpt", () => {
  const text =
    "**Next steps**\n- **Me:** Run `pnpm test`.\n- **You:** Review [the changes](https://example.com).";
  expect(turnCompletion([item({ text })], "turn")).toEqual({
    summary: "Next steps Me: Run pnpm test. You: Review the changes.",
    options: [],
  });
});

it("preserves Markdown-like characters inside inline code", () => {
  const text = "Updated `__init__.py` and `[opts](defaults)`.";
  expect(turnCompletion([item({ text })], "turn")?.summary).toBe(
    "Updated __init__.py and [opts](defaults).",
  );
});

it("preserves a number at the start of a soft-wrapped line", () => {
  const text = "Verified on Node\n24. The tests pass.";
  expect(turnCompletion([item({ text })], "turn")?.summary).toBe(
    "Verified on Node 24. The tests pass.",
  );
});

it.each([".", ")"])(
  "removes ordered list markers using %s even when numbers are skipped",
  (marker) => {
    const text = `Done.\n1${marker} Run tests\non Node.\n3${marker} Review changes.\n7${marker} Ship.`;
    expect(turnCompletion([item({ text })], "turn")?.summary).toBe(
      "Done. Run tests on Node. Review changes. Ship.",
    );
  },
);

it.each(["## Results", "> Results", "---", "***", "```text\noutput\n```"])(
  "preserves a soft-wrapped number after %s ends the ordered list",
  (block) => {
    const text = `Done.\n1. Run tests.\n${block}\nVerified on Node\n24. The tests pass.`;
    expect(turnCompletion([item({ text })], "turn")?.summary).toContain(
      "Verified on Node 24. The tests pass.",
    );
  },
);

it("keeps an ordered list active across an indented quote", () => {
  const text = "Done.\n1. Run tests.\n   > A note\n2. Ship.";
  expect(turnCompletion([item({ text })], "turn")?.summary).toContain("A note Ship.");
});

it("removes link and image destinations containing balanced parentheses", () => {
  const text = "See [the notes](a_(b).md) and ![the screenshot](view_(1).png).";
  expect(turnCompletion([item({ text })], "turn")?.summary).toBe(
    "See the notes and the screenshot.",
  );
});
