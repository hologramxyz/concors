import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { McpServer } from "@concors/protocol";

/*
 * How Codex and OpenCode run for a bot answering a direct message tag (docs/direct-messages.md):
 * with none of their own tools (no shell, files, web, images, plugins or sub-agents of their own),
 * none of the owner's setup (their MCP servers, plugins, skills, hooks, instructions and agents),
 * and only Concors's own servers. Claude Code does the same with `tools: []` and no setting
 * sources (claude.ts).
 *
 * Neither CLI can be told "no tools" outright, so each gets a home of its own, written here, with
 * everything that reaches outside turned off, beside the sign-in of the home it would normally
 * use. Only what picks the model (and the account it is billed to) is carried over from the
 * owner's config; nothing that loads code or reaches data is. The flags are the ones the
 * installed CLIs document (`codex features list`, `codex debug prompt-input`, `opencode debug
 * agent build`); `lockdown.test.ts` pins them, and docs/direct-messages.md says how to check a
 * new CLI version by hand.
 *
 * What this module does not do: decide who may tag a bot, or what Concors's own control tool may
 * reach. That is the bot manager's and the access policy's.
 */

// ─── Codex ──────────────────────────────────────────────────────────────────────────────────────

/** Codex features that give the model a tool, or run something of the owner's. All off. */
export const CODEX_LOCKDOWN_FEATURES = [
  "shell_tool",
  "unified_exec",
  "apps",
  "plugins",
  "remote_plugin",
  "view_image",
  "image_generation",
  "browser_use",
  "browser_use_external",
  "computer_use",
  "in_app_browser",
  "hooks",
  "multi_agent",
  "multi_agent_v2",
  "memories",
  "goals",
  "tool_suggest",
  "skill_search",
  "skill_mcp_dependency_install",
  "sleep_tool",
] as const;

/**
 * Asks nobody about anything but Concors's own servers: command, file and permission requests
 * are refused by Codex itself instead of reaching the chat, and MCP elicitations (how Codex asks
 * before an MCP tool call) still reach Concors, which accepts only its own server's.
 */
export const CODEX_LOCKDOWN_APPROVAL = {
  granular: {
    sandbox_approval: false,
    rules: false,
    skill_approval: false,
    request_permissions: false,
    mcp_elicitations: true,
  },
} as const;

/**
 * The permission profile a locked-down Codex runs under: it may read the system's own files a
 * process needs (`:minimal`) and its empty folder, and nothing else; it may write nothing and has
 * no network. A thread or turn that names a sandbox replaces the profile with that sandbox, so a
 * locked-down one names none (codex/app-server.ts). `sandbox_mode = "read-only"` is only for a
 * Codex too old to know profiles.
 */
export const CODEX_LOCKDOWN_PROFILE = "concors_dm";

/** The same settings, as a thread's `config` (in case a newer Codex reads the home differently). */
export function codexLockdownThreadConfig(): Record<string, unknown> {
  return {
    default_permissions: CODEX_LOCKDOWN_PROFILE,
    web_search: "disabled",
    project_doc_max_bytes: 0,
    features: Object.fromEntries(CODEX_LOCKDOWN_FEATURES.map((name) => [name, false])),
    tools: { view_image: false },
  };
}

