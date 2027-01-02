import { expect, it } from "vitest";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import { taskProgress } from "./task-progress";

const agent = { status: "working", turnId: "turn", pending: [] } as unknown as AgentInfo;
const item = (fields: Partial<AgentItem>) =>
  ({
    id: crypto.randomUUID(),
    turnId: "turn",
    position: 1,
    kind: "tool",
    title: "Read secret.env",
    text: "secret",
    detail: "secret",
    status: "running",
    ...fields,
  }) as AgentItem;
const plan = item({
  kind: "plan",
  position: 0,
  status: "completed",
  presentation: {
    type: "plan",
    steps: [
      { step: "secret one", status: "completed" },
      { step: "secret two", status: "in_progress" },
      { step: "secret three", status: "pending" },
    ],
  } as unknown as NonNullable<AgentItem["presentation"]>,
});
const read = item({
  presentation: { type: "files", fileOperation: "read" } as NonNullable<AgentItem["presentation"]>,
});
const shell = item({
  presentation: { type: "shell" } as NonNullable<AgentItem["presentation"]>,
});

it("says what a chat does in fixed words, with how far it is", () => {
  expect(taskProgress(agent, [])).toEqual({ state: "working", activity: "thinking" });
  expect(taskProgress(agent, [plan, read])).toEqual({
    state: "working",
    activity: "reading",
    step: { now: 2, total: 3 },
  });
  expect(taskProgress(agent, [shell])).toMatchObject({ activity: "running" });
  expect(JSON.stringify(taskProgress(agent, [plan, read]))).not.toContain("secret");
});
it("says that it waits, and never for what", () => {
  const asked = (kind: string) =>
    ({
      ...agent,
      status: "needs_input",
      pending: [{ kind, title: "secret" }],
    }) as unknown as AgentInfo;
  expect(taskProgress(asked("questions"), [])).toEqual({
    state: "needs_input",
    waiting: "question",
  });
  expect(taskProgress(asked("approval"), [])).toEqual({
    state: "needs_input",
    waiting: "approval",
  });
});
it("says nothing of a chat that has stopped", () => {
  expect(taskProgress({ ...agent, status: "done" }, [])).toBeUndefined();
});
