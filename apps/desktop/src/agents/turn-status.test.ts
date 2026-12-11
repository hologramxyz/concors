import { expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import {
  activeTurnPlan,
  currentToolLabel,
  mergeTurnStatus,
  supervisorLiveLine,
} from "./turn-status";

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

it("says what the Supervisor is doing in plain words, never a tool's name", () => {
  const names = new Map([["qa", "Game QA"]]);
  const nameOf = (id: string) => names.get(id);
  const control = (operation: object) =>
    item({
      kind: "tool",
      status: "running",
      title: " · mcp__concors-supervisor__concors_control",
      presentation: { type: "mcp", input: JSON.stringify({ operation }) },
    });
  expect(supervisorLiveLine(undefined, nameOf, true)).toBe("Waiting on you");
  expect(supervisorLiveLine(undefined, nameOf, false)).toBe("Thinking");
  expect(supervisorLiveLine(control({ kind: "read", sessionId: "qa" }), nameOf, false)).toBe(
    "Checking Game QA",
  );
  expect(supervisorLiveLine(control({ kind: "read", sessionId: "x" }), nameOf, false)).toBe(
    "Checking a chat",
  );
  expect(supervisorLiveLine(control({ kind: "status" }), nameOf, false)).toBe(
    "Reading the Overview",
  );
  expect(
    supervisorLiveLine(control({ kind: "send", sessionId: "qa", text: "Go" }), nameOf, false),
  ).toBe("Sending instructions to Game QA");
  expect(supervisorLiveLine(control({ kind: "wait", sessionIds: ["qa"] }), nameOf, false)).toBe(
    "Waiting on Game QA",
  );
  // Any other tool: no name of its own.
  const shell = item({ kind: "tool", status: "running", title: "Bash", text: "curl …" });
  expect(supervisorLiveLine(shell, nameOf, false)).toBe("Working");
});
