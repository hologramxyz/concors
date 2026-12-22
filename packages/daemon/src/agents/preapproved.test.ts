import { expect, it } from "vitest";
import { preapprovedTool } from "./preapproved.ts";

const ask = "item/commandExecution/requestApproval";
it("trusts only the names a harness gives its own tool calls", () => {
  const server = "concors-supervisor";
  expect(
    preapprovedTool("claude", server, ask, { reason: "mcp__concors-supervisor__concors_control" }),
  ).toBe(true);
  expect(preapprovedTool("claude", server, ask, { reason: "Bash" })).toBe(false);
  expect(preapprovedTool("claude", server, ask, { reason: "mcp__other__concors_control" })).toBe(
    false,
  );
  expect(
    preapprovedTool("opencode", server, ask, { reason: "concors-supervisor_concors_control" }),
  ).toBe(true);
  // Codex's reason is the model's own explanation of a command, so it can never grant anything.
  expect(
    preapprovedTool("codex", server, ask, { reason: "mcp__concors-supervisor__concors_control" }),
  ).toBe(false);
  expect(
    preapprovedTool("codex", server, "mcpServer/elicitation/request", { serverName: server }),
  ).toBe(true);
  expect(
    preapprovedTool("claude", server, "item/fileChange/requestApproval", {
      reason: "mcp__concors-supervisor__concors_control",
    }),
  ).toBe(false);
});

it("permits the proposal metadata tool, not other tools or elicitations", () => {
  const server = "concors-next-steps";
  const tool = "propose_next_steps";
  for (const [engine, prefix] of [
    ["claude", "mcp__concors-next-steps__"],
    ["opencode", "concors-next-steps_"],
  ] as const) {
    expect(preapprovedTool(engine, server, ask, { reason: prefix + tool }, tool)).toBe(true);
    expect(preapprovedTool(engine, server, ask, { reason: prefix + tool + "_other" }, tool)).toBe(
      false,
    );
    expect(preapprovedTool(engine, server, ask, { reason: "Bash" }, tool)).toBe(false);
  }
  expect(preapprovedTool("codex", server, ask, { reason: tool }, tool)).toBe(false);
  expect(
    preapprovedTool("codex", server, "mcpServer/elicitation/request", { serverName: server }, tool),
  ).toBe(false);
});
