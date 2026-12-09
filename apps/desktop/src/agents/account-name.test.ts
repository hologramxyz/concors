import { expect, it } from "vitest";
import { accountName, agentCli, signsInThroughConcors } from "./account-name";

it("names Antigravity's account Google and offers its sign-in, but not other ACP agents'", () => {
  expect(accountName("acp", "Antigravity", "antigravity")).toBe("Google");
  expect(accountName("acp", "Gemini CLI", "acp-gemini")).toBe("Gemini CLI");
  expect(accountName("claude", "Claude Code — Work", "claude-work")).toBe("Claude");
  expect(signsInThroughConcors("acp", "antigravity")).toBe(true);
  expect(signsInThroughConcors("acp", "acp-gemini")).toBe(false);
  expect(signsInThroughConcors(undefined, "codex")).toBe(true);
  expect(signsInThroughConcors("opencode", "opencode-work")).toBe(true);
});

it("finds the CLI a chat runs, Antigravity by its own id rather than its ACP engine", () => {
  expect(agentCli({ engine: "acp", provider: "antigravity" })).toBe("antigravity");
  expect(agentCli({ engine: "claude", provider: "claude-work" })).toBe("claude");
  expect(agentCli({ provider: "codex" })).toBe("codex");
});
