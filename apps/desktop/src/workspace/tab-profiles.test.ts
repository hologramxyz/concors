import { describe, expect, it } from "vitest";
import { Terminal } from "lucide-react";
import type { SavedTerminalProfile } from "@concors/protocol";
import { AntigravityIcon } from "@/agents/antigravity-icon";
import { ClaudeIcon } from "@/agents/paseo/claude-icon";
import { CodexIcon } from "@/agents/paseo/codex-icon";
import { OpenCodeIcon } from "@/agents/paseo/opencode-icon";
import { paneProfiles } from "./tab-profiles";

const saved = (name: string, command: string) =>
  ({ id: name, name, command, args: [], version: 1 }) as unknown as SavedTerminalProfile;

describe("paneProfiles", () => {
  it("shows each agent's own mark, and the terminal mark for a shell", () => {
    const icons = Object.fromEntries(
      paneProfiles([
        saved("Claude Code", "claude"),
        saved("Codex", "codex"),
        saved("OpenCode", "opencode"),
        saved("Antigravity", "agy"),
        saved("Logs", "tail"),
      ]).map((option) => [option.label, option.icon]),
    );
    expect(icons).toMatchObject({
      Terminal,
      "Claude Code": ClaudeIcon,
      Codex: CodexIcon,
      OpenCode: OpenCodeIcon,
      Antigravity: AntigravityIcon,
      Logs: Terminal,
    });
  });
});
