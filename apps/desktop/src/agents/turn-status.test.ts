import { expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { activeTurnPlan, currentToolLabel, mergeTurnStatus } from "./turn-status";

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

it("ignores assistant replies when retaining live turn status", () => {
  const tool = item({ id: "tool", kind: "tool", status: "running" });
  const current = [tool];
  expect(mergeTurnStatus(current, [item({ text: "Done." })])).toBe(current);
});
