import { MessageSquare, Terminal } from "lucide-react";
import type { ComponentType } from "react";
import { CodexIcon } from "@/agents/paseo/codex-icon";
import { ClaudeIcon } from "@/agents/paseo/claude-icon";
import { OpenCodeIcon } from "@/agents/paseo/opencode-icon";
import { AntigravityIcon } from "@/agents/antigravity-icon";
import {
  terminalProfileCli,
  terminalProfileKind,
  type PaneProfile,
  type SavedTerminalProfile,
} from "@concors/protocol";

export const TAB_PROFILES: {
  profile: PaneProfile;
  label: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { profile: "chat", label: "New chat", icon: MessageSquare },
  { profile: "shell", label: "Terminal", icon: Terminal },
  { profile: "codex", label: "Codex", icon: CodexIcon },
  { profile: "claude", label: "Claude Code", icon: ClaudeIcon },
  { profile: "opencode", label: "OpenCode", icon: OpenCodeIcon },
];

/** The agents' own marks, as the model picker and the tabs show them. */
const AGENT_MARKS = {
  codex: CodexIcon,
  claude: ClaudeIcon,
  opencode: OpenCodeIcon,
  antigravity: AntigravityIcon,
} satisfies Record<string, ComponentType<{ className?: string }>>;

/**
 * What a new tab or a pane can open, in menu order: the chat, then everything that runs in a
 * terminal. An agent's terminal shows that agent's mark, as its tab does once it is open; a plain
 * shell, or a command that runs no agent we know, shows the terminal mark.
 */
export function paneProfiles(profiles: readonly SavedTerminalProfile[]) {
  return [
    ...TAB_PROFILES.filter((item) => item.profile === "shell" || item.profile === "chat").map(
      (item) => ({ ...item, id: item.profile, terminalProfileId: undefined as string | undefined }),
    ),
    ...profiles.map((item) => ({
      id: item.id,
      terminalProfileId: item.id,
      profile: terminalProfileKind(item.command),
      label: item.name,
      icon: agentMark(item.command),
    })),
  ];
}

function agentMark(command: string): ComponentType<{ className?: string }> {
  const cli = terminalProfileCli(command);
  return cli ? AGENT_MARKS[cli] : Terminal;
}
