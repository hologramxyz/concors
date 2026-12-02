import { z } from "zod";

export const TerminalProfileIdSchema = z.union([
  z.enum(["codex", "claude", "opencode"]),
  z.string().uuid(),
]);
const Argument = z
  .string()
  .max(4096)
  .refine((value) => !/[\0\r\n]/.test(value), "Use one argument per line");
export const TerminalProfileInputSchema = z.object({
  id: TerminalProfileIdSchema,
  name: z.string().trim().min(1).max(120),
  command: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((value) => !/[\0\r\n]/.test(value), "Use a single executable name or path"),
  args: z.array(Argument).max(64),
});
export const SavedTerminalProfileSchema = TerminalProfileInputSchema.extend({
  version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});
export type TerminalProfileInput = z.infer<typeof TerminalProfileInputSchema>;
export type SavedTerminalProfile = z.infer<typeof SavedTerminalProfileSchema>;

/**
 * Antigravity's terminal profile. Its id is a fixed UUID, not a name like the others', and `agy`
 * opens in a "shell" pane: a new name in those enums would make every older desktop and phone
 * reject a workspace with an Antigravity tab in it.
 */
export const ANTIGRAVITY_TERMINAL_PROFILE_ID = "6b1f3c2e-7a4d-4e8b-9c5a-2d7e0f1a9b3c";

export const DEFAULT_TERMINAL_PROFILES: readonly SavedTerminalProfile[] = [
  { id: "claude", name: "Claude Code", command: "claude", args: [], version: 0 },
  { id: "codex", name: "Codex", command: "codex", args: [], version: 0 },
  { id: "opencode", name: "OpenCode", command: "opencode", args: [], version: 0 },
  {
    id: ANTIGRAVITY_TERMINAL_PROFILE_ID,
    name: "Antigravity",
    command: "agy",
    args: [],
    version: 0,
  },
];

function executableName(command: string) {
  return command
    .split(/[\\/]/)
    .at(-1)
    ?.replace(/\.(exe|com|cmd|bat)$/i, "")
    .toLowerCase();
}

export function terminalProfileKind(command: string): "shell" | "codex" | "claude" | "opencode" {
  const executable = executableName(command);
  return executable === "codex" || executable === "claude" || executable === "opencode"
    ? executable
    : "shell";
}

/** The agent CLI a terminal command runs, by its provider id, so a missing one can be installed. */
export function terminalProfileCli(
  command: string,
): "codex" | "claude" | "opencode" | "antigravity" | undefined {
  const kind = terminalProfileKind(command);
  if (kind !== "shell") return kind;
  return executableName(command) === "agy" ? "antigravity" : undefined;
}
