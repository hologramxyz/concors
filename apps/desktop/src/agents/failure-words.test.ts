import { describe, expect, it } from "vitest";
import { failureWords } from "./failure-words";

describe("failureWords", () => {
  it("says a failure in plain words", () => {
    expect(failureWords("Claude Code process exited with code 143")).toBe("Stopped unexpectedly");
    expect(failureWords("Claude Code process exited with code 1: No conversation found")).toBe(
      "Stopped unexpectedly",
    );
    expect(failureWords("Codex connection closed")).toBe("Stopped unexpectedly");
    expect(failureWords("Agent disconnected during resume")).toBe("Stopped unexpectedly");
    expect(
      failureWords("Daemon restarted. Check the target chat before sending another instruction."),
    ).toBe("Stopped unexpectedly");
    expect(failureWords("OpenCode server startup timed out")).toBe("Took too long to start");
    expect(failureWords("Session start timed out after 60s")).toBe("Took too long to start");
    expect(failureWords("Tool permission request failed: Error: Stream closed")).toBe(
      "The approval request was closed",
    );
    expect(failureWords("Rate limit reached")).toBe("Something went wrong");
    expect(failureWords(null)).toBe("Something went wrong");
  });
});
