import { isSecretPath, type AgentPending } from "@concors/protocol";

/*
 * Commands and secret files need an Admin to approve (docs/sharing.md). Steer answers every other
 * request a chat makes: plans, questions, file changes outside secrets, MCP tools.
 *
 * Each harness asks in its own shape, so this reads each one's: Codex names the command (or, for a
 * file change, the item that holds its paths); Claude Code, OpenCode, Pi and ACP agents reach the
 * daemon as a command request whose `reason` names the tool and whose `command` is the tool's
 * input. What it decides is stored on the pending request (`adminOnly`), where the access policy
 * reads it to refuse an answer from someone below Admin and the app reads it to say who may answer.
 *
 * It does not decide who may answer; `answerRole` and the access policy do. Nor does it keep an
 * agent from reaching a secret without asking: for a turn sent by someone below Admin, Claude Code
 * asks first (claude.ts `secretGuard`) and Codex runs in a profile that hides secrets (codex/
 * app-server.ts), so those reads arrive here as approvals.
 */

export type AdminOnly = NonNullable<AgentPending["adminOnly"]>;

/** Claude Code's tools that run a shell command. */
const CLAUDE_SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
/** Where Claude Code's file tools name the file or folder they act on. */
const CLAUDE_PATH_FIELDS = ["file_path", "notebook_path", "path"] as const;

/** The words of a shell command that could be a file, quotes and redirections taken off. */
function commandWords(command: string): string[] {
  return command.split(/[\s'"`|;&<>()=,]+/).filter(Boolean);
}

/** Whether a shell command names a secret file anywhere in it. */
export function commandMentionsSecret(command: unknown): boolean {
  const text = Array.isArray(command)
    ? command.filter((part): part is string => typeof part === "string").join(" ")
    : typeof command === "string"
      ? command
      : "";
  return commandWords(text).some(isSecretPath);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parsed(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/** The files a Claude Code tool call reads, writes or lists. */
export function claudeToolPaths(tool: string, input: unknown): string[] {
  const fields = record(input);
  const paths = CLAUDE_PATH_FIELDS.map((field) => fields[field]).filter(
    (value): value is string => typeof value === "string",
  );
  // Glob's pattern is a path; Grep's is a regular expression, and its `glob` filters file names.
  if (tool === "Glob" && typeof fields["pattern"] === "string") paths.push(fields["pattern"]);
  if (tool === "Grep" && typeof fields["glob"] === "string") paths.push(fields["glob"]);
  return paths;
}

/** Whether a Claude Code tool call reaches a secret file, by its path or its shell command. */
export function claudeToolTouchesSecret(tool: string, input: unknown): boolean {
  if (CLAUDE_SHELL_TOOLS.has(tool)) return commandMentionsSecret(record(input)["command"]);
  return claudeToolPaths(tool, input).some(isSecretPath);
}

function shellOrSecret(command: unknown, paths: readonly string[] = []): AdminOnly {
  return commandMentionsSecret(command) || paths.some(isSecretPath) ? "secret" : "command";
}

/**
 * Whether a request needs an Admin to answer, and why. `paths` are the files a Codex file change
 * touches, which its request names only by the item that holds them.
 */
export function adminOnlyApproval(request: {
  engine: string;
  method: string;
  params: Record<string, unknown>;
  paths?: readonly string[];
}): AdminOnly | undefined {
  const { engine, method, params } = request;
  if (params["approvalKind"] === "plan" || params["approvalKind"] === "mode") return undefined;
  if (method === "item/fileChange/requestApproval")
    return (request.paths ?? []).some(isSecretPath) ? "secret" : undefined;
  if (method !== "item/commandExecution/requestApproval") return undefined;
  const reason = typeof params["reason"] === "string" ? params["reason"] : "";
  const input = parsed(params["command"]);
  switch (engine) {
    case "claude":
      if (CLAUDE_SHELL_TOOLS.has(reason)) return shellOrSecret(record(input)["command"]);
      return claudeToolTouchesSecret(reason, input) ? "secret" : undefined;
    case "opencode": {
      // OpenCode names the permission ("bash", "edit", "read", …) and the patterns it covers:
      // the command for bash, the files for the others.
      const patterns = Array.isArray(input)
        ? input.filter((p): p is string => typeof p === "string")
        : [];
      if (reason === "bash") return shellOrSecret(patterns);
      return patterns.some((p) => isSecretPath(p) || commandMentionsSecret(p))
        ? "secret"
        : undefined;
    }
    case "pi":
    case "omp": {
      // "Allow tool: bash", with the tool's call in words.
      const tool = reason.replace(/^(Allow tool|Concors tool approval): /, "").toLowerCase();
      if (tool === "bash") return shellOrSecret(input);
      return commandMentionsSecret(input) ? "secret" : undefined;
    }
    case "acp": {
      const paths = Array.isArray(params["paths"])
        ? params["paths"].filter((p): p is string => typeof p === "string")
        : [];
      if (params["toolKind"] === "execute") return shellOrSecret(record(input)["command"], paths);
      return paths.some(isSecretPath) ? "secret" : undefined;
    }
    default: {
      // Codex, and anything that asks as Codex does: every request to run a command.
      const actions = Array.isArray(params["commandActions"]) ? params["commandActions"] : [];
      const paths = actions
        .map((action) => record(action)["path"])
        .filter((p): p is string => typeof p === "string");
      return shellOrSecret(params["command"], paths);
    }
  }
}