/** Top-level keys of the owner's config.toml that only choose the model and the account. */
const CODEX_CARRIED_KEYS = new Set([
  "model",
  "model_provider",
  "model_reasoning_effort",
  "model_reasoning_summary",
  "model_verbosity",
  "service_tier",
  "forced_login_method",
  "forced_chatgpt_workspace_id",
  "openai_base_url",
  "chatgpt_base_url",
  "cli_auth_credentials_store",
]);
const TOML_TABLE = /^\s*\[\[?\s*([A-Za-z0-9_."' -]+?)\s*\]\]?\s*(#.*)?$/;
const TOML_KEY = /^\s*([A-Za-z0-9_-]+)\s*=/;

/**
 * The lockdown home's config.toml. From the owner's, only the model choice and the model
 * providers it names are kept (a line-based copy: a value spanning lines is kept whole only in a
 * provider's table, where the copy runs to the next table).
 */
export function codexLockdownConfig(owner = ""): string {
  const top: string[] = [];
  const providers: string[] = [];
  let table: string | null = null;
  for (const line of owner.split(/\r?\n/)) {
    const header = TOML_TABLE.exec(line);
    if (header) {
      table = (header[1] ?? "").replace(/["' ]/g, "");
      if (table === "model_providers" || table.startsWith("model_providers.")) providers.push(line);
      continue;
    }
    if (table === null) {
      const key = TOML_KEY.exec(line)?.[1];
      if (key && CODEX_CARRIED_KEYS.has(key)) top.push(line);
    } else if (table === "model_providers" || table.startsWith("model_providers."))
      providers.push(line);
  }
  const g = CODEX_LOCKDOWN_APPROVAL.granular;
  return [
    "# Written by Concors for bots answering direct messages; rewritten before every start.",
    "# Codex runs with no tools of its own and none of the owner's setup (docs/direct-messages.md).",
    ...top,
    `default_permissions = "${CODEX_LOCKDOWN_PROFILE}"`,
    'sandbox_mode = "read-only"',
    `approval_policy = { granular = { sandbox_approval = ${g.sandbox_approval}, rules = ${g.rules}, skill_approval = ${g.skill_approval}, request_permissions = ${g.request_permissions}, mcp_elicitations = ${g.mcp_elicitations} } }`,
    'web_search = "disabled"',
    "project_doc_max_bytes = 0",
    "",
    "[features]",
    ...CODEX_LOCKDOWN_FEATURES.map((name) => `${name} = false`),
    "",
    // The image viewer reads any file on the machine; its feature flag alone does not remove it
    // from an app-server thread.
    "[tools]",
    "view_image = false",
    "",
    `[permissions.${CODEX_LOCKDOWN_PROFILE}.filesystem]`,
    '":minimal" = "read"',
    '":workspace_roots" = "read"',
    "",
    "[sandbox_workspace_write]",
    "network_access = false",
    ...(providers.length ? ["", ...providers] : []),
    "",
  ].join("\n");
}

/** The Codex home a conversation would use, when nothing chose another. */
export function defaultCodexHome(): string {
  return process.env["CODEX_HOME"] || join(homedir(), ".codex");
}

/**
 * Points `name` in `home` at the same file in `source`, so a token Codex refreshes in one is the
 * other's too (Codex writes auth.json in place, and coordinates through the lock files).
 */
function link(home: string, source: string, name: string) {
  const path = join(home, name);
  const target = join(source, name);
  try {
    if (lstatSync(path).isSymbolicLink() && readlinkSync(path) === target) return;
    rmSync(path, { force: true });
  } catch {
    // Not there yet.
  }
  symlinkSync(target, path);
}

/**
 * Makes (or refreshes) the lockdown home beside `source`, the home whose sign-in it borrows, and
 * returns it. Named by a hash of `source`, so each account keeps its own and its threads resume.
 */
export function prepareCodexLockdownHome(root: string, source: string): string {
  const home = join(root, createHash("sha256").update(source).digest("hex").slice(0, 32));
  mkdirSync(home, { recursive: true, mode: 0o700 });
  let owner = "";
  try {
    owner = readFileSync(join(source, "config.toml"), "utf8");
  } catch {
    // No config of the owner's: the defaults choose the model.
  }
  writeFileSync(join(home, "config.toml"), codexLockdownConfig(owner), { mode: 0o600 });
  for (const name of ["auth.json", "auth.json.lock", "auth.lock"]) link(home, source, name);
  return home;
}

// ─── OpenCode ───────────────────────────────────────────────────────────────────────────────────

/**
 * Every permission refused, except Concors's own servers' tools, which still ask (and Concors
 * accepts only those: agents/preapproved.ts). OpenCode removes the tools a permission denies.
 */
export function openCodeLockdownPermission(servers: readonly McpServer[]): Record<string, string> {
  return {
    "*": "deny",
    ...Object.fromEntries(servers.map((server) => [`${server.name}_*`, "ask"])),
  };
}

/** The same rules in the form a session takes them (last match wins). */
export function openCodeLockdownRules(servers: readonly McpServer[]) {
  return Object.entries(openCodeLockdownPermission(servers)).map(([permission, action]) => ({
    permission,
    pattern: "*",
    action,
  }));
}

/** Settings OpenCode reads from its environment, for a run with nothing of the owner's. */
export function openCodeLockdownEnv(
  configHome: string,
  servers: readonly McpServer[],
): Record<string, string> {
  return {
    // Its global config, agents, commands, custom tools and instructions live there.
    XDG_CONFIG_HOME: configHome,
    // No plugins but OpenCode's own sign-in ones, no project config, nothing from Claude Code.
    OPENCODE_PURE: "1",
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_DISABLE_EXTERNAL_SKILLS: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_PERMISSION: JSON.stringify(openCodeLockdownPermission(servers)),
  };
}

/** Removes `//` and `/* *\/` comments and trailing commas from JSONC, leaving strings alone. */
export function stripJsonc(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      out += text.slice(i, end + 1);
      i = end;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += char;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

const OPENCODE_CARRIED_KEYS = [
  "model",
  "small_model",
  "provider",
  "enabled_providers",
  "disabled_providers",
] as const;

/** The lockdown opencode.json: the owner's model choice and providers, and nothing else. */
export function openCodeLockdownConfig(owner = ""): Record<string, unknown> {
  let parsed: Record<string, unknown> = {};
  try {
    const value = JSON.parse(stripJsonc(owner)) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value))
      parsed = value as Record<string, unknown>;
  } catch {
    // Unreadable: the defaults choose the model.
  }
  return Object.fromEntries(
    OPENCODE_CARRIED_KEYS.filter((key) => parsed[key] !== undefined).map((key) => [
      key,
      parsed[key],
    ]),
  );
}

/** The OpenCode config directory the owner's would be, when nothing chose another. */
export function defaultOpenCodeConfigHome(env: NodeJS.ProcessEnv = process.env): string {
  return env["XDG_CONFIG_HOME"] || join(homedir(), ".config");
}

/** Writes the lockdown config home (its `opencode/opencode.json`) and returns it. */
export function prepareOpenCodeLockdownHome(root: string, source: string): string {
  const home = join(root, createHash("sha256").update(source).digest("hex").slice(0, 32));
  mkdirSync(join(home, "opencode"), { recursive: true, mode: 0o700 });
  let owner = "";
  for (const name of ["opencode.jsonc", "opencode.json", "config.json"]) {
    const path = join(source, "opencode", name);
    if (!existsSync(path)) continue;
    owner = readFileSync(path, "utf8");
    break;
  }
  writeFileSync(
    join(home, "opencode", "opencode.json"),
    JSON.stringify(openCodeLockdownConfig(owner), null, 2),
    { mode: 0o600 },
  );
  return home;
}
